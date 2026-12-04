import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../db/pool.js';
import { requireAuth, requireRole, recordAuditLog } from '../../middleware/auth.js';
import { enqueueNotification } from '../../services/integrations.js';
import { optimizeRouteViaService } from '../../services/pyClient.js';
import { AppError, sendOk } from '../../utils/errors.js';

export const dispatchRouter = Router();

const assignSchema = z.object({
  shipmentId: z.string().uuid(),
  driverId: z.string().uuid(),
  vehicleId: z.string().uuid(),
  expectedVersion: z.number().int().positive().optional(),
});

const optimizeRequestSchema = z.object({
  originWarehouseId: z.string().uuid(),
  vehicleId: z.string().uuid(),
  shipmentIds: z.array(z.string().uuid()).min(1).max(50),
  averageSpeedKmh: z.number().min(10).max(120).optional(),
  simulateTimeout: z.boolean().optional(),
});

const createRouteSchema = z.object({
  name: z.string().min(2).max(120),
  originWarehouseId: z.string().uuid(),
  vehicleId: z.string().uuid(),
  driverId: z.string().uuid(),
  shipmentIds: z.array(z.string().uuid()).min(1).max(50),
});

dispatchRouter.post('/assignments', requireAuth, requireRole('dispatcher', 'fleet_admin'), async (req, res, next) => {
  try {
    const body = assignSchema.parse(req.body);

    const assigned = await withTransaction(async (db) => {
      const shipRes = await db.query<{
        id: string;
        tracking_code: string;
        customer_id: string;
        status: string;
        weight_kg: string;
        volume_m3: string;
        version: number;
      }>(`SELECT id, tracking_code, customer_id, status, weight_kg, volume_m3, version FROM shipments WHERE id = $1 FOR UPDATE`, [
        body.shipmentId,
      ]);
      const ship = shipRes.rows[0];
      if (!ship) throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found.');
      if (body.expectedVersion !== undefined && ship.version !== body.expectedVersion) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Shipment was modified by another dispatcher.');
      }
      if (!['pending_dispatch', 'at_warehouse', 'failed_delivery'].includes(ship.status)) {
        throw new AppError(409, 'INVALID_DISPATCH_STATE', `Shipment in status "${ship.status}" cannot be assigned.`);
      }

      const activeCheck = await db.query(`SELECT id FROM assignments WHERE shipment_id = $1 AND status = 'active'`, [
        ship.id,
      ]);
      if (activeCheck.rows[0]) {
        throw new AppError(409, 'ALREADY_ASSIGNED', 'Shipment already has an active driver assignment.');
      }

      const vehRes = await db.query<{
        id: string;
        label: string;
        status: string;
        capacity_kg: string;
        capacity_m3: string;
      }>(`SELECT id, label, status, capacity_kg, capacity_m3 FROM vehicles WHERE id = $1 FOR UPDATE`, [body.vehicleId]);
      const veh = vehRes.rows[0];
      if (!veh) throw new AppError(404, 'VEHICLE_NOT_FOUND', 'Vehicle not found.');
      if (veh.status === 'in_maintenance' || veh.status === 'retired') {
        throw new AppError(422, 'VEHICLE_UNAVAILABLE', `Vehicle ${veh.label} is ${veh.status.replaceAll('_', ' ')}.`);
      }
      if (Number(ship.weight_kg) > Number(veh.capacity_kg) || Number(ship.volume_m3) > Number(veh.capacity_m3)) {
        throw new AppError(422, 'CAPACITY_EXCEEDED', `Shipment exceeds ${veh.label} capacity limits.`);
      }

      const drvRes = await db.query<{ id: string; status: string }>(
        `SELECT id, status FROM drivers WHERE id = $1 FOR UPDATE`,
        [body.driverId]
      );
      const drv = drvRes.rows[0];
      if (!drv) throw new AppError(404, 'DRIVER_NOT_FOUND', 'Driver not found.');
      if (drv.status === 'suspended' || drv.status === 'off_duty') {
        throw new AppError(422, 'DRIVER_UNAVAILABLE', `Driver is currently ${drv.status.replaceAll('_', ' ')}.`);
      }

      const ins = await db.query<Record<string, unknown>>(
        `INSERT INTO assignments (shipment_id, driver_id, vehicle_id, assigned_by, status)
         VALUES ($1, $2, $3, $4, 'active') RETURNING *`,
        [ship.id, drv.id, veh.id, req.authUser!.sub]
      );

      await db.query(
        `UPDATE shipments SET status = 'assigned', version = version + 1, updated_at = NOW() WHERE id = $1`,
        [ship.id]
      );
      await db.query(
        `INSERT INTO status_transitions (shipment_id, from_status, to_status, changed_by, actor_role, reason)
         VALUES ($1, $2, 'assigned', $3, $4, $5)`,
        [ship.id, ship.status, req.authUser!.sub, req.authUser!.role, `Assigned to ${veh.label}`]
      );
      await db.query(`UPDATE vehicles SET status = 'on_route', updated_at = NOW() WHERE id = $1 AND status = 'available'`, [
        veh.id,
      ]);
      await db.query(`UPDATE drivers SET status = 'on_duty', assigned_vehicle_id = $2, updated_at = NOW() WHERE id = $1`, [
        drv.id,
        veh.id,
      ]);

      return { assignment: ins.rows[0], trackingCode: ship.tracking_code, customerId: ship.customer_id, vehicleLabel: veh.label };
    });

    await enqueueNotification({
      shipmentId: body.shipmentId,
      recipientUserId: assigned.customerId,
      channel: 'email',
      eventType: 'SHIPMENT_ASSIGNED',
      message: `Shipment ${assigned.trackingCode} was assigned to ${assigned.vehicleLabel}.`,
      idempotencyKey: `assigned-${body.shipmentId}-${Date.now()}`,
    });

    await recordAuditLog({
      req,
      action: 'DISPATCH_ASSIGNED',
      resourceType: 'assignment',
      resourceId: String(assigned.assignment.id),
      metadata: { shipmentId: body.shipmentId, driverId: body.driverId, vehicleId: body.vehicleId },
    });

    sendOk(req, res, assigned.assignment, undefined, 201);
  } catch (err) {
    next(err);
  }
});

dispatchRouter.patch('/assignments/:shipmentId', requireAuth, requireRole('dispatcher', 'fleet_admin'), async (req, res, next) => {
  try {
    const body = z
      .object({
        driverId: z.string().uuid(),
        vehicleId: z.string().uuid(),
        expectedVersion: z.number().int().positive().optional(),
      })
      .parse(req.body);

    const updated = await withTransaction(async (db) => {
      const shipRes = await db.query<{
        id: string;
        tracking_code: string;
        customer_id: string;
        status: string;
        weight_kg: string;
        volume_m3: string;
        version: number;
      }>(`SELECT id, tracking_code, customer_id, status, weight_kg, volume_m3, version FROM shipments WHERE id = $1 FOR UPDATE`, [
        req.params.shipmentId,
      ]);
      const ship = shipRes.rows[0];
      if (!ship) throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found.');
      if (body.expectedVersion !== undefined && ship.version !== body.expectedVersion) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Shipment was modified by another dispatcher.');
      }
      if (!['pending_dispatch', 'at_warehouse', 'assigned', 'failed_delivery'].includes(ship.status)) {
        throw new AppError(409, 'INVALID_DISPATCH_STATE', `Shipment in status "${ship.status}" cannot be reassigned.`);
      }

      const vehRes = await db.query<{
        id: string;
        label: string;
        status: string;
        capacity_kg: string;
        capacity_m3: string;
      }>(`SELECT id, label, status, capacity_kg, capacity_m3 FROM vehicles WHERE id = $1 FOR UPDATE`, [body.vehicleId]);
      const veh = vehRes.rows[0];
      if (!veh) throw new AppError(404, 'VEHICLE_NOT_FOUND', 'Vehicle not found.');
      if (veh.status === 'in_maintenance' || veh.status === 'retired') {
        throw new AppError(422, 'VEHICLE_UNAVAILABLE', `Vehicle ${veh.label} is ${veh.status.replaceAll('_', ' ')}.`);
      }
      if (Number(ship.weight_kg) > Number(veh.capacity_kg) || Number(ship.volume_m3) > Number(veh.capacity_m3)) {
        throw new AppError(422, 'CAPACITY_EXCEEDED', `Shipment exceeds ${veh.label} capacity limits.`);
      }

      const drvRes = await db.query<{ id: string; status: string }>(
        `SELECT id, status FROM drivers WHERE id = $1 FOR UPDATE`,
        [body.driverId]
      );
      const drv = drvRes.rows[0];
      if (!drv) throw new AppError(404, 'DRIVER_NOT_FOUND', 'Driver not found.');
      if (drv.status === 'suspended' || drv.status === 'off_duty') {
        throw new AppError(422, 'DRIVER_UNAVAILABLE', `Driver is currently ${drv.status.replaceAll('_', ' ')}.`);
      }

      const prevAssign = await db.query<{ vehicle_id: string }>(
        `SELECT vehicle_id FROM assignments WHERE shipment_id = $1 AND status = 'active'`,
        [ship.id]
      );
      const prevVehicleId = prevAssign.rows[0]?.vehicle_id ?? null;

      const ins = await db.query<Record<string, unknown>>(
        `INSERT INTO assignments (shipment_id, driver_id, vehicle_id, assigned_by, status)
         VALUES ($1, $2, $3, $4, 'active')
         ON CONFLICT (shipment_id) WHERE status = 'active' DO UPDATE SET
           driver_id = EXCLUDED.driver_id,
           vehicle_id = EXCLUDED.vehicle_id,
           assigned_by = EXCLUDED.assigned_by,
           assigned_at = NOW()
         RETURNING *`,
        [ship.id, drv.id, veh.id, req.authUser!.sub]
      );

      const nextStatus = ['pending_dispatch', 'at_warehouse', 'failed_delivery'].includes(ship.status) ? 'assigned' : ship.status;
      await db.query(
        `UPDATE shipments SET status = $2, version = version + 1, updated_at = NOW() WHERE id = $1`,
        [ship.id, nextStatus]
      );
      await db.query(
        `INSERT INTO status_transitions (shipment_id, from_status, to_status, changed_by, actor_role, reason)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [ship.id, ship.status, nextStatus, req.authUser!.sub, req.authUser!.role, `Assigned to ${veh.label}`]
      );
      await db.query(`UPDATE vehicles SET status = 'on_route', updated_at = NOW() WHERE id = $1 AND status = 'available'`, [
        veh.id,
      ]);
      if (prevVehicleId && prevVehicleId !== veh.id) {
        const rem = await db.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM assignments WHERE vehicle_id = $1 AND status = 'active'`,
          [prevVehicleId]
        );
        if (Number(rem.rows[0]?.count ?? 0) === 0) {
          await db.query(
            `UPDATE vehicles SET status = 'available', updated_at = NOW() WHERE id = $1 AND status = 'on_route'`,
            [prevVehicleId]
          );
        }
      }
      await db.query(`UPDATE drivers SET status = 'on_duty', assigned_vehicle_id = $2, updated_at = NOW() WHERE id = $1`, [
        drv.id,
        veh.id,
      ]);

      return { assignment: ins.rows[0], trackingCode: ship.tracking_code, customerId: ship.customer_id, vehicleLabel: veh.label };
    });

    await enqueueNotification({
      shipmentId: String(req.params.shipmentId),
      recipientUserId: updated.customerId,
      channel: 'email',
      eventType: 'SHIPMENT_ASSIGNED',
      message: `Shipment ${updated.trackingCode} was assigned to ${updated.vehicleLabel}.`,
      idempotencyKey: `reassigned-${req.params.shipmentId}-${Date.now()}`,
    });

    await recordAuditLog({
      req,
      action: 'DISPATCH_REASSIGNED',
      resourceType: 'assignment',
      resourceId: String(updated.assignment.id),
      metadata: { shipmentId: req.params.shipmentId, driverId: body.driverId, vehicleId: body.vehicleId },
    });

    sendOk(req, res, updated.assignment);
  } catch (err) {
    next(err);
  }
});

dispatchRouter.post('/routes/optimize', requireAuth, requireRole('dispatcher', 'fleet_admin'), async (req, res, next) => {
  try {
    const body = optimizeRequestSchema.parse(req.body);
    const [whRes, vehRes, shipRes] = await Promise.all([
      query<{ lat: number; lng: number }>(`SELECT lat, lng FROM warehouses WHERE id = $1`, [body.originWarehouseId]),
      query<{ capacity_kg: string; capacity_m3: string; status: string }>(
        `SELECT capacity_kg, capacity_m3, status FROM vehicles WHERE id = $1`,
        [body.vehicleId]
      ),
      query<{
        id: string;
        tracking_code: string;
        destination_address: string;
        destination_lat: number;
        destination_lng: number;
        weight_kg: string;
        volume_m3: string;
        promised_at: string;
      }>(
        `SELECT id, tracking_code, destination_address, destination_lat, destination_lng, weight_kg, volume_m3, promised_at
         FROM shipments WHERE id = ANY($1::uuid[])`,
        [body.shipmentIds]
      ),
    ]);

    const wh = whRes.rows[0];
    if (!wh) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Origin warehouse not found.');
    const veh = vehRes.rows[0];
    if (!veh) throw new AppError(404, 'VEHICLE_NOT_FOUND', 'Vehicle not found.');
    if (shipRes.rows.length === 0) throw new AppError(404, 'SHIPMENTS_NOT_FOUND', 'No matching shipments found.');

    try {
      const optimized = await optimizeRouteViaService(req, {
        origin: { lat: Number(wh.lat), lng: Number(wh.lng) },
        vehicle_capacity_kg: Number(veh.capacity_kg),
        vehicle_capacity_m3: Number(veh.capacity_m3),
        average_speed_kmh: body.averageSpeedKmh ?? 52,
        simulate_timeout: body.simulateTimeout,
        stops: shipRes.rows.map((s) => ({
          shipment_id: s.id,
          address: `${s.tracking_code} · ${s.destination_address}`,
          lat: Number(s.destination_lat),
          lng: Number(s.destination_lng),
          weight_kg: Number(s.weight_kg),
          volume_m3: Number(s.volume_m3),
          service_min: 10,
          window_end: s.promised_at,
        })),
      });
      const codeById = new Map(shipRes.rows.map((s) => [s.id, s.tracking_code]));
      if (Array.isArray((optimized as { warnings?: string[] }).warnings)) {
        (optimized as { warnings: string[] }).warnings = (optimized as { warnings: string[] }).warnings.map((w) => {
          let next = w;
          for (const [id, code] of codeById.entries()) {
            next = next.replaceAll(id, code);
          }
          return next;
        });
      }
      sendOk(req, res, optimized);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Route optimization failed';
      if (msg.includes('CAPACITY_EXCEEDED')) {
        throw new AppError(422, 'CAPACITY_EXCEEDED', msg);
      }
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

dispatchRouter.post('/routes', requireAuth, requireRole('dispatcher', 'fleet_admin'), async (req, res, next) => {
  try {
    const body = createRouteSchema.parse(req.body);
    const [whRes, vehRes, drvRes, shipRes] = await Promise.all([
      query<{ lat: number; lng: number }>(`SELECT lat, lng FROM warehouses WHERE id = $1`, [body.originWarehouseId]),
      query<{ capacity_kg: string; capacity_m3: string; status: string; label: string }>(
        `SELECT capacity_kg, capacity_m3, status, label FROM vehicles WHERE id = $1`,
        [body.vehicleId]
      ),
      query<{ id: string; status: string }>(`SELECT id, status FROM drivers WHERE id = $1`, [body.driverId]),
      query<{
        id: string;
        tracking_code: string;
        destination_address: string;
        destination_lat: number;
        destination_lng: number;
        weight_kg: string;
        volume_m3: string;
        promised_at: string;
        status: string;
      }>(
        `SELECT id, tracking_code, destination_address, destination_lat, destination_lng, weight_kg, volume_m3, promised_at, status
         FROM shipments WHERE id = ANY($1::uuid[])`,
        [body.shipmentIds]
      ),
    ]);

    const wh = whRes.rows[0];
    const veh = vehRes.rows[0];
    const drv = drvRes.rows[0];
    if (!wh || !veh || !drv || shipRes.rows.length === 0) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Warehouse, vehicle, driver, or shipments not found.');
    }
    if (veh.status === 'in_maintenance' || veh.status === 'retired') {
      throw new AppError(422, 'VEHICLE_UNAVAILABLE', `Vehicle ${veh.label} is ${veh.status}.`);
    }
    if (drv.status === 'suspended' || drv.status === 'off_duty') {
      throw new AppError(422, 'DRIVER_UNAVAILABLE', `Driver is currently ${drv.status.replaceAll('_', ' ')}.`);
    }

    let optimized: Awaited<ReturnType<typeof optimizeRouteViaService>>;
    try {
      optimized = await optimizeRouteViaService(req, {
        origin: { lat: Number(wh.lat), lng: Number(wh.lng) },
        vehicle_capacity_kg: Number(veh.capacity_kg),
        vehicle_capacity_m3: Number(veh.capacity_m3),
        stops: shipRes.rows.map((s) => ({
          shipment_id: s.id,
          address: s.destination_address,
          lat: Number(s.destination_lat),
          lng: Number(s.destination_lng),
          weight_kg: Number(s.weight_kg),
          volume_m3: Number(s.volume_m3),
          service_min: 10,
          window_end: s.promised_at,
        })),
      });
    } catch (err) {
      throw new AppError(422, 'ROUTE_OPTIMIZATION_FAILED', err instanceof Error ? err.message : 'Capacity exceeded');
    }

    const optData = optimized as {
      total_distance_km: number;
      estimated_duration_min: number;
      total_weight_kg: number;
      optimization_method: string;
      sequenced_stops: Array<{
        sequence_order: number;
        shipment_id: string;
        address: string;
        lat: number;
        lng: number;
        eta_at: string;
      }>;
    };

    const routePlan = await withTransaction(async (db) => {
      const rp = await db.query<Record<string, unknown>>(
        `INSERT INTO route_plans (name, vehicle_id, driver_id, origin_warehouse_id, status, total_distance_km, estimated_duration_min, capacity_used_kg, optimization_method, created_by)
         VALUES ($1, $2, $3, $4, 'active', $5, $6, $7, $8, $9) RETURNING *`,
        [
          body.name,
          body.vehicleId,
          body.driverId,
          body.originWarehouseId,
          optData.total_distance_km,
          optData.estimated_duration_min,
          optData.total_weight_kg,
          optData.optimization_method,
          req.authUser!.sub,
        ]
      );
      const rpId = String(rp.rows[0].id);

      const prevAssignRows = await db.query<{ vehicle_id: string }>(
        `SELECT DISTINCT vehicle_id FROM assignments WHERE shipment_id = ANY($1::uuid[]) AND status = 'active'`,
        [body.shipmentIds]
      );
      const prevVehicleIds = prevAssignRows.rows.map((r) => r.vehicle_id).filter((v) => v !== body.vehicleId);
      const statusById = new Map(shipRes.rows.map((s) => [s.id, s.status]));

      for (const st of optData.sequenced_stops) {
        await db.query(
          `INSERT INTO route_stops (route_plan_id, shipment_id, sequence_order, stop_type, address, lat, lng, eta_at, status)
           VALUES ($1, $2, $3, 'delivery', $4, $5, $6, $7, 'pending')`,
          [rpId, st.shipment_id, st.sequence_order, st.address, st.lat, st.lng, st.eta_at]
        );
        await db.query(
          `INSERT INTO assignments (shipment_id, driver_id, vehicle_id, route_plan_id, assigned_by, status)
           VALUES ($1, $2, $3, $4, $5, 'active')
           ON CONFLICT (shipment_id) WHERE status = 'active' DO UPDATE SET
             driver_id = EXCLUDED.driver_id,
             vehicle_id = EXCLUDED.vehicle_id,
             route_plan_id = EXCLUDED.route_plan_id,
             assigned_by = EXCLUDED.assigned_by,
             assigned_at = NOW()`,
          [st.shipment_id, body.driverId, body.vehicleId, rpId, req.authUser!.sub]
        );

        const prevStatus = statusById.get(st.shipment_id) ?? 'pending_dispatch';
        const nextStatus = ['pending_dispatch', 'at_warehouse', 'failed_delivery'].includes(prevStatus) ? 'assigned' : prevStatus;
        await db.query(
          `UPDATE shipments SET status = $2, eta_at = $3, version = version + 1, updated_at = NOW() WHERE id = $1`,
          [st.shipment_id, nextStatus, st.eta_at]
        );
        await db.query(
          `INSERT INTO status_transitions (shipment_id, from_status, to_status, changed_by, actor_role, reason)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [st.shipment_id, prevStatus, nextStatus, req.authUser!.sub, req.authUser!.role, `Dispatched on ${veh.label} (${body.name})`]
        );
      }

      await db.query(`UPDATE vehicles SET status = 'on_route', updated_at = NOW() WHERE id = $1`, [body.vehicleId]);
      for (const oldVehId of prevVehicleIds) {
        const rem = await db.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM assignments WHERE vehicle_id = $1 AND status = 'active'`,
          [oldVehId]
        );
        if (Number(rem.rows[0]?.count ?? 0) === 0) {
          await db.query(
            `UPDATE vehicles SET status = 'available', updated_at = NOW() WHERE id = $1 AND status = 'on_route'`,
            [oldVehId]
          );
        }
      }
      await db.query(`UPDATE drivers SET status = 'on_duty', assigned_vehicle_id = $2, updated_at = NOW() WHERE id = $1`, [
        body.driverId,
        body.vehicleId,
      ]);

      return rp.rows[0];
    });

    sendOk(req, res, { route: routePlan, optimization: optimized }, undefined, 201);
  } catch (err) {
    next(err);
  }
});

dispatchRouter.get('/routes', requireAuth, async (req, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role === 'customer' || user.role === 'warehouse_operator') {
      throw new AppError(403, 'FORBIDDEN', 'Route plans are only available to dispatchers, fleet managers, and assigned drivers.');
    }

    const filterSql = user.role === 'driver' ? `WHERE rp.driver_id = $1` : '';
    const params = user.role === 'driver' ? [user.driverId ?? '00000000-0000-0000-0000-000000000000'] : [];

    const plans = await query<Record<string, unknown>>(
      `SELECT rp.*, v.label AS vehicle_label, v.plate_number, du.full_name AS driver_name,
              w.code AS warehouse_code, w.name AS warehouse_name, w.lat AS origin_lat, w.lng AS origin_lng
       FROM route_plans rp
       JOIN vehicles v ON v.id = rp.vehicle_id
       JOIN drivers d ON d.id = rp.driver_id
       JOIN users du ON du.id = d.user_id
       JOIN warehouses w ON w.id = rp.origin_warehouse_id
       ${filterSql}
       ORDER BY rp.created_at DESC`,
      params
    );

    const stops = await query<Record<string, unknown>>(
      `SELECT rs.*, s.tracking_code, s.status AS shipment_status, s.weight_kg
       FROM route_stops rs
       JOIN shipments s ON s.id = rs.shipment_id
       ORDER BY rs.sequence_order ASC`
    );

    const stopsByPlan = new Map<string, Record<string, unknown>[]>();
    for (const st of stops.rows) {
      const pid = String(st.route_plan_id);
      if (!stopsByPlan.has(pid)) stopsByPlan.set(pid, []);
      stopsByPlan.get(pid)!.push(st);
    }

    sendOk(
      req,
      res,
      plans.rows.map((p) => ({ ...p, stops: stopsByPlan.get(String(p.id)) ?? [] }))
    );
  } catch (err) {
    next(err);
  }
});

dispatchRouter.patch(
  '/routes/stops/:stopId',
  requireAuth,
  requireRole('driver', 'dispatcher', 'fleet_admin'),
  async (req, res, next) => {
    try {
      const status = z.enum(['arrived', 'completed', 'skipped']).parse((req.body as { status?: string }).status);
      const user = req.authUser!;
      const stopRes = await query<{ id: string; route_plan_id: string; driver_id: string }>(
        `SELECT rs.id, rs.route_plan_id, rp.driver_id
         FROM route_stops rs JOIN route_plans rp ON rp.id = rs.route_plan_id
         WHERE rs.id = $1`,
        [req.params.stopId]
      );
      const stop = stopRes.rows[0];
      if (!stop) throw new AppError(404, 'STOP_NOT_FOUND', 'Route stop not found.');
      if (user.role === 'driver' && stop.driver_id !== user.driverId) {
        throw new AppError(403, 'FORBIDDEN', 'You can only update your own route stops.');
      }

      const upd = await query(
        `UPDATE route_stops
         SET status = $2,
             arrived_at = CASE WHEN $2 = 'arrived' THEN COALESCE(arrived_at, NOW()) ELSE arrived_at END,
             completed_at = CASE WHEN $2 = 'completed' THEN NOW() ELSE completed_at END
         WHERE id = $1 RETURNING *`,
        [stop.id, status]
      );
      sendOk(req, res, upd.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

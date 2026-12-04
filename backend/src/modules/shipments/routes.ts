import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../db/pool.js';
import { requireAuth, requireRole, recordAuditLog } from '../../middleware/auth.js';
import {
  enqueueNotification,
  generateCarrierLabelMock,
  geocodeAddressSandbox,
} from '../../services/integrations.js';
import { AppError, sendOk } from '../../utils/errors.js';

export const shipmentsRouter = Router();

export const VALID_TRANSITIONS: Record<string, string[]> = {
  draft: ['pending_dispatch', 'cancelled'],
  pending_dispatch: ['assigned', 'cancelled'],
  assigned: ['picked_up', 'at_warehouse', 'delayed', 'cancelled'],
  picked_up: ['in_transit', 'at_warehouse', 'delayed'],
  in_transit: ['at_warehouse', 'out_for_delivery', 'delayed', 'delivered'],
  at_warehouse: ['assigned', 'in_transit', 'out_for_delivery', 'delayed'],
  out_for_delivery: ['delivered', 'failed_delivery', 'delayed'],
  delayed: ['in_transit', 'at_warehouse', 'out_for_delivery', 'delivered', 'failed_delivery'],
  failed_delivery: ['pending_dispatch', 'out_for_delivery', 'cancelled'],
  delivered: [],
  cancelled: [],
};

const createShipmentSchema = z.object({
  trackingCode: z.string().min(4).max(32).optional(),
  customerId: z.string().uuid(),
  originWarehouseId: z.string().uuid(),
  destinationAddress: z.string().min(4).max(300),
  destinationCity: z.string().min(2).max(100).optional(),
  destinationLat: z.number().min(-90).max(90).optional(),
  destinationLng: z.number().min(-180).max(180).optional(),
  weightKg: z.number().positive().max(25000),
  volumeM3: z.number().positive().max(100),
  promisedAt: z.string().datetime(),
  simulateMapsRateLimit: z.boolean().optional(),
});

const statusUpdateSchema = z.object({
  status: z.enum([
    'pending_dispatch',
    'assigned',
    'picked_up',
    'in_transit',
    'at_warehouse',
    'out_for_delivery',
    'delivered',
    'delayed',
    'failed_delivery',
    'cancelled',
  ]),
  reason: z.string().min(2).max(300).optional(),
  warehouseId: z.string().uuid().optional(),
});

const podSchema = z.object({
  recipientName: z.string().min(2).max(120),
  signatureData: z.string().min(2).max(2000),
  photoRef: z.string().max(300).optional(),
  notes: z.string().max(500).optional(),
  deliveredLat: z.number().min(-90).max(90).optional(),
  deliveredLng: z.number().min(-180).max(180).optional(),
});

// Public / customer tracking lookup by tracking code — NEVER exposes sensitive GPS breadcrumbs
shipmentsRouter.get('/track/:trackingCode', async (req, res, next) => {
  try {
    const code = String(req.params.trackingCode || '').trim().toUpperCase();
    const resShip = await query(
      `SELECT s.id, s.tracking_code, s.destination_city, s.status, s.promised_at, s.eta_at, s.is_delayed,
              s.updated_at, w.name AS origin_warehouse_name, w.city AS origin_city
       FROM shipments s
       JOIN warehouses w ON w.id = s.origin_warehouse_id
       WHERE UPPER(s.tracking_code) = $1`,
      [code]
    );
    const ship = resShip.rows[0] as Record<string, unknown> | undefined;
    if (!ship) {
      throw new AppError(404, 'SHIPMENT_NOT_FOUND', `No shipment found for tracking code ${code}.`);
    }

    const [timeline, pod] = await Promise.all([
      query(
        `SELECT to_status AS status, reason, created_at
         FROM status_transitions WHERE shipment_id = $1 ORDER BY created_at ASC`,
        [ship.id]
      ),
      query(
        `SELECT recipient_name, photo_ref, notes, captured_at
         FROM delivery_proofs WHERE shipment_id = $1`,
        [ship.id]
      ),
    ]);

    sendOk(req, res, {
      tracking_code: ship.tracking_code,
      status: ship.status,
      origin_warehouse_name: ship.origin_warehouse_name,
      origin_city: ship.origin_city,
      destination_city: ship.destination_city,
      promised_at: ship.promised_at,
      eta_at: ship.eta_at,
      is_delayed: ship.is_delayed,
      timeline: timeline.rows,
      delivery_proof: pod.rows[0] ?? null,
    });
  } catch (err) {
    next(err);
  }
});

shipmentsRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const user = req.authUser!;
    const limit = Math.min(Math.max(Number(req.query.limit ?? 25), 1), 100);
    const offset = Math.max(Number(req.query.offset ?? 0), 0);
    const statusFilter = typeof req.query.status === 'string' && req.query.status ? req.query.status : null;
    const search = typeof req.query.search === 'string' && req.query.search.trim() ? req.query.search.trim() : null;

    const where: string[] = [];
    const params: unknown[] = [];

    if (user.role === 'customer') {
      params.push(user.sub);
      where.push(`s.customer_id = $${params.length}`);
    } else if (user.role === 'driver') {
      if (!user.driverId) {
        sendOk(req, res, [], { total: 0, limit, offset });
        return;
      }
      params.push(user.driverId);
      where.push(`a.driver_id = $${params.length}`);
    }

    if (statusFilter) {
      params.push(statusFilter);
      where.push(`s.status = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      where.push(`(s.tracking_code ILIKE $${params.length} OR s.destination_city ILIKE $${params.length} OR s.destination_address ILIKE $${params.length})`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const countRes = await query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM shipments s
       LEFT JOIN assignments a ON a.shipment_id = s.id AND a.status = 'active'
       ${whereSql}`,
      params
    );

    const listParams = [...params, limit, offset];
    const hideGpsCoords = user.role === 'customer' || user.role === 'warehouse_operator';
    const rows = await query(
      `SELECT s.id, s.tracking_code, s.customer_id, cu.full_name AS customer_name,
              s.origin_warehouse_id, w.code AS origin_warehouse_code, w.name AS origin_warehouse_name,
              w.lat AS origin_lat, w.lng AS origin_lng,
              s.destination_address, s.destination_city, s.destination_lat, s.destination_lng,
              s.weight_kg, s.volume_m3, s.status, s.promised_at, s.eta_at, s.is_delayed,
              s.carrier_label_code, s.version, s.created_at, s.updated_at,
              a.id AS assignment_id, a.driver_id, du.full_name AS driver_name,
              a.vehicle_id, v.label AS vehicle_label, v.plate_number AS vehicle_plate,
              ${
                hideGpsCoords
                  ? 'NULL::double precision AS latest_lat, NULL::double precision AS latest_lng, NULL::numeric AS latest_speed_kmh, lp.recorded_at AS last_ping_at'
                  : 'lp.lat AS latest_lat, lp.lng AS latest_lng, lp.speed_kmh AS latest_speed_kmh, lp.recorded_at AS last_ping_at'
              }
       FROM shipments s
       JOIN users cu ON cu.id = s.customer_id
       JOIN warehouses w ON w.id = s.origin_warehouse_id
       LEFT JOIN assignments a ON a.shipment_id = s.id AND a.status = 'active'
       LEFT JOIN drivers d ON d.id = a.driver_id
       LEFT JOIN users du ON du.id = d.user_id
       LEFT JOIN vehicles v ON v.id = a.vehicle_id
       LEFT JOIN latest_positions lp ON lp.shipment_id = s.id
       ${whereSql}
       ORDER BY s.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    sendOk(req, res, rows.rows, {
      total: Number(countRes.rows[0]?.total ?? 0),
      limit,
      offset,
    });
  } catch (err) {
    next(err);
  }
});

shipmentsRouter.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const user = req.authUser!;
    const found = await query<Record<string, unknown>>(
      `SELECT s.*, w.code AS origin_warehouse_code, w.name AS origin_warehouse_name,
              w.lat AS origin_lat, w.lng AS origin_lng,
              cu.full_name AS customer_name, cu.email AS customer_email,
              a.driver_id, a.vehicle_id, du.full_name AS driver_name, v.label AS vehicle_label, v.plate_number
       FROM shipments s
       JOIN warehouses w ON w.id = s.origin_warehouse_id
       JOIN users cu ON cu.id = s.customer_id
       LEFT JOIN assignments a ON a.shipment_id = s.id AND a.status = 'active'
       LEFT JOIN drivers d ON d.id = a.driver_id
       LEFT JOIN users du ON du.id = d.user_id
       LEFT JOIN vehicles v ON v.id = a.vehicle_id
       WHERE s.id = $1`,
      [req.params.id]
    );
    const shipment = found.rows[0];
    if (!shipment) {
      throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found.');
    }

    if (user.role === 'customer' && shipment.customer_id !== user.sub) {
      throw new AppError(403, 'FORBIDDEN', 'You can only view your own shipments.');
    }
    if (user.role === 'driver' && shipment.driver_id !== user.driverId) {
      throw new AppError(403, 'FORBIDDEN', 'Drivers can only view shipments assigned to them.');
    }

    const [transitions, pod, gpsHistory] = await Promise.all([
      query(
        `SELECT id, from_status, to_status, actor_role, reason, warehouse_id, created_at
         FROM status_transitions WHERE shipment_id = $1 ORDER BY created_at ASC`,
        [req.params.id]
      ),
      query(`SELECT * FROM delivery_proofs WHERE shipment_id = $1`, [req.params.id]),
      user.role === 'customer'
        ? Promise.resolve({ rows: [] })
        : query(
            `SELECT event_id, lat, lng, speed_kmh, heading_deg, recorded_at, ingested_at, source, is_valid, anomaly_reason
             FROM gps_events WHERE shipment_id = $1 ORDER BY recorded_at ASC`,
            [req.params.id]
          ),
    ]);

    sendOk(req, res, {
      shipment,
      transitions: transitions.rows,
      delivery_proof: pod.rows[0] ?? null,
      // Customers never receive raw GPS breadcrumb coordinates (Assessment 04 location security)
      gps_history: user.role === 'customer' ? null : gpsHistory.rows,
    });
  } catch (err) {
    next(err);
  }
});

shipmentsRouter.post('/', requireAuth, requireRole('dispatcher', 'fleet_admin'), async (req, res, next) => {
  try {
    const body = createShipmentSchema.parse(req.body);

    const whRes = await query<{ id: string; code: string }>(`SELECT id, code FROM warehouses WHERE id = $1`, [
      body.originWarehouseId,
    ]);
    const warehouse = whRes.rows[0];
    if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Origin warehouse not found.');

    const custRes = await query<{ id: string }>(`SELECT id FROM users WHERE id = $1 AND active = TRUE`, [
      body.customerId,
    ]);
    if (!custRes.rows[0]) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer account not found.');

    let lat = body.destinationLat;
    let lng = body.destinationLng;
    let city = body.destinationCity;
    if (lat === undefined || lng === undefined) {
      const geo = geocodeAddressSandbox(body.destinationAddress, Boolean(body.simulateMapsRateLimit));
      if (!geo.ok) {
        throw new AppError(429, 'GEOCODING_RATE_LIMIT', geo.error, { retryAfterSeconds: geo.retryAfterSeconds });
      }
      lat = geo.lat;
      lng = geo.lng;
      city = city || geo.city;
    }

    const trackingCode =
      body.trackingCode?.toUpperCase() || `RS-${crypto.randomInt(2000, 9999)}-${crypto.randomBytes(1).toString('hex').toUpperCase()}`;
    const labelRes = generateCarrierLabelMock(trackingCode, warehouse.code);
    const labelCode = labelRes.ok ? labelRes.labelCode : null;

    const created = await withTransaction(async (db) => {
      const ins = await db.query<Record<string, unknown>>(
        `INSERT INTO shipments (tracking_code, customer_id, origin_warehouse_id, destination_address, destination_city, destination_lat, destination_lng, weight_kg, volume_m3, status, promised_at, eta_at, carrier_label_code, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending_dispatch', $10, $10, $11, $12)
         RETURNING *`,
        [
          trackingCode,
          body.customerId,
          body.originWarehouseId,
          body.destinationAddress,
          city ?? 'Midwest Corridor',
          lat,
          lng,
          body.weightKg,
          body.volumeM3,
          body.promisedAt,
          labelCode,
          req.authUser!.sub,
        ]
      );
      const row = ins.rows[0];
      await db.query(
        `INSERT INTO status_transitions (shipment_id, from_status, to_status, changed_by, actor_role, reason, warehouse_id)
         VALUES ($1, NULL, 'pending_dispatch', $2, $3, 'Shipment order created', $4)`,
        [row.id, req.authUser!.sub, req.authUser!.role, body.originWarehouseId]
      );
      return row;
    });

    await enqueueNotification({
      shipmentId: String(created.id),
      recipientUserId: body.customerId,
      channel: 'email',
      eventType: 'SHIPMENT_CREATED',
      message: `Shipment ${trackingCode} has been scheduled from ${warehouse.code}.`,
      idempotencyKey: `ship-created-${created.id}`,
    });

    await recordAuditLog({
      req,
      action: 'SHIPMENT_CREATED',
      resourceType: 'shipment',
      resourceId: String(created.id),
      metadata: { trackingCode },
    });

    sendOk(req, res, created, undefined, 201);
  } catch (err) {
    next(err);
  }
});

shipmentsRouter.post(
  '/:id/status',
  requireAuth,
  requireRole('dispatcher', 'driver', 'warehouse_operator', 'fleet_admin'),
  async (req, res, next) => {
    try {
      const body = statusUpdateSchema.parse(req.body);
      const user = req.authUser!;

      if (user.role === 'driver') {
        const allowedDriverStates = ['picked_up', 'in_transit', 'out_for_delivery', 'delayed', 'failed_delivery'];
        if (!allowedDriverStates.includes(body.status)) {
          throw new AppError(403, 'FORBIDDEN_STATUS', 'Drivers cannot move shipments to this status.');
        }
      } else if (user.role === 'warehouse_operator') {
        const allowedWhStates = ['at_warehouse', 'in_transit', 'out_for_delivery', 'delayed'];
        if (!allowedWhStates.includes(body.status)) {
          throw new AppError(403, 'FORBIDDEN_STATUS', 'Warehouse operators only record dock arrival and departure statuses.');
        }
      }

      const updated = await withTransaction(async (db) => {
        const curRes = await db.query<{
          id: string;
          status: string;
          tracking_code: string;
          customer_id: string;
        }>(`SELECT id, status, tracking_code, customer_id FROM shipments WHERE id = $1 FOR UPDATE`, [req.params.id]);
        const cur = curRes.rows[0];
        if (!cur) throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found.');

        if (user.role === 'driver') {
          const own = await db.query(
            `SELECT id FROM assignments WHERE shipment_id = $1 AND driver_id = $2 AND status = 'active'`,
            [cur.id, user.driverId ?? '00000000-0000-0000-0000-000000000000']
          );
          if (!own.rows[0]) {
            throw new AppError(403, 'FORBIDDEN', 'You can only update shipments assigned to you.');
          }
        }

        const allowedNext = VALID_TRANSITIONS[cur.status] ?? [];
        if (!allowedNext.includes(body.status)) {
          throw new AppError(
            422,
            'INVALID_STATE_TRANSITION',
            `Cannot move shipment from "${cur.status}" to "${body.status}".`,
            { allowedNext }
          );
        }

        const isDelayed = body.status === 'delayed';
        const upd = await db.query<Record<string, unknown>>(
          `UPDATE shipments
           SET status = $2, is_delayed = CASE WHEN $3 THEN TRUE ELSE is_delayed END,
               version = version + 1, updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [cur.id, body.status, isDelayed]
        );

        await db.query(
          `INSERT INTO status_transitions (shipment_id, from_status, to_status, changed_by, actor_role, reason, warehouse_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [cur.id, cur.status, body.status, user.sub, user.role, body.reason ?? null, body.warehouseId ?? null]
        );

        if (body.status === 'delivered' || body.status === 'cancelled') {
          const actAssign = await db.query<{ vehicle_id: string }>(
            `UPDATE assignments SET status = $2, completed_at = NOW()
             WHERE shipment_id = $1 AND status = 'active'
             RETURNING vehicle_id`,
            [cur.id, body.status === 'delivered' ? 'completed' : 'cancelled']
          );
          await db.query(
            `UPDATE route_stops SET status = $2, completed_at = NOW()
             WHERE shipment_id = $1 AND status NOT IN ('completed', 'skipped')`,
            [cur.id, body.status === 'delivered' ? 'completed' : 'skipped']
          );
          if (actAssign.rows[0]) {
            const rem = await db.query<{ count: string }>(
              `SELECT COUNT(*)::text AS count FROM assignments WHERE vehicle_id = $1 AND status = 'active'`,
              [actAssign.rows[0].vehicle_id]
            );
            if (Number(rem.rows[0]?.count ?? 0) === 0) {
              await db.query(
                `UPDATE vehicles SET status = 'available', updated_at = NOW()
                 WHERE id = $1 AND status = 'on_route'`,
                [actAssign.rows[0].vehicle_id]
              );
            }
          }
        }

        return { shipment: upd.rows[0], prevStatus: cur.status, trackingCode: cur.tracking_code, customerId: cur.customer_id };
      });

      await enqueueNotification({
        shipmentId: String(req.params.id),
        recipientUserId: updated.customerId,
        channel: 'email',
        eventType: `SHIPMENT_${body.status.toUpperCase()}`,
        message: `Shipment ${updated.trackingCode} status changed to ${body.status.replaceAll('_', ' ')}.`,
        idempotencyKey: `status-${req.params.id}-${updated.prevStatus}-${body.status}-${Date.now()}`,
      });

      sendOk(req, res, updated.shipment);
    } catch (err) {
      next(err);
    }
  }
);

shipmentsRouter.post('/:id/pod', requireAuth, requireRole('driver', 'dispatcher', 'fleet_admin'), async (req, res, next) => {
  try {
    const body = podSchema.parse(req.body);
    const user = req.authUser!;

    const result = await withTransaction(async (db) => {
      const shipRes = await db.query<{ id: string; status: string; tracking_code: string; customer_id: string }>(
        `SELECT id, status, tracking_code, customer_id FROM shipments WHERE id = $1 FOR UPDATE`,
        [req.params.id]
      );
      const ship = shipRes.rows[0];
      if (!ship) throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found.');
      if (ship.status === 'cancelled') {
        throw new AppError(422, 'INVALID_STATE_TRANSITION', 'Cannot deliver a cancelled shipment.');
      }

      const assignRes = await db.query<{ id: string; driver_id: string; vehicle_id: string }>(
        `SELECT id, driver_id, vehicle_id FROM assignments WHERE shipment_id = $1 AND status = 'active'`,
        [ship.id]
      );
      const assign = assignRes.rows[0];
      if (!assign) {
        throw new AppError(422, 'UNASSIGNED_SHIPMENT', 'Shipment must have an active driver assignment before POD capture.');
      }
      if (user.role === 'driver' && assign.driver_id !== user.driverId) {
        throw new AppError(403, 'FORBIDDEN', 'Only the assigned driver can submit Proof of Delivery.');
      }

      const podRes = await db.query<Record<string, unknown>>(
        `INSERT INTO delivery_proofs (shipment_id, driver_id, recipient_name, signature_data, photo_ref, notes, delivered_lat, delivered_lng)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          ship.id,
          assign.driver_id,
          body.recipientName,
          body.signatureData,
          body.photoRef ?? null,
          body.notes ?? null,
          body.deliveredLat ?? null,
          body.deliveredLng ?? null,
        ]
      );

      await db.query(
        `UPDATE shipments SET status = 'delivered', is_delayed = FALSE, eta_at = NOW(), version = version + 1, updated_at = NOW() WHERE id = $1`,
        [ship.id]
      );
      await db.query(
        `INSERT INTO status_transitions (shipment_id, from_status, to_status, changed_by, actor_role, reason)
         VALUES ($1, $2, 'delivered', $3, $4, $5)`,
        [ship.id, ship.status, user.sub, user.role, `POD signed by ${body.recipientName}`]
      );
      await db.query(`UPDATE assignments SET status = 'completed', completed_at = NOW() WHERE id = $1`, [assign.id]);
      const affectedRoutes = await db.query<{ route_plan_id: string }>(
        `UPDATE route_stops SET status = 'completed', completed_at = NOW()
         WHERE shipment_id = $1 AND status != 'completed'
         RETURNING route_plan_id`,
        [ship.id]
      );
      for (const r of affectedRoutes.rows) {
        const openStops = await db.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM route_stops WHERE route_plan_id = $1 AND status NOT IN ('completed', 'skipped')`,
          [r.route_plan_id]
        );
        if (Number(openStops.rows[0]?.count ?? 0) === 0) {
          await db.query(`UPDATE route_plans SET status = 'completed', updated_at = NOW() WHERE id = $1`, [r.route_plan_id]);
        }
      }

      const remaining = await db.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM assignments WHERE vehicle_id = $1 AND status = 'active'`,
        [assign.vehicle_id]
      );
      if (Number(remaining.rows[0]?.count ?? 0) === 0) {
        await db.query(`UPDATE vehicles SET status = 'available', updated_at = NOW() WHERE id = $1 AND status = 'on_route'`, [
          assign.vehicle_id,
        ]);
      }

      return { pod: podRes.rows[0], trackingCode: ship.tracking_code, customerId: ship.customer_id };
    });

    await enqueueNotification({
      shipmentId: String(req.params.id),
      recipientUserId: result.customerId,
      channel: 'email',
      eventType: 'SHIPMENT_DELIVERED',
      message: `Shipment ${result.trackingCode} was delivered and signed by ${body.recipientName}.`,
      idempotencyKey: `pod-${req.params.id}`,
    });

    sendOk(req, res, result.pod, undefined, 201);
  } catch (err) {
    next(err);
  }
});

shipmentsRouter.get('/:id/label', requireAuth, async (req, res, next) => {
  try {
    const found = await query<{ tracking_code: string; code: string; customer_id: string; driver_id: string | null }>(
      `SELECT s.tracking_code, w.code, s.customer_id, a.driver_id
       FROM shipments s
       JOIN warehouses w ON w.id = s.origin_warehouse_id
       LEFT JOIN assignments a ON a.shipment_id = s.id AND a.status = 'active'
       WHERE s.id = $1`,
      [req.params.id]
    );
    const row = found.rows[0];
    if (!row) throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found.');
    if (req.authUser!.role === 'customer' && row.customer_id !== req.authUser!.sub) {
      throw new AppError(403, 'FORBIDDEN', 'Access denied.');
    }
    if (req.authUser!.role === 'driver' && row.driver_id !== req.authUser!.driverId) {
      throw new AppError(403, 'FORBIDDEN', 'Drivers can only view shipping labels for assigned orders.');
    }
    const label = generateCarrierLabelMock(row.tracking_code, row.code, req.query.simulateFailure === '1');
    if (!label.ok) {
      throw new AppError(503, 'CARRIER_LABEL_UNAVAILABLE', label.error);
    }
    sendOk(req, res, label);
  } catch (err) {
    next(err);
  }
});

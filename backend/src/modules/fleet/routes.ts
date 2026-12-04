import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../db/pool.js';
import { requireAuth, requireRole, recordAuditLog } from '../../middleware/auth.js';
import { AppError, sendOk } from '../../utils/errors.js';

export const fleetRouter = Router();

const createVehicleSchema = z.object({
  plateNumber: z.string().min(3).max(24),
  label: z.string().min(2).max(60),
  vehicleType: z.enum(['van', 'box_truck', 'semi', 'cargo_bike']),
  capacityKg: z.number().positive().max(40000),
  capacityM3: z.number().positive().max(150),
  currentWarehouseId: z.string().uuid().optional(),
  odometerKm: z.number().int().min(0).default(0),
});

const maintenanceSchema = z.object({
  vehicleId: z.string().uuid(),
  maintenanceType: z.enum(['routine', 'inspection', 'repair', 'tire_brake']),
  description: z.string().min(4).max(400),
  costCents: z.number().int().min(0).default(0),
  scheduledFor: z.string().datetime(),
  putVehicleInMaintenance: z.boolean().default(true),
});

fleetRouter.get('/warehouses', requireAuth, async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT w.*,
              (SELECT COUNT(*)::int FROM shipments s WHERE s.origin_warehouse_id = w.id AND s.status IN ('pending_dispatch','at_warehouse','assigned')) AS active_shipments
       FROM warehouses w ORDER BY w.code ASC`
    );
    sendOk(req, res, rows.rows);
  } catch (err) {
    next(err);
  }
});

fleetRouter.get('/vehicles', requireAuth, requireRole('dispatcher', 'fleet_admin', 'driver', 'warehouse_operator'), async (req, res, next) => {
  try {
    const statusFilter = typeof req.query.status === 'string' && req.query.status ? req.query.status : null;
    const rows = statusFilter
      ? await query(
          `SELECT v.*, w.code AS warehouse_code, w.name AS warehouse_name
           FROM vehicles v LEFT JOIN warehouses w ON w.id = v.current_warehouse_id
           WHERE v.status = $1 ORDER BY v.label ASC`,
          [statusFilter]
        )
      : await query(
          `SELECT v.*, w.code AS warehouse_code, w.name AS warehouse_name
           FROM vehicles v LEFT JOIN warehouses w ON w.id = v.current_warehouse_id
           ORDER BY v.label ASC`
        );
    sendOk(req, res, rows.rows);
  } catch (err) {
    next(err);
  }
});

fleetRouter.post('/vehicles', requireAuth, requireRole('fleet_admin'), async (req, res, next) => {
  try {
    const body = createVehicleSchema.parse(req.body);
    const ins = await query<Record<string, unknown>>(
      `INSERT INTO vehicles (plate_number, label, vehicle_type, capacity_kg, capacity_m3, current_warehouse_id, odometer_km)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        body.plateNumber.toUpperCase(),
        body.label,
        body.vehicleType,
        body.capacityKg,
        body.capacityM3,
        body.currentWarehouseId ?? null,
        body.odometerKm,
      ]
    );
    await recordAuditLog({
      req,
      action: 'VEHICLE_CREATED',
      resourceType: 'vehicle',
      resourceId: String(ins.rows[0].id),
    });
    sendOk(req, res, ins.rows[0], undefined, 201);
  } catch (err) {
    next(err);
  }
});

fleetRouter.get('/drivers', requireAuth, requireRole('dispatcher', 'fleet_admin'), async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT d.id, d.user_id, u.full_name, u.email, d.license_number, d.phone, d.status,
              d.home_warehouse_id, w.code AS home_warehouse_code,
              d.assigned_vehicle_id, v.label AS vehicle_label, v.plate_number
       FROM drivers d
       JOIN users u ON u.id = d.user_id
       LEFT JOIN warehouses w ON w.id = d.home_warehouse_id
       LEFT JOIN vehicles v ON v.id = d.assigned_vehicle_id
       ORDER BY u.full_name ASC`
    );
    sendOk(req, res, rows.rows);
  } catch (err) {
    next(err);
  }
});

fleetRouter.get('/maintenance', requireAuth, requireRole('fleet_admin'), async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT m.*, v.label AS vehicle_label, v.plate_number, v.status AS vehicle_status
       FROM maintenance_records m
       JOIN vehicles v ON v.id = m.vehicle_id
       ORDER BY m.created_at DESC`
    );
    sendOk(req, res, rows.rows);
  } catch (err) {
    next(err);
  }
});

fleetRouter.post('/maintenance', requireAuth, requireRole('fleet_admin'), async (req, res, next) => {
  try {
    const body = maintenanceSchema.parse(req.body);
    const created = await withTransaction(async (db) => {
      const vehRes = await db.query<{ id: string; status: string }>(
        `SELECT id, status FROM vehicles WHERE id = $1 FOR UPDATE`,
        [body.vehicleId]
      );
      const veh = vehRes.rows[0];
      if (!veh) throw new AppError(404, 'VEHICLE_NOT_FOUND', 'Vehicle not found.');
      if (body.putVehicleInMaintenance && veh.status === 'on_route') {
        throw new AppError(409, 'VEHICLE_ON_ROUTE', 'Cannot place an on-route vehicle into maintenance until its active delivery completes.');
      }

      const rec = await db.query<Record<string, unknown>>(
        `INSERT INTO maintenance_records (vehicle_id, reported_by, maintenance_type, description, status, cost_cents, scheduled_for)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [
          body.vehicleId,
          req.authUser!.sub,
          body.maintenanceType,
          body.description,
          body.putVehicleInMaintenance ? 'in_progress' : 'scheduled',
          body.costCents,
          body.scheduledFor,
        ]
      );

      if (body.putVehicleInMaintenance) {
        await db.query(`UPDATE vehicles SET status = 'in_maintenance', updated_at = NOW() WHERE id = $1`, [
          body.vehicleId,
        ]);
      }
      return rec.rows[0];
    });

    sendOk(req, res, created, undefined, 201);
  } catch (err) {
    next(err);
  }
});

fleetRouter.patch('/maintenance/:id/complete', requireAuth, requireRole('fleet_admin'), async (req, res, next) => {
  try {
    const body = z.object({ costCents: z.number().int().min(0).optional() }).parse(req.body ?? {});
    const updated = await withTransaction(async (db) => {
      const mRes = await db.query<{ id: string; vehicle_id: string; status: string }>(
        `SELECT id, vehicle_id, status FROM maintenance_records WHERE id = $1 FOR UPDATE`,
        [req.params.id]
      );
      const m = mRes.rows[0];
      if (!m) throw new AppError(404, 'MAINTENANCE_NOT_FOUND', 'Maintenance record not found.');
      if (m.status === 'completed') {
        throw new AppError(409, 'ALREADY_COMPLETED', 'Maintenance record is already completed.');
      }

      const rec = await db.query<Record<string, unknown>>(
        `UPDATE maintenance_records
         SET status = 'completed', cost_cents = COALESCE($2, cost_cents), completed_at = NOW()
         WHERE id = $1 RETURNING *`,
        [m.id, body.costCents ?? null]
      );
      await db.query(
        `UPDATE vehicles SET status = 'available', updated_at = NOW() WHERE id = $1 AND status = 'in_maintenance'`,
        [m.vehicle_id]
      );
      return rec.rows[0];
    });
    sendOk(req, res, updated);
  } catch (err) {
    next(err);
  }
});

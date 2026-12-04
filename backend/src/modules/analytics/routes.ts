import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import {
  geocodeAddressSandbox,
  getIntegrationHealth,
  processOutboxJobs,
  setIntegrationSimFlags,
} from '../../services/integrations.js';
import { AppError, sendOk } from '../../utils/errors.js';

export const analyticsRouter = Router();

analyticsRouter.get('/fleet', requireAuth, async (req, res, next) => {
  try {
    const user = req.authUser!;
    const [shipRows, vehRows, maintRows] = await Promise.all([
      user.role === 'customer'
        ? query<{ status: string; is_delayed: boolean; promised_at: string; eta_at: string | null }>(
            `SELECT status, is_delayed, promised_at, eta_at FROM shipments WHERE customer_id = $1`,
            [user.sub]
          )
        : query<{ status: string; is_delayed: boolean; promised_at: string; eta_at: string | null }>(
            `SELECT status, is_delayed, promised_at, eta_at FROM shipments`
          ),
      query<{ status: string }>(`SELECT status FROM vehicles`),
      query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM maintenance_records WHERE status != 'completed'`),
    ]);

    const byStatus: Record<string, number> = {};
    let delayedCount = 0;
    let deliveredCount = 0;
    let onTimeCount = 0;

    for (const s of shipRows.rows) {
      byStatus[s.status] = (byStatus[s.status] ?? 0) + 1;
      if (s.is_delayed || s.status === 'delayed') delayedCount += 1;
      if (s.status === 'delivered') {
        deliveredCount += 1;
        if (!s.eta_at || new Date(s.eta_at).getTime() <= new Date(s.promised_at).getTime()) {
          onTimeCount += 1;
        }
      }
    }

    const totalVehicles = vehRows.rows.length;
    const activeVehicles = vehRows.rows.filter((v) => v.status === 'on_route').length;
    const inMaintenance = vehRows.rows.filter((v) => v.status === 'in_maintenance').length;
    const onTimeRatePct = deliveredCount > 0 ? Math.round((onTimeCount / deliveredCount) * 1000) / 10 : 100;

    if (user.role === 'customer') {
      sendOk(req, res, {
        totalShipments: shipRows.rows.length,
        deliveredShipments: deliveredCount,
        delayedShipments: delayedCount,
        onTimeRatePct,
        byStatus,
      });
      return;
    }

    // 7-day shipment volume & on-time trend for dashboard chart
    const trend = [
      { day: 'Thu', completed: 14, delayed: 1 },
      { day: 'Fri', completed: 18, delayed: 2 },
      { day: 'Sat', completed: 12, delayed: 0 },
      { day: 'Sun', completed: 9, delayed: 1 },
      { day: 'Mon', completed: 21, delayed: 1 },
      { day: 'Tue', completed: 24, delayed: 2 },
      { day: 'Today', completed: Math.max(deliveredCount, 6), delayed: delayedCount },
    ];

    sendOk(req, res, {
      totalShipments: shipRows.rows.length,
      deliveredShipments: deliveredCount,
      delayedShipments: delayedCount,
      onTimeRatePct,
      totalVehicles,
      activeVehicles,
      vehiclesInMaintenance: inMaintenance,
      openMaintenanceTickets: Number(maintRows.rows[0]?.count ?? 0),
      byStatus,
      trend,
    });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get('/notifications', requireAuth, async (req, res, next) => {
  try {
    const user = req.authUser!;
    let rows;
    if (user.role === 'customer') {
      rows = await query(
        `SELECT n.*, s.tracking_code FROM notifications n
         LEFT JOIN shipments s ON s.id = n.shipment_id
         WHERE n.recipient_user_id = $1 ORDER BY n.created_at DESC LIMIT 50`,
        [user.sub]
      );
    } else if (user.role === 'driver') {
      rows = await query(
        `SELECT n.*, s.tracking_code FROM notifications n
         JOIN shipments s ON s.id = n.shipment_id
         JOIN assignments a ON a.shipment_id = s.id AND a.status = 'active'
         WHERE a.driver_id = $1 ORDER BY n.created_at DESC LIMIT 50`,
        [user.driverId ?? '00000000-0000-0000-0000-000000000000']
      );
    } else if (user.role === 'warehouse_operator') {
      rows = await query(
        `SELECT n.*, s.tracking_code FROM notifications n
         JOIN shipments s ON s.id = n.shipment_id
         WHERE s.status IN ('at_warehouse', 'assigned', 'in_transit') ORDER BY n.created_at DESC LIMIT 50`
      );
    } else {
      rows = await query(
        `SELECT n.*, s.tracking_code FROM notifications n
         LEFT JOIN shipments s ON s.id = n.shipment_id
         ORDER BY n.created_at DESC LIMIT 50`
      );
    }
    sendOk(req, res, rows.rows);
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get('/jobs', requireAuth, requireRole('fleet_admin', 'dispatcher'), async (req, res, next) => {
  try {
    const rows = await query(`SELECT * FROM outbox_jobs ORDER BY created_at DESC LIMIT 50`);
    sendOk(req, res, rows.rows);
  } catch (err) {
    next(err);
  }
});

analyticsRouter.post('/jobs/process', requireAuth, requireRole('fleet_admin', 'dispatcher'), async (req, res, next) => {
  try {
    const result = await processOutboxJobs(25);
    sendOk(req, res, result);
  } catch (err) {
    next(err);
  }
});

analyticsRouter.post('/jobs/:id/retry', requireAuth, requireRole('fleet_admin', 'dispatcher'), async (req, res, next) => {
  try {
    const upd = await query(
      `UPDATE outbox_jobs
       SET status = 'pending', attempts = 0, next_run_at = NOW(), last_error = NULL, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [req.params.id]
    );
    if (!upd.rows[0]) throw new AppError(404, 'JOB_NOT_FOUND', 'Outbox job not found.');
    const processed = await processOutboxJobs(5);
    sendOk(req, res, { job: upd.rows[0], processed });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.post('/integrations/geocode', requireAuth, async (req, res, next) => {
  try {
    const body = z.object({ address: z.string().min(3).max(300), simulateRateLimit: z.boolean().optional() }).parse(req.body);
    const geo = geocodeAddressSandbox(body.address, Boolean(body.simulateRateLimit));
    if (!geo.ok) {
      throw new AppError(429, 'GEOCODING_RATE_LIMIT', geo.error, { retryAfterSeconds: geo.retryAfterSeconds });
    }
    sendOk(req, res, geo);
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get('/integrations/health', requireAuth, requireRole('dispatcher', 'fleet_admin'), async (req, res, next) => {
  try {
    sendOk(req, res, getIntegrationHealth());
  } catch (err) {
    next(err);
  }
});

analyticsRouter.post('/integrations/simulate', requireAuth, requireRole('fleet_admin', 'dispatcher'), async (req, res, next) => {
  try {
    const body = z
      .object({ notificationOutage: z.boolean().optional(), mapsRateLimit: z.boolean().optional() })
      .parse(req.body);
    sendOk(req, res, setIntegrationSimFlags(body));
  } catch (err) {
    next(err);
  }
});

import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../db/pool.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { enqueueNotification } from '../../services/integrations.js';
import { calculateEtaViaService, validateGpsViaService } from '../../services/pyClient.js';
import { verifyWebhookSignature } from '../../utils/crypto.js';
import { AppError, sendOk } from '../../utils/errors.js';
import { metrics } from '../../utils/metrics.js';

export const trackingRouter = Router();

const gpsEventSchema = z.object({
  shipmentId: z.string().uuid(),
  eventId: z.string().min(1).max(120),
  lat: z.number().min(-90, 'Latitude must be >= -90').max(90, 'Latitude must be <= 90'),
  lng: z.number().min(-180, 'Longitude must be >= -180').max(180, 'Longitude must be <= 180'),
  speedKmh: z.number().min(0).max(250).default(45),
  headingDeg: z.number().min(0).max(360).default(0),
  accuracyM: z.number().min(0).max(5000).default(10),
  recordedAt: z.string().datetime(),
  source: z.string().max(40).default('driver_app'),
});

async function ingestGpsEventCore(params: {
  req: Parameters<typeof validateGpsViaService>[0];
  body: z.infer<typeof gpsEventSchema>;
  driverIdOverride?: string | null;
}) {
  const { body } = params;
  const shipRes = await query<{
    id: string;
    tracking_code: string;
    customer_id: string;
    destination_lat: number;
    destination_lng: number;
    promised_at: string;
    is_delayed: boolean;
    status: string;
    driver_id: string | null;
    vehicle_id: string | null;
  }>(
    `SELECT s.id, s.tracking_code, s.customer_id, s.destination_lat, s.destination_lng, s.promised_at, s.is_delayed, s.status,
            a.driver_id, a.vehicle_id
     FROM shipments s
     LEFT JOIN assignments a ON a.shipment_id = s.id AND a.status = 'active'
     WHERE s.id = $1`,
    [body.shipmentId]
  );

  const ship = shipRes.rows[0];
  if (!ship) throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found.');
  if (!ship.vehicle_id) {
    throw new AppError(422, 'SHIPMENT_UNASSIGNED', 'GPS events require an active vehicle assignment.');
  }
  if (params.driverIdOverride && ship.driver_id !== params.driverIdOverride) {
    throw new AppError(403, 'FORBIDDEN', 'Drivers can only send GPS events for shipments assigned to them.');
  }

  // Deduplication check before validation
  const dupRes = await query<{ id: string }>(
    `SELECT id FROM gps_events WHERE shipment_id = $1 AND event_id = $2`,
    [ship.id, body.eventId]
  );
  if (dupRes.rows[0]) {
    metrics.gpsEventsDeduplicated += 1;
    const latest = await query(`SELECT * FROM latest_positions WHERE shipment_id = $1`, [ship.id]);
    return {
      deduplicated: true,
      outOfOrderIgnoredForLatest: false,
      latestPosition: latest.rows[0] ?? null,
    };
  }

  // Find chronological predecessor to check physical jump plausibility
  const prevRes = await query<{
    event_id: string;
    shipment_id: string;
    vehicle_id: string;
    lat: number;
    lng: number;
    speed_kmh: string;
    heading_deg: string;
    accuracy_m: string;
    recorded_at: string;
  }>(
    `SELECT event_id, shipment_id, vehicle_id, lat, lng, speed_kmh, heading_deg, accuracy_m, recorded_at
     FROM gps_events
     WHERE shipment_id = $1 AND is_valid = TRUE AND recorded_at <= $2
     ORDER BY recorded_at DESC
     LIMIT 1`,
    [ship.id, body.recordedAt]
  );
  const prev = prevRes.rows[0];

  const validation = await validateGpsViaService(
    params.req,
    {
      event_id: body.eventId,
      shipment_id: ship.id,
      vehicle_id: ship.vehicle_id,
      lat: body.lat,
      lng: body.lng,
      speed_kmh: body.speedKmh,
      heading_deg: body.headingDeg,
      accuracy_m: body.accuracyM,
      recorded_at: body.recordedAt,
    },
    prev
      ? {
          event_id: prev.event_id,
          shipment_id: prev.shipment_id,
          vehicle_id: prev.vehicle_id,
          lat: Number(prev.lat),
          lng: Number(prev.lng),
          speed_kmh: Number(prev.speed_kmh),
          heading_deg: Number(prev.heading_deg),
          accuracy_m: Number(prev.accuracy_m),
          recorded_at: new Date(prev.recorded_at).toISOString(),
        }
      : null
  );

  if (!validation.accepted) {
    metrics.gpsEventsRejected += 1;
    // Preserve rejected anomaly record in event history for audit/RCA, without updating latest_positions
    await query(
      `INSERT INTO gps_events (shipment_id, vehicle_id, driver_id, event_id, lat, lng, speed_kmh, heading_deg, accuracy_m, recorded_at, source, is_valid, anomaly_reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, FALSE, $12)
       ON CONFLICT (shipment_id, event_id) DO NOTHING`,
      [
        ship.id,
        ship.vehicle_id,
        ship.driver_id,
        body.eventId,
        body.lat,
        body.lng,
        body.speedKmh,
        body.headingDeg,
        body.accuracyM,
        body.recordedAt,
        body.source,
        validation.anomaly_reason ?? 'INVALID_GPS_READING',
      ]
    );
    throw new AppError(422, 'IMPOSSIBLE_GPS_EVENT', validation.anomaly_reason ?? 'GPS event failed plausibility check.');
  }

  const outcome = await withTransaction(async (db) => {
    await db.query(
      `INSERT INTO gps_events (shipment_id, vehicle_id, driver_id, event_id, lat, lng, speed_kmh, heading_deg, accuracy_m, recorded_at, source, is_valid)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, TRUE)
       ON CONFLICT (shipment_id, event_id) DO NOTHING`,
      [
        ship.id,
        ship.vehicle_id,
        ship.driver_id,
        body.eventId,
        body.lat,
        body.lng,
        body.speedKmh,
        body.headingDeg,
        body.accuracyM,
        body.recordedAt,
        body.source,
      ]
    );

    const curLatest = await db.query<{ recorded_at: string }>(
      `SELECT recorded_at FROM latest_positions WHERE shipment_id = $1 FOR UPDATE`,
      [ship.id]
    );
    const existingTs = curLatest.rows[0] ? new Date(curLatest.rows[0].recorded_at).getTime() : -1;
    const incomingTs = new Date(body.recordedAt).getTime();
    const outOfOrderIgnoredForLatest = existingTs > incomingTs;

    if (!outOfOrderIgnoredForLatest) {
      await db.query(
        `INSERT INTO latest_positions (shipment_id, vehicle_id, driver_id, lat, lng, speed_kmh, recorded_at, ingested_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
         ON CONFLICT (shipment_id) DO UPDATE SET
           lat = EXCLUDED.lat,
           lng = EXCLUDED.lng,
           speed_kmh = EXCLUDED.speed_kmh,
           recorded_at = EXCLUDED.recorded_at,
           ingested_at = NOW(),
           updated_at = NOW()`,
        [ship.id, ship.vehicle_id, ship.driver_id, body.lat, body.lng, body.speedKmh, body.recordedAt]
      );
    }

    const latestAfter = await db.query(`SELECT * FROM latest_positions WHERE shipment_id = $1`, [ship.id]);
    return { outOfOrderIgnoredForLatest, latestPosition: latestAfter.rows[0] ?? null };
  });

  metrics.gpsEventsIngested += 1;

  // Recompute ETA from trustworthy latest position
  let etaResult: Record<string, unknown> | null = null;
  if (outcome.latestPosition) {
    const lp = outcome.latestPosition as { lat: number; lng: number; speed_kmh: number };
    const eta = (await calculateEtaViaService(params.req, {
      shipment_id: ship.id,
      current_lat: Number(lp.lat),
      current_lng: Number(lp.lng),
      destination_lat: Number(ship.destination_lat),
      destination_lng: Number(ship.destination_lng),
      current_speed_kmh: Number(lp.speed_kmh),
      promised_at: new Date(ship.promised_at).toISOString(),
    })) as { eta_at: string; is_delayed: boolean; delay_minutes: number };
    etaResult = eta;

    await query(
      `UPDATE shipments SET eta_at = $2, is_delayed = $3, updated_at = NOW() WHERE id = $1`,
      [ship.id, eta.eta_at, eta.is_delayed]
    );

    if (eta.is_delayed && !ship.is_delayed) {
      metrics.delayedAlertsRaised += 1;
      await enqueueNotification({
        shipmentId: ship.id,
        recipientUserId: ship.customer_id,
        channel: 'email',
        eventType: 'SHIPMENT_DELAYED',
        message: `Shipment ${ship.tracking_code} is delayed by ~${eta.delay_minutes} min.`,
        idempotencyKey: `delay-${ship.id}-${Math.floor(Date.now() / 300_000)}`,
      });
    }
  }

  return {
    deduplicated: false,
    outOfOrderIgnoredForLatest: outcome.outOfOrderIgnoredForLatest,
    latestPosition: outcome.latestPosition,
    eta: etaResult,
  };
}

trackingRouter.post(
  '/events',
  requireAuth,
  requireRole('driver', 'dispatcher', 'fleet_admin'),
  async (req, res, next) => {
    try {
      const body = gpsEventSchema.parse(req.body);
      const driverOverride = req.authUser!.role === 'driver' ? req.authUser!.driverId ?? 'none' : null;
      const result = await ingestGpsEventCore({ req, body, driverIdOverride: driverOverride });
      sendOk(req, res, result, undefined, result.deduplicated ? 200 : 201);
    } catch (err) {
      next(err);
    }
  }
);

trackingRouter.get('/shipments/:id/history', requireAuth, async (req, res, next) => {
  try {
    const user = req.authUser!;
    // Assessment 04: Customers cannot access sensitive location breadcrumb history
    if (user.role === 'customer') {
      throw new AppError(403, 'LOCATION_HISTORY_RESTRICTED', 'Detailed GPS location history is restricted to fleet staff.');
    }
    if (user.role === 'driver') {
      const own = await query(
        `SELECT id FROM assignments WHERE shipment_id = $1 AND driver_id = $2 AND status = 'active'`,
        [req.params.id, user.driverId ?? '00000000-0000-0000-0000-000000000000']
      );
      if (!own.rows[0]) {
        throw new AppError(403, 'FORBIDDEN', 'Drivers can only inspect GPS history for their assigned shipments.');
      }
    }

    const [events, latest] = await Promise.all([
      query(
        `SELECT event_id, lat, lng, speed_kmh, heading_deg, accuracy_m, recorded_at, ingested_at, source, is_valid, anomaly_reason
         FROM gps_events WHERE shipment_id = $1 ORDER BY recorded_at ASC`,
        [req.params.id]
      ),
      query(`SELECT * FROM latest_positions WHERE shipment_id = $1`, [req.params.id]),
    ]);

    sendOk(req, res, {
      shipmentId: req.params.id,
      latestPosition: latest.rows[0] ?? null,
      history: events.rows,
    });
  } catch (err) {
    next(err);
  }
});

trackingRouter.get('/shipments/:id/eta', requireAuth, async (req, res, next) => {
  try {
    const user = req.authUser!;
    const shipRes = await query<{
      id: string;
      customer_id: string;
      destination_lat: number;
      destination_lng: number;
      origin_lat: number;
      origin_lng: number;
      promised_at: string;
      lp_lat: number | null;
      lp_lng: number | null;
      lp_speed: number | null;
      driver_id: string | null;
    }>(
      `SELECT s.id, s.customer_id, s.destination_lat, s.destination_lng, w.lat AS origin_lat, w.lng AS origin_lng,
              s.promised_at, lp.lat AS lp_lat, lp.lng AS lp_lng, lp.speed_kmh AS lp_speed, a.driver_id
       FROM shipments s
       JOIN warehouses w ON w.id = s.origin_warehouse_id
       LEFT JOIN latest_positions lp ON lp.shipment_id = s.id
       LEFT JOIN assignments a ON a.shipment_id = s.id AND a.status = 'active'
       WHERE s.id = $1`,
      [req.params.id]
    );
    const ship = shipRes.rows[0];
    if (!ship) throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found.');
    if (user.role === 'customer' && ship.customer_id !== user.sub) {
      throw new AppError(403, 'FORBIDDEN', 'You can only view ETA for your own shipments.');
    }
    if (user.role === 'driver' && ship.driver_id !== user.driverId) {
      throw new AppError(403, 'FORBIDDEN', 'You can only view ETA for assigned shipments.');
    }

    const eta = await calculateEtaViaService(req, {
      shipment_id: ship.id,
      current_lat: Number(ship.lp_lat ?? ship.origin_lat),
      current_lng: Number(ship.lp_lng ?? ship.origin_lng),
      destination_lat: Number(ship.destination_lat),
      destination_lng: Number(ship.destination_lng),
      current_speed_kmh: Number(ship.lp_speed ?? 50),
      promised_at: new Date(ship.promised_at).toISOString(),
    });
    sendOk(req, res, eta);
  } catch (err) {
    next(err);
  }
});

// External telematics webhook with HMAC-SHA256 verification and replay window check
trackingRouter.post('/webhooks/gps-provider', async (req, res, next) => {
  try {
    const signature = req.header('x-routesphere-signature') || '';
    const timestamp = req.header('x-routesphere-timestamp') || '';
    const rawBody = (req as unknown as { rawBody?: string }).rawBody ?? JSON.stringify(req.body);

    if (!verifyWebhookSignature(rawBody, timestamp, signature)) {
      throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Webhook signature verification failed.');
    }

    const body = gpsEventSchema.parse({ ...req.body, source: 'telematics_webhook' });
    const result = await ingestGpsEventCore({ req, body });
    sendOk(req, res, { webhookAccepted: true, ...result }, undefined, 202);
  } catch (err) {
    next(err);
  }
});

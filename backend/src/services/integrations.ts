import crypto from 'node:crypto';
import { query } from '../db/pool.js';
import { metrics } from '../utils/metrics.js';

const KNOWN_CITY_COORDS: Record<string, { lat: number; lng: number; city: string }> = {
  chicago: { lat: 41.8781, lng: -87.6298, city: 'Chicago, IL' },
  evanston: { lat: 42.0451, lng: -87.6877, city: 'Evanston, IL' },
  naperville: { lat: 41.7508, lng: -88.1535, city: 'Naperville, IL' },
  'oak park': { lat: 41.885, lng: -87.7845, city: 'Oak Park, IL' },
  milwaukee: { lat: 43.0389, lng: -87.9065, city: 'Milwaukee, WI' },
  madison: { lat: 43.0731, lng: -89.4012, city: 'Madison, WI' },
  indianapolis: { lat: 39.7684, lng: -86.1581, city: 'Indianapolis, IN' },
  detroit: { lat: 42.3314, lng: -83.0458, city: 'Detroit, MI' },
};

let simulatedNotificationOutage = false;
let simulatedMapsRateLimit = false;

export function setIntegrationSimFlags(flags: { notificationOutage?: boolean; mapsRateLimit?: boolean }) {
  if (typeof flags.notificationOutage === 'boolean') simulatedNotificationOutage = flags.notificationOutage;
  if (typeof flags.mapsRateLimit === 'boolean') simulatedMapsRateLimit = flags.mapsRateLimit;
  return { simulatedNotificationOutage, simulatedMapsRateLimit };
}

export function getIntegrationHealth() {
  return {
    maps: { mode: 'sandbox', rateLimited: simulatedMapsRateLimit },
    notifications: { mode: 'sandbox', outageSimulated: simulatedNotificationOutage },
    carrierLabel: { mode: 'sandbox', status: 'healthy' },
  };
}

/** Deterministic geocoding adapter with simulated 429 rate-limit handling. */
export function geocodeAddressSandbox(address: string, simulateRateLimit = false) {
  if (simulateRateLimit || simulatedMapsRateLimit) {
    return {
      ok: false as const,
      statusCode: 429,
      retryAfterSeconds: 5,
      error: 'MAPS_RATE_LIMITED: Geocoding sandbox rate limit reached; retry after backoff.',
    };
  }

  const lower = address.toLowerCase();
  for (const [key, coords] of Object.entries(KNOWN_CITY_COORDS)) {
    if (lower.includes(key)) {
      const jitter = (crypto.createHash('md5').update(address).digest()[0] - 128) * 0.0002;
      return {
        ok: true as const,
        lat: Number((coords.lat + jitter).toFixed(4)),
        lng: Number((coords.lng - jitter).toFixed(4)),
        city: coords.city,
        provider: 'maps-sandbox',
      };
    }
  }

  const hash = crypto.createHash('sha256').update(address).digest();
  const lat = Number((41.6 + (hash[0] / 255) * 1.4).toFixed(4));
  const lng = Number((-88.3 + (hash[1] / 255) * 1.6).toFixed(4));
  return {
    ok: true as const,
    lat,
    lng,
    city: 'Midwest Corridor',
    provider: 'maps-sandbox',
  };
}

export function generateCarrierLabelMock(trackingCode: string, warehouseCode: string, simulateFailure = false) {
  if (simulateFailure) {
    return { ok: false as const, statusCode: 503, error: 'CARRIER_API_UNAVAILABLE: Label provider timeout' };
  }
  const cleanCode = trackingCode.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  const labelCode = `LBL-${cleanCode}-${warehouseCode.replace(/[^A-Z0-9]/gi, '').slice(0, 3).toUpperCase()}`;
  return {
    ok: true as const,
    labelCode,
    barcodePayload: `RS|${labelCode}|${warehouseCode}`,
    provider: 'carrier-label-sandbox',
  };
}

/** Enqueues a notification and an idempotent outbox delivery job. */
export async function enqueueNotification(params: {
  shipmentId: string | null;
  recipientUserId: string | null;
  channel: 'email' | 'sms' | 'webhook' | 'in_app';
  eventType: string;
  message: string;
  idempotencyKey: string;
}) {
  const inserted = await query<{ id: string }>(
    `INSERT INTO notifications (shipment_id, recipient_user_id, channel, event_type, message, status, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, 'pending', $6)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id`,
    [params.shipmentId, params.recipientUserId, params.channel, params.eventType, params.message, params.idempotencyKey]
  );

  const notifId = inserted.rows[0]?.id;
  if (!notifId) return { deduplicated: true };

  await query(
    `INSERT INTO outbox_jobs (job_type, payload, idempotency_key, status, max_attempts)
     VALUES ('SEND_NOTIFICATION', $1::jsonb, $2, 'pending', 3)
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [JSON.stringify({ notificationId: notifId }), `job:${params.idempotencyKey}`]
  );

  return processOutboxJobs(5);
}

/** Retry-safe, idempotent outbox processor with exponential backoff and dead-letter handling. */
export async function processOutboxJobs(limit = 20): Promise<{ processed: number; sent: number; deadLettered: number }> {
  const jobs = await query<{
    id: string;
    job_type: string;
    payload: { notificationId?: string };
    attempts: number;
    max_attempts: number;
  }>(
    `SELECT id, job_type, payload, attempts, max_attempts
     FROM outbox_jobs
     WHERE status IN ('pending', 'failed') AND next_run_at <= NOW()
     ORDER BY created_at ASC
     LIMIT $1`,
    [limit]
  );

  let sent = 0;
  let deadLettered = 0;

  for (const job of jobs.rows) {
    const nextAttempt = job.attempts + 1;
    try {
      if (job.job_type === 'SEND_NOTIFICATION') {
        if (simulatedNotificationOutage) {
          throw new Error('NOTIFICATION_PROVIDER_503: Upstream SMS/Email gateway unavailable');
        }
        if (job.payload?.notificationId) {
          await query(
            `UPDATE notifications SET status = 'sent', attempts = $2, sent_at = NOW(), last_error = NULL WHERE id = $1`,
            [job.payload.notificationId, nextAttempt]
          );
        }
      }
      await query(
        `UPDATE outbox_jobs SET status = 'completed', attempts = $2, last_error = NULL, updated_at = NOW() WHERE id = $1`,
        [job.id, nextAttempt]
      );
      metrics.jobsCompleted += 1;
      sent += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'JOB_FAILED';
      const isDead = nextAttempt >= job.max_attempts;
      const newStatus = isDead ? 'dead_letter' : 'failed';
      const backoffSec = Math.pow(2, nextAttempt) * 15;

      await query(
        `UPDATE outbox_jobs
         SET status = $2, attempts = $3, last_error = $4,
             next_run_at = NOW() + ($5 * INTERVAL '1 second'), updated_at = NOW()
         WHERE id = $1`,
        [job.id, newStatus, nextAttempt, msg, backoffSec]
      );
      if (job.payload?.notificationId) {
        await query(
          `UPDATE notifications SET status = $2, attempts = $3, last_error = $4 WHERE id = $1`,
          [job.payload.notificationId, isDead ? 'dead_letter' : 'failed', nextAttempt, msg]
        );
      }
      if (isDead) {
        metrics.jobsDeadLettered += 1;
        deadLettered += 1;
      }
    }
  }

  return { processed: jobs.rows.length, sent, deadLettered };
}

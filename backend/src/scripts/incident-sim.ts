import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { closeDb, ensureDbReady } from '../db/pool.js';
import { IDS } from '../db/seed.js';

process.env.NODE_ENV = 'test';

async function runIncidentSimulations() {
  await ensureDbReady();
  const app = createApp();

  const adminLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'admin@routesphere.local', password: 'DemoPass123!' });
  const token = adminLogin.body.data.accessToken as string;

  // Scenario 1: Incorrect GPS position (null-island & impossible jump)
  const nullIsland = await request(app)
    .post('/api/v1/tracking/events')
    .set('Authorization', `Bearer ${token}`)
    .send({
      shipmentId: IDS.ship1,
      eventId: 'inc-null-island',
      lat: 0,
      lng: 0,
      recordedAt: new Date(Date.now() + 900_000).toISOString(),
    });
  assert.equal(nullIsland.status, 422);

  // Scenario 2: Delayed tracking & ETA recalculation
  const delayedEta = await request(app)
    .get(`/api/v1/tracking/shipments/${IDS.ship5}/eta`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(delayedEta.status, 200);
  assert.equal(delayedEta.body.data.is_delayed, true);

  // Scenario 3: Route calculation timeout -> deterministic fallback
  const fallbackRoute = await request(app)
    .post('/api/v1/dispatch/routes/optimize')
    .set('Authorization', `Bearer ${token}`)
    .send({
      originWarehouseId: IDS.whChicago,
      vehicleId: IDS.vehSemi3,
      shipmentIds: [IDS.ship1, IDS.ship2],
      simulateTimeout: true,
    });
  assert.equal(fallbackRoute.status, 200);
  assert.equal(fallbackRoute.body.data.source, 'fallback_after_timeout');

  // Scenario 4 & 5: Notification outage -> queue backlog -> controlled recovery & replay
  await request(app)
    .post('/api/v1/analytics/integrations/simulate')
    .set('Authorization', `Bearer ${token}`)
    .send({ notificationOutage: true });

  await request(app)
    .post('/api/v1/shipments')
    .set('Authorization', `Bearer ${token}`)
    .send({
      customerId: IDS.customer1User,
      originWarehouseId: IDS.whChicago,
      destinationAddress: '900 Elm St, Evanston, IL',
      weightKg: 35,
      volumeM3: 0.4,
      promisedAt: new Date(Date.now() + 7200_000).toISOString(),
    });

  const jobs = await request(app).get('/api/v1/analytics/jobs').set('Authorization', `Bearer ${token}`);
  const failedJob = (jobs.body.data as Array<{ id: string; status: string }>).find((j) => j.status === 'failed');
  assert.ok(failedJob);

  await request(app)
    .post('/api/v1/analytics/integrations/simulate')
    .set('Authorization', `Bearer ${token}`)
    .send({ notificationOutage: false });

  const recovered = await request(app)
    .post(`/api/v1/analytics/jobs/${failedJob.id}/retry`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(recovered.status, 200);
  assert.equal(recovered.body.data.processed.sent, 1);

  console.log(
    JSON.stringify({
      ok: true,
      incidentsVerified: [
        '1_incorrect_gps_rejected_422',
        '2_delayed_tracking_flagged',
        '3_route_timeout_fallback',
        '4_queue_backlog_replayed',
        '5_notification_outage_recovered',
      ],
    })
  );
  await closeDb();
}

runIncidentSimulations().catch((err) => {
  console.error(err);
  process.exit(1);
});

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../app.js';
import { buildPgPoolConfig, closeDb, ensureDbReady } from '../db/pool.js';
import { IDS } from '../db/seed.js';
import { signWebhookPayload } from '../utils/crypto.js';

process.env.NODE_ENV = 'test';

const app = createApp();

async function loginAs(email: string) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: 'DemoPass123!' });
  assert.equal(res.status, 200);
  return res.body.data as {
    accessToken: string;
    refreshToken: string;
    user: { id: string; role: string; driverId?: string | null };
  };
}

describe('RouteSphere API — Core, Security, Concurrency, and Tracking Invariants', () => {
  before(async () => {
    await ensureDbReady();
  });

  after(async () => {
    await closeDb();
  });

  it('health and readiness endpoints return ok', async () => {
    const h = await request(app).get('/api/v1/health');
    assert.equal(h.status, 200);
    assert.equal(h.body.status, 'ok');

    const r = await request(app).get('/api/v1/ready');
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'ready');
  });

  it('auth refresh rotates token and revokes reused old tokens', async () => {
    const session = await loginAs('dispatcher@routesphere.local');
    const r1 = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: session.refreshToken });
    assert.equal(r1.status, 200);
    assert.ok(r1.body.data.refreshToken !== session.refreshToken);

    // Reusing the already-rotated token must trigger reuse detection and fail 401
    const reuse = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: session.refreshToken });
    assert.equal(reuse.status, 401);
  });

  it('enforces customer location privacy and driver assignment isolation', async () => {
    const cust = await loginAs('customer@routesphere.local');
    const drv = await loginAs('driver@routesphere.local');

    // Customer cannot view GPS history endpoint
    const histDenied = await request(app)
      .get(`/api/v1/tracking/shipments/${IDS.ship1}/history`)
      .set('Authorization', `Bearer ${cust.accessToken}`);
    assert.equal(histDenied.status, 403);

    // Customer public tracking lookup hides raw coordinates
    const pubTrack = await request(app).get('/api/v1/shipments/track/RS-1001');
    assert.equal(pubTrack.status, 200);
    assert.equal(pubTrack.body.data.tracking_code, 'RS-1001');
    assert.equal('gps_history' in pubTrack.body.data, false);

    // Customer cannot inspect customer2's shipment
    const otherCustShip = await request(app)
      .get(`/api/v1/shipments/${IDS.ship3}`)
      .set('Authorization', `Bearer ${cust.accessToken}`);
    assert.equal(otherCustShip.status, 403);

    // Driver 1 cannot view Driver 2's assigned shipment RS-1003
    const drvDenied = await request(app)
      .get(`/api/v1/shipments/${IDS.ship3}`)
      .set('Authorization', `Bearer ${drv.accessToken}`);
    assert.equal(drvDenied.status, 403);

    // Strict role scoping: customer cannot list drivers, vehicles, jobs, or fleet-wide metrics
    const custDrivers = await request(app)
      .get('/api/v1/fleet/drivers')
      .set('Authorization', `Bearer ${cust.accessToken}`);
    assert.equal(custDrivers.status, 403);

    const custVehicles = await request(app)
      .get('/api/v1/fleet/vehicles')
      .set('Authorization', `Bearer ${cust.accessToken}`);
    assert.equal(custVehicles.status, 403);

    const custAnalytics = await request(app)
      .get('/api/v1/analytics/fleet')
      .set('Authorization', `Bearer ${cust.accessToken}`);
    assert.equal(custAnalytics.status, 200);
    assert.equal('totalVehicles' in custAnalytics.body.data, false);

    // Dispatcher cannot promote user roles or list admin users without ?role=customer
    const disp = await loginAs('dispatcher@routesphere.local');
    const dispUsers = await request(app)
      .get('/api/v1/auth/users')
      .set('Authorization', `Bearer ${disp.accessToken}`);
    assert.equal(dispUsers.status, 403);

    const dispPromote = await request(app)
      .patch(`/api/v1/auth/users/${IDS.customer1User}/role`)
      .set('Authorization', `Bearer ${disp.accessToken}`)
      .send({ role: 'fleet_admin' });
    assert.equal(dispPromote.status, 403);

    const dispMaint = await request(app)
      .post('/api/v1/fleet/maintenance')
      .set('Authorization', `Bearer ${disp.accessToken}`)
      .send({
        vehicleId: IDS.vehVan2,
        maintenanceType: 'routine',
        description: 'Unauthorized dispatcher service',
        costCents: 10000,
        scheduledFor: new Date().toISOString(),
      });
    assert.equal(dispMaint.status, 403);
  });

  it('prevents concurrent double-assignment of the same shipment and blocks vehicles in maintenance', async () => {
    const disp = await loginAs('dispatcher@routesphere.local');

    // Attempt to assign maintenance vehicle must fail 422
    const maintFail = await request(app)
      .post('/api/v1/dispatch/assignments')
      .set('Authorization', `Bearer ${disp.accessToken}`)
      .send({ shipmentId: IDS.ship2, driverId: IDS.driver2, vehicleId: IDS.vehMaint4 });
    assert.equal(maintFail.status, 422);

    // Two simultaneous assignment requests for pending shipment RS-1002 -> exactly one wins, one gets 409
    const [a1, a2] = await Promise.all([
      request(app)
        .post('/api/v1/dispatch/assignments')
        .set('Authorization', `Bearer ${disp.accessToken}`)
        .send({ shipmentId: IDS.ship2, driverId: IDS.driver2, vehicleId: IDS.vehVan2 }),
      request(app)
        .post('/api/v1/dispatch/assignments')
        .set('Authorization', `Bearer ${disp.accessToken}`)
        .send({ shipmentId: IDS.ship2, driverId: IDS.driver1, vehicleId: IDS.vehSemi3 }),
    ]);

    const statuses = [a1.status, a2.status].sort();
    assert.deepEqual(statuses, [201, 409]);
  });

  it('rejects route capacity overflow and invalid status transitions cleanly', async () => {
    const disp = await loginAs('dispatcher@routesphere.local');

    // Total weight of ship4 + ship5 + ship1 > van2 (1200 kg) -> 422
    const overCap = await request(app)
      .post('/api/v1/dispatch/routes/optimize')
      .set('Authorization', `Bearer ${disp.accessToken}`)
      .send({
        originWarehouseId: IDS.whChicago,
        vehicleId: IDS.vehVan2,
        shipmentIds: [IDS.ship1, IDS.ship2, IDS.ship4, IDS.ship5],
      });
    assert.equal(overCap.status, 422);

    // Invalid transition from delivered -> in_transit rejected 422
    const badState = await request(app)
      .post(`/api/v1/shipments/${IDS.ship6}/status`)
      .set('Authorization', `Bearer ${disp.accessToken}`)
      .send({ status: 'in_transit' });
    assert.equal(badState.status, 422);
  });

  it('handles duplicate, out-of-order, and impossible GPS events while preserving trustworthy latest position', async () => {
    const drv = await loginAs('driver@routesphere.local');
    const disp = await loginAs('dispatcher@routesphere.local');

    const tNow = new Date();
    const tLater = new Date(tNow.getTime() + 120_000).toISOString();
    const tOlder = new Date(tNow.getTime() + 30_000).toISOString();

    // 1. Newer event arrives first
    const ev1 = await request(app)
      .post('/api/v1/tracking/events')
      .set('Authorization', `Bearer ${drv.accessToken}`)
      .send({
        shipmentId: IDS.ship1,
        eventId: 'test-ev-latest',
        lat: 42.01,
        lng: -87.675,
        speedKmh: 50,
        recordedAt: tLater,
      });
    assert.equal(ev1.status, 201);
    assert.equal(ev1.body.data.outOfOrderIgnoredForLatest, false);

    // 2. Older event arrives late (out-of-order): preserved in history, but latest_position stays at tLater!
    const evLate = await request(app)
      .post('/api/v1/tracking/events')
      .set('Authorization', `Bearer ${drv.accessToken}`)
      .send({
        shipmentId: IDS.ship1,
        eventId: 'test-ev-late',
        lat: 41.98,
        lng: -87.67,
        speedKmh: 45,
        recordedAt: tOlder,
      });
    assert.equal(evLate.status, 201);
    assert.equal(evLate.body.data.outOfOrderIgnoredForLatest, true);
    assert.equal(Number(evLate.body.data.latestPosition.lat), 42.01);

    // 3. Duplicate event idempotently deduplicated
    const evDup = await request(app)
      .post('/api/v1/tracking/events')
      .set('Authorization', `Bearer ${drv.accessToken}`)
      .send({
        shipmentId: IDS.ship1,
        eventId: 'test-ev-latest',
        lat: 42.01,
        lng: -87.675,
        speedKmh: 50,
        recordedAt: tLater,
      });
    assert.equal(evDup.status, 200);
    assert.equal(evDup.body.data.deduplicated, true);

    // 4. Impossible coordinates rejected cleanly without stack trace
    const badCoord = await request(app)
      .post('/api/v1/tracking/events')
      .set('Authorization', `Bearer ${drv.accessToken}`)
      .send({
        shipmentId: IDS.ship1,
        eventId: 'test-ev-bad',
        lat: 99.5,
        lng: -87.6,
        recordedAt: new Date(tNow.getTime() + 180_000).toISOString(),
      });
    assert.equal(badCoord.status, 400);
    assert.equal('stack' in badCoord.body, false);

    // 5. History preserves both valid events chronologically
    const hist = await request(app)
      .get(`/api/v1/tracking/shipments/${IDS.ship1}/history`)
      .set('Authorization', `Bearer ${disp.accessToken}`);
    assert.equal(hist.status, 200);
    assert.ok(hist.body.data.history.some((e: { event_id: string }) => e.event_id === 'test-ev-late'));
    assert.ok(hist.body.data.history.some((e: { event_id: string }) => e.event_id === 'test-ev-latest'));
  });

  it('verifies HMAC webhooks and handles notification outages with dead-letter retry recovery', async () => {
    const admin = await loginAs('admin@routesphere.local');

    // Invalid webhook signature rejected 401
    const badHook = await request(app)
      .post('/api/v1/webhooks/gps-provider')
      .set('x-routesphere-timestamp', String(Math.floor(Date.now() / 1000)))
      .set('x-routesphere-signature', 'deadbeef')
      .send({ shipmentId: IDS.ship1, eventId: 'hook-1', lat: 42.02, lng: -87.68, recordedAt: new Date().toISOString() });
    assert.equal(badHook.status, 401);

    // Valid HMAC webhook accepted
    const payloadObj = {
      shipmentId: IDS.ship1,
      eventId: 'hook-valid-1',
      lat: 42.02,
      lng: -87.68,
      speedKmh: 48,
      recordedAt: new Date(Date.now() + 300_000).toISOString(),
    };
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = signWebhookPayload(JSON.stringify(payloadObj), ts);
    const okHook = await request(app)
      .post('/api/v1/webhooks/gps-provider')
      .set('x-routesphere-timestamp', ts)
      .set('x-routesphere-signature', sig)
      .send(payloadObj);
    assert.equal(okHook.status, 202);

    // Simulate notification outage -> job moves to failed -> recover -> retry completes
    await request(app)
      .post('/api/v1/analytics/integrations/simulate')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ notificationOutage: true });

    const created = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        customerId: IDS.customer1User,
        originWarehouseId: IDS.whChicago,
        destinationAddress: '500 Davis St, Evanston, IL',
        weightKg: 45,
        volumeM3: 0.6,
        promisedAt: new Date(Date.now() + 8 * 3600_000).toISOString(),
      });
    assert.equal(created.status, 201);

    const jobsBefore = await request(app)
      .get('/api/v1/analytics/jobs')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    const failedJob = (jobsBefore.body.data as Array<{ id: string; status: string }>).find((j) => j.status === 'failed');
    assert.ok(failedJob);

    await request(app)
      .post('/api/v1/analytics/integrations/simulate')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ notificationOutage: false });

    const retried = await request(app)
      .post(`/api/v1/analytics/jobs/${failedJob.id}/retry`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    assert.equal(retried.status, 200);
    assert.equal(retried.body.data.processed.sent, 1);
  });

  it('persists route vehicle/driver selection and supports optimistic reassignment', async () => {
    const disp = await loginAs('dispatcher@routesphere.local');

    // Dispatch RS-1003 (already assigned to driver2/vehVan2) onto driver1/vehSemi3
    const routeRes = await request(app)
      .post('/api/v1/dispatch/routes')
      .set('Authorization', `Bearer ${disp.accessToken}`)
      .send({
        name: 'Semi Reassignment Run',
        originWarehouseId: IDS.whChicago,
        vehicleId: IDS.vehSemi3,
        driverId: IDS.driver1,
        shipmentIds: [IDS.ship3],
      });
    assert.equal(routeRes.status, 201);

    // Inspect RS-1003: must now reflect driver1 & vehSemi3, and vehVan2 must be freed back to available
    const shipAfterRoute = await request(app)
      .get(`/api/v1/shipments/${IDS.ship3}`)
      .set('Authorization', `Bearer ${disp.accessToken}`);
    assert.equal(shipAfterRoute.status, 200);
    assert.equal(shipAfterRoute.body.data.shipment.vehicle_id, IDS.vehSemi3);
    assert.equal(shipAfterRoute.body.data.shipment.driver_id, IDS.driver1);

    const vehList = await request(app)
      .get('/api/v1/fleet/vehicles')
      .set('Authorization', `Bearer ${disp.accessToken}`);
    const semi = (vehList.body.data as Array<{ id: string; status: string }>).find((v) => v.id === IDS.vehSemi3);
    assert.equal(semi?.status, 'on_route');

    // Explicit PATCH reassignment back to driver2/vehVan2 must update assignment and reject stale expectedVersion
    const stalePatch = await request(app)
      .patch(`/api/v1/dispatch/assignments/${IDS.ship3}`)
      .set('Authorization', `Bearer ${disp.accessToken}`)
      .send({ driverId: IDS.driver2, vehicleId: IDS.vehVan2, expectedVersion: 999 });
    assert.equal(stalePatch.status, 409);

    const okPatch = await request(app)
      .patch(`/api/v1/dispatch/assignments/${IDS.ship3}`)
      .set('Authorization', `Bearer ${disp.accessToken}`)
      .send({
        driverId: IDS.driver2,
        vehicleId: IDS.vehVan2,
        expectedVersion: shipAfterRoute.body.data.shipment.version,
      });
    assert.equal(okPatch.status, 200);

    const shipAfterPatch = await request(app)
      .get(`/api/v1/shipments/${IDS.ship3}`)
      .set('Authorization', `Bearer ${disp.accessToken}`);
    assert.equal(shipAfterPatch.body.data.shipment.vehicle_id, IDS.vehVan2);
    assert.equal(shipAfterPatch.body.data.shipment.driver_id, IDS.driver2);
  });

  it('parses PostgreSQL connection URLs cleanly even with unencoded special characters in password', () => {
    const cfg = buildPgPoolConfig(
      'postgresql://postgres.kwczhcllphazngerhdmc:My#Pass@2026%!?@aws-0-ap-south-1.pooler.supabase.com:6543/postgres',
      5
    );
    assert.equal(cfg.host, 'aws-0-ap-south-1.pooler.supabase.com');
    assert.equal(cfg.port, 6543);
    assert.equal(cfg.user, 'postgres.kwczhcllphazngerhdmc');
    assert.equal(cfg.password, 'My#Pass@2026%!?');
    assert.equal(cfg.database, 'postgres');
  });
});

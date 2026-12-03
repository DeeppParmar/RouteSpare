import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { closeDb, ensureDbReady, query } from '../db/pool.js';
import { IDS } from '../db/seed.js';

process.env.NODE_ENV = 'test';

async function runCapstone() {
  await ensureDbReady();
  const app = createApp();

  const drvLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'driver@routesphere.local', password: 'DemoPass123!' });
  assert.equal(drvLogin.status, 200);
  const drvToken = drvLogin.body.data.accessToken as string;

  const dispLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'dispatcher@routesphere.local', password: 'DemoPass123!' });
  assert.equal(dispLogin.status, 200);
  const dispToken = dispLogin.body.data.accessToken as string;

  const t0 = Date.now() + 600_000;
  const tNewer = new Date(t0 + 180_000).toISOString();
  const tLateOlder = new Date(t0 + 60_000).toISOString();

  // 1. Newer GPS ping arrives first
  const r1 = await request(app)
    .post('/api/v1/tracking/events')
    .set('Authorization', `Bearer ${drvToken}`)
    .send({
      shipmentId: IDS.ship1,
      eventId: 'cap-ev-2',
      lat: 42.035,
      lng: -87.681,
      speedKmh: 54,
      recordedAt: tNewer,
    });
  assert.equal(r1.status, 201);

  // 2. Duplicate retry of cap-ev-2
  const rDup = await request(app)
    .post('/api/v1/tracking/events')
    .set('Authorization', `Bearer ${drvToken}`)
    .send({
      shipmentId: IDS.ship1,
      eventId: 'cap-ev-2',
      lat: 42.035,
      lng: -87.681,
      speedKmh: 54,
      recordedAt: tNewer,
    });
  assert.equal(rDup.status, 200);
  assert.equal(rDup.body.data.deduplicated, true);

  // 3. Late out-of-order ping arrives with older timestamp
  const rLate = await request(app)
    .post('/api/v1/tracking/events')
    .set('Authorization', `Bearer ${drvToken}`)
    .send({
      shipmentId: IDS.ship1,
      eventId: 'cap-ev-1',
      lat: 41.995,
      lng: -87.672,
      speedKmh: 48,
      recordedAt: tLateOlder,
    });
  assert.equal(rLate.status, 201);
  assert.equal(rLate.body.data.outOfOrderIgnoredForLatest, true);
  assert.equal(Number(rLate.body.data.latestPosition.lat), 42.035);

  // 4. Verify history preserves both events chronologically
  const hist = await request(app)
    .get(`/api/v1/tracking/shipments/${IDS.ship1}/history`)
    .set('Authorization', `Bearer ${dispToken}`);
  assert.equal(hist.status, 200);
  const ids = (hist.body.data.history as Array<{ event_id: string }>).map((e) => e.event_id);
  const idx1 = ids.indexOf('cap-ev-1');
  const idx2 = ids.indexOf('cap-ev-2');
  assert.ok(idx1 !== -1 && idx2 !== -1 && idx1 < idx2, 'Chronological history preserved');

  // 5. Verify latest_positions table remains at tNewer
  const lp = await query<{ lat: number }>(`SELECT lat FROM latest_positions WHERE shipment_id = $1`, [IDS.ship1]);
  assert.equal(Number(lp.rows[0].lat), 42.035);

  console.log(
    JSON.stringify({
      ok: true,
      capstone: 'out-of-order-and-duplicate-gps',
      latestLat: 42.035,
      historyOrder: [ids[idx1], ids[idx2]],
      deduplicated: true,
    })
  );
  await closeDb();
}

runCapstone().catch((err) => {
  console.error(err);
  process.exit(1);
});

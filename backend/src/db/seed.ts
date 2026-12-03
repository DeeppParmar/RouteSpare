import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../utils/crypto.js';
import { rawExec, rawQuery, closeDb } from './pool.js';
import { runMigrations } from './migrate.js';

export const IDS = {
  dispatcher: '11111111-1111-4111-8111-111111111101',
  driver1User: '11111111-1111-4111-8111-111111111102',
  driver2User: '11111111-1111-4111-8111-111111111103',
  warehouseUser: '11111111-1111-4111-8111-111111111104',
  customer1User: '11111111-1111-4111-8111-111111111105',
  customer2User: '11111111-1111-4111-8111-111111111106',
  adminUser: '11111111-1111-4111-8111-111111111107',

  whChicago: '22222222-2222-4222-8222-222222222201',
  whMilwaukee: '22222222-2222-4222-8222-222222222202',
  whIndy: '22222222-2222-4222-8222-222222222203',

  vehTruck1: '33333333-3333-4333-8333-333333333301',
  vehVan2: '33333333-3333-4333-8333-333333333302',
  vehSemi3: '33333333-3333-4333-8333-333333333303',
  vehMaint4: '33333333-3333-4333-8333-333333333304',

  driver1: '44444444-4444-4444-8444-444444444401',
  driver2: '44444444-4444-4444-8444-444444444402',

  ship1: '55555555-5555-4555-8555-555555555501',
  ship2: '55555555-5555-4555-8555-555555555502',
  ship3: '55555555-5555-4555-8555-555555555503',
  ship4: '55555555-5555-4555-8555-555555555504',
  ship5: '55555555-5555-4555-8555-555555555505',
  ship6: '55555555-5555-4555-8555-555555555506',

  route1: '66666666-6666-4666-8666-666666666601',
};

export async function seedIfEmpty(): Promise<boolean> {
  const existing = await rawQuery<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
  if (Number(existing.rows[0]?.count ?? 0) > 0) {
    return false;
  }

  const demoPassHash = hashPassword('DemoPass123!');
  await rawExec('BEGIN');
  try {

  await rawQuery(
    `INSERT INTO users (id, email, password_hash, full_name, role) VALUES
      ($1, 'dispatcher@routesphere.local', $8, 'Maya Chen', 'dispatcher'),
      ($2, 'driver@routesphere.local', $8, 'Marcus Vance', 'driver'),
      ($3, 'driver2@routesphere.local', $8, 'Elena Ortiz', 'driver'),
      ($4, 'warehouse@routesphere.local', $8, 'Devon Brooks', 'warehouse_operator'),
      ($5, 'customer@routesphere.local', $8, 'Priya Nair', 'customer'),
      ($6, 'customer2@routesphere.local', $8, 'Jordan Patel', 'customer'),
      ($7, 'admin@routesphere.local', $8, 'Alex Rivera', 'fleet_admin')`,
    [
      IDS.dispatcher,
      IDS.driver1User,
      IDS.driver2User,
      IDS.warehouseUser,
      IDS.customer1User,
      IDS.customer2User,
      IDS.adminUser,
      demoPassHash,
    ]
  );

  await rawQuery(
    `INSERT INTO warehouses (id, code, name, city, address, lat, lng, dock_count) VALUES
      ($1, 'ORD-01', 'Chicago Central Hub', 'Chicago, IL', '1450 W Fulton St, Chicago, IL', 41.8868, -87.6634, 12),
      ($2, 'MKE-01', 'Milwaukee North Cross-Dock', 'Milwaukee, WI', '420 E Greenfield Ave, Milwaukee, WI', 43.0185, -87.9052, 8),
      ($3, 'IND-01', 'Indianapolis South Depot', 'Indianapolis, IN', '2210 S West St, Indianapolis, IN', 39.7365, -86.1704, 10)`,
    [IDS.whChicago, IDS.whMilwaukee, IDS.whIndy]
  );

  await rawQuery(
    `INSERT INTO vehicles (id, plate_number, label, vehicle_type, capacity_kg, capacity_m3, status, current_warehouse_id, odometer_km) VALUES
      ($1, 'IL-4821-RS', 'Box Truck 01', 'box_truck', 2400, 18, 'on_route', $5, 48210),
      ($2, 'IL-7190-RS', 'Sprinter Van 02', 'van', 1200, 10, 'available', $5, 22450),
      ($3, 'WI-3309-RS', 'Regional Semi 03', 'semi', 12000, 60, 'available', $6, 91200),
      ($4, 'IN-5512-RS', 'Cargo Van 04', 'van', 1100, 9, 'in_maintenance', $7, 67300)`,
    [IDS.vehTruck1, IDS.vehVan2, IDS.vehSemi3, IDS.vehMaint4, IDS.whChicago, IDS.whMilwaukee, IDS.whIndy]
  );

  await rawQuery(
    `INSERT INTO drivers (id, user_id, license_number, phone, home_warehouse_id, assigned_vehicle_id, status) VALUES
      ($1, $3, 'CDL-IL-904821', '+1-312-555-0141', $5, $6, 'on_duty'),
      ($2, $4, 'CDL-IL-772190', '+1-312-555-0188', $5, $7, 'available')`,
    [IDS.driver1, IDS.driver2, IDS.driver1User, IDS.driver2User, IDS.whChicago, IDS.vehTruck1, IDS.vehVan2]
  );

  const now = Date.now();
  const h = (offsetHours: number) => new Date(now + offsetHours * 3600_000).toISOString();

  await rawQuery(
    `INSERT INTO shipments (id, tracking_code, customer_id, origin_warehouse_id, destination_address, destination_city, destination_lat, destination_lng, weight_kg, volume_m3, status, promised_at, eta_at, is_delayed, carrier_label_code, created_by) VALUES
      ($1, 'RS-1001', $7, $9, '1600 Maple Ave, Evanston, IL', 'Evanston, IL', 42.0468, -87.6852, 240, 2.1, 'in_transit', $12, $13, FALSE, 'LBL-RS1001-ORD', $11),
      ($2, 'RS-1002', $7, $9, '120 W Jefferson Ave, Naperville, IL', 'Naperville, IL', 41.7721, -88.1489, 320, 2.8, 'pending_dispatch', $14, $14, FALSE, 'LBL-RS1002-ORD', $11),
      ($3, 'RS-1003', $8, $9, '742 Evergreen St, Oak Park, IL', 'Oak Park, IL', 41.8850, -87.7845, 180, 1.5, 'assigned', $15, $15, FALSE, 'LBL-RS1003-ORD', $11),
      ($4, 'RS-1004', $7, $10, '812 E Wisconsin Ave, Milwaukee, WI', 'Milwaukee, WI', 43.0389, -87.9065, 410, 3.4, 'at_warehouse', $16, $16, FALSE, 'LBL-RS1004-MKE', $11),
      ($5, 'RS-1005', $8, $9, '210 E Washington St, Madison, WI', 'Madison, WI', 43.0731, -89.4012, 540, 4.2, 'delayed', $17, $18, TRUE, 'LBL-RS1005-ORD', $11),
      ($6, 'RS-1006', $7, $9, '350 N Orleans St, Chicago, IL', 'Chicago, IL', 41.8886, -87.6373, 95, 0.9, 'delivered', $19, $20, FALSE, 'LBL-RS1006-ORD', $11)`,
    [
      IDS.ship1,
      IDS.ship2,
      IDS.ship3,
      IDS.ship4,
      IDS.ship5,
      IDS.ship6,
      IDS.customer1User,
      IDS.customer2User,
      IDS.whChicago,
      IDS.whMilwaukee,
      IDS.dispatcher,
      h(4),
      h(2),
      h(6),
      h(5),
      h(7),
      h(-1),
      h(2.5),
      h(-6),
      h(-7),
    ]
  );

  await rawQuery(
    `INSERT INTO route_plans (id, name, vehicle_id, driver_id, origin_warehouse_id, status, total_distance_km, estimated_duration_min, capacity_used_kg, created_by)
     VALUES ($1, 'North Shore Morning Run', $2, $3, $4, 'active', 31.4, 48, 240, $5)`,
    [IDS.route1, IDS.vehTruck1, IDS.driver1, IDS.whChicago, IDS.dispatcher]
  );

  await rawQuery(
    `INSERT INTO route_stops (route_plan_id, shipment_id, sequence_order, stop_type, address, lat, lng, window_start, window_end, service_min, eta_at, status)
     VALUES ($1, $2, 1, 'delivery', '1600 Maple Ave, Evanston, IL', 42.0468, -87.6852, $3, $4, 12, $5, 'pending')`,
    [IDS.route1, IDS.ship1, h(0.5), h(4), h(2)]
  );

  await rawQuery(
    `INSERT INTO assignments (shipment_id, driver_id, vehicle_id, route_plan_id, assigned_by, status) VALUES
      ($1, $4, $6, $8, $9, 'active'),
      ($2, $5, $7, NULL, $9, 'active'),
      ($3, $4, $6, NULL, $9, 'active')`,
    [IDS.ship1, IDS.ship3, IDS.ship5, IDS.driver1, IDS.driver2, IDS.vehTruck1, IDS.vehVan2, IDS.route1, IDS.dispatcher]
  );

  await rawQuery(
    `INSERT INTO gps_events (shipment_id, vehicle_id, driver_id, event_id, lat, lng, speed_kmh, heading_deg, recorded_at, ingested_at, source) VALUES
      ($1, $3, $5, 'seed-ev-1', 41.9150, -87.6510, 44, 12, $7, $7, 'driver_app'),
      ($1, $3, $5, 'seed-ev-2', 41.9685, -87.6690, 52, 8, $8, $8, 'driver_app'),
      ($2, $4, $6, 'seed-ev-3', 42.4200, -88.4100, 61, 315, $8, $8, 'telematics_gateway')`,
    [IDS.ship1, IDS.ship5, IDS.vehTruck1, IDS.vehTruck1, IDS.driver1, IDS.driver1, h(-0.8), h(-0.2)]
  );

  await rawQuery(
    `INSERT INTO latest_positions (shipment_id, vehicle_id, driver_id, lat, lng, speed_kmh, recorded_at) VALUES
      ($1, $3, $4, 41.9685, -87.6690, 52, $5),
      ($2, $3, $4, 42.4200, -88.4100, 61, $5)`,
    [IDS.ship1, IDS.ship5, IDS.vehTruck1, IDS.driver1, h(-0.2)]
  );

  await rawQuery(
    `INSERT INTO status_transitions (shipment_id, from_status, to_status, changed_by, actor_role, reason) VALUES
      ($1, NULL, 'pending_dispatch', $4, 'dispatcher', 'Order created'),
      ($1, 'pending_dispatch', 'assigned', $4, 'dispatcher', 'Assigned to Box Truck 01'),
      ($1, 'assigned', 'in_transit', $5, 'driver', 'Departed Chicago Central Hub'),
      ($2, NULL, 'pending_dispatch', $4, 'dispatcher', 'Order created'),
      ($3, NULL, 'delivered', $5, 'driver', 'Delivered to front desk')`,
    [IDS.ship1, IDS.ship2, IDS.ship6, IDS.dispatcher, IDS.driver1User]
  );

  await rawQuery(
    `INSERT INTO delivery_proofs (shipment_id, driver_id, recipient_name, signature_data, photo_ref, notes, delivered_lat, delivered_lng)
     VALUES ($1, $2, 'S. Lindqvist (Receiving)', 'SIG-SLINDQVIST-RS1006', 'pod/RS-1006-dock-a.jpg', 'Left with reception desk with intact seal', 41.8886, -87.6373)`,
    [IDS.ship6, IDS.driver1]
  );

  await rawQuery(
    `INSERT INTO maintenance_records (vehicle_id, reported_by, maintenance_type, description, status, cost_cents, scheduled_for)
     VALUES ($1, $2, 'tire_brake', 'Rear brake pad replacement & 65k inspection', 'in_progress', 64500, $3)`,
    [IDS.vehMaint4, IDS.adminUser, h(-12)]
  );

  await rawQuery(
    `INSERT INTO notifications (shipment_id, recipient_user_id, channel, event_type, message, status, attempts, idempotency_key, sent_at)
     VALUES ($1, $2, 'email', 'SHIPMENT_DELAYED', 'Shipment RS-1005 to Madison, WI is running 2.5h behind promised window.', 'sent', 1, 'seed-notif-rs1005', NOW())`,
    [IDS.ship5, IDS.customer2User]
  );

  await rawExec('COMMIT');
  return true;
  } catch (err) {
    await rawExec('ROLLBACK');
    throw err;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runMigrations()
    .then(() => seedIfEmpty())
    .then((seeded) => {
      console.log(JSON.stringify({ ok: true, seeded }));
      return closeDb();
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

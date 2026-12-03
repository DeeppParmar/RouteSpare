from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_and_ready():
    assert client.get("/health").status_code == 200
    assert client.get("/ready").status_code == 200


def test_route_optimize_happy_path():
    res = client.post(
        "/routes/optimize",
        json={
            "origin": {"lat": 41.8781, "lng": -87.6298},
            "vehicle_capacity_kg": 1000,
            "vehicle_capacity_m3": 10,
            "average_speed_kmh": 50,
            "departure_time": "2026-12-03T08:00:00Z",
            "stops": [
                {
                    "shipment_id": "S1",
                    "address": "Near North",
                    "lat": 41.89,
                    "lng": -87.63,
                    "weight_kg": 200,
                    "volume_m3": 2.0,
                    "window_start": "2026-12-03T08:00:00Z",
                    "window_end": "2026-12-03T10:00:00Z",
                },
                {
                    "shipment_id": "S2",
                    "address": "Evanston",
                    "lat": 42.04,
                    "lng": -87.68,
                    "weight_kg": 300,
                    "volume_m3": 2.5,
                    "window_start": "2026-12-03T08:30:00Z",
                    "window_end": "2026-12-03T11:30:00Z",
                },
            ],
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["feasible_capacity"] is True
    assert data["feasible_windows"] is True
    assert [s["shipment_id"] for s in data["sequenced_stops"]] == ["S1", "S2"]
    assert data["total_distance_km"] > 0


def test_route_optimize_capacity_overflow_rejected():
    res = client.post(
        "/routes/optimize",
        json={
            "origin": {"lat": 41.8781, "lng": -87.6298},
            "vehicle_capacity_kg": 100,
            "vehicle_capacity_m3": 5,
            "stops": [
                {
                    "shipment_id": "S1",
                    "address": "Heavy Pallet",
                    "lat": 41.89,
                    "lng": -87.63,
                    "weight_kg": 250,
                    "volume_m3": 1.0,
                }
            ],
        },
    )
    assert res.status_code == 422
    assert "CAPACITY_EXCEEDED" in res.json()["detail"]


def test_gps_impossible_coordinates_and_teleportation():
    bad_coord = client.post(
        "/tracking/events",
        json={
            "event": {
                "event_id": "ev-bad-1",
                "shipment_id": "RS-1",
                "vehicle_id": "V1",
                "lat": 95.2,
                "lng": -87.6,
                "recorded_at": "2026-12-03T10:00:00Z",
            }
        },
    )
    assert bad_coord.status_code == 422

    null_island = client.post(
        "/tracking/events",
        json={
            "event": {
                "event_id": "ev-null",
                "shipment_id": "RS-1",
                "vehicle_id": "V1",
                "lat": 0.0,
                "lng": 0.0,
                "recorded_at": "2026-12-03T10:00:00Z",
            }
        },
    )
    assert null_island.status_code == 200
    assert null_island.json()["accepted"] is False

    jump = client.post(
        "/tracking/events",
        json={
            "previous_event": {
                "event_id": "ev-1",
                "shipment_id": "RS-1",
                "vehicle_id": "V1",
                "lat": 41.8781,
                "lng": -87.6298,
                "recorded_at": "2026-12-03T10:00:00Z",
            },
            "event": {
                "event_id": "ev-2",
                "shipment_id": "RS-1",
                "vehicle_id": "V1",
                "lat": 32.7767,
                "lng": -96.7970,
                "recorded_at": "2026-12-03T10:02:00Z",
            },
        },
    )
    assert jump.status_code == 200
    body = jump.json()
    assert body["accepted"] is False
    assert "IMPOSSIBLE_JUMP" in body["anomaly_reason"]


def test_out_of_order_and_duplicate_gps_projection():
    res = client.post(
        "/tracking/project",
        json={
            "shipment_id": "RS-1001",
            "events": [
                {
                    "event_id": "e2",
                    "shipment_id": "RS-1001",
                    "vehicle_id": "V1",
                    "lat": 41.95,
                    "lng": -87.66,
                    "speed_kmh": 48,
                    "recorded_at": "2026-12-03T10:15:00Z",
                    "ingested_at": "2026-12-03T10:15:05Z",
                },
                {
                    "event_id": "e1-late",
                    "shipment_id": "RS-1001",
                    "vehicle_id": "V1",
                    "lat": 41.89,
                    "lng": -87.63,
                    "speed_kmh": 42,
                    "recorded_at": "2026-12-03T10:05:00Z",
                    "ingested_at": "2026-12-03T10:16:00Z",
                },
                {
                    "event_id": "e2",
                    "shipment_id": "RS-1001",
                    "vehicle_id": "V1",
                    "lat": 41.95,
                    "lng": -87.66,
                    "speed_kmh": 48,
                    "recorded_at": "2026-12-03T10:15:00Z",
                    "ingested_at": "2026-12-03T10:16:10Z",
                },
            ],
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["duplicates_removed"] == 1
    assert data["out_of_order_count"] == 1
    assert data["unique_events"] == 2
    assert data["latest_position"]["event_id"] == "e2"
    assert [h["event_id"] for h in data["history"]] == ["e1-late", "e2"]


def test_eta_and_fleet_analytics():
    now = datetime(2026, 12, 3, 10, 0, tzinfo=timezone.utc)
    eta_res = client.post(
        "/tracking/eta",
        json={
            "shipment_id": "RS-1001",
            "current_lat": 41.8781,
            "current_lng": -87.6298,
            "destination_lat": 42.3314,
            "destination_lng": -83.0458,
            "current_speed_kmh": 60,
            "promised_at": (now + timedelta(hours=2)).isoformat(),
            "as_of": now.isoformat(),
        },
    )
    assert eta_res.status_code == 200
    eta = eta_res.json()
    assert eta["is_delayed"] is True
    assert eta["delay_minutes"] > 0

    rep = client.post(
        "/analytics/fleet",
        json={
            "active_vehicles": 3,
            "total_vehicles": 5,
            "vehicles_in_maintenance": 1,
            "shipments": [
                {"shipment_id": "1", "status": "delivered", "is_delayed": False, "distance_km": 42.5, "delivered_on_time": True},
                {"shipment_id": "2", "status": "delayed", "is_delayed": True, "distance_km": 88.0},
            ],
        },
    )
    assert rep.status_code == 200
    assert rep.json()["on_time_rate_pct"] == 100.0
    assert rep.json()["delayed_shipments"] == 1

import time
from datetime import datetime, timedelta, timezone

from app.optimizer import GeoPoint, RouteOptimizeRequest, StopInput, optimize_route


def run_benchmark() -> None:
    origin = GeoPoint(lat=41.8781, lng=-87.6298)
    base_time = datetime(2026, 12, 3, 8, 0, tzinfo=timezone.utc)
    for n in (10, 25, 50):
        stops = [
            StopInput(
                shipment_id=f"BENCH-{i}",
                address=f"{100 + i} Logistics Way",
                lat=41.7 + (i % 10) * 0.03,
                lng=-88.0 + (i // 10) * 0.05,
                weight_kg=50.0,
                volume_m3=0.4,
                service_min=8,
                window_start=base_time,
                window_end=base_time + timedelta(hours=10),
            )
            for i in range(n)
        ]
        req = RouteOptimizeRequest(
            origin=origin,
            stops=stops,
            vehicle_capacity_kg=5000,
            vehicle_capacity_m3=40,
            departure_time=base_time,
        )
        t0 = time.perf_counter()
        res = optimize_route(req)
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
        print(f"stops={n} elapsed_ms={elapsed_ms} distance_km={res.total_distance_km} feasible_windows={res.feasible_windows}")


if __name__ == "__main__":
    run_benchmark()

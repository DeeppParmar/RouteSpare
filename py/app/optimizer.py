from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Any

from pydantic import BaseModel, Field, model_validator

EARTH_RADIUS_KM = 6371.0088
ROAD_WINDING_FACTOR = 1.25  # shortcut: approximates road distance from Haversine; upgrade to OSRM/Mapbox matrix for turn-by-turn roads


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance between two WGS84 coordinates in kilometers."""
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return EARTH_RADIUS_KM * (2 * math.atan2(math.sqrt(a), math.sqrt(1 - a)))


def road_distance_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    return round(haversine_km(lat1, lng1, lat2, lng2) * ROAD_WINDING_FACTOR, 2)


class GeoPoint(BaseModel):
    lat: float = Field(ge=-90.0, le=90.0)
    lng: float = Field(ge=-180.0, le=180.0)


class StopInput(BaseModel):
    shipment_id: str = Field(min_length=1, max_length=100)
    address: str = Field(min_length=1, max_length=300)
    lat: float = Field(ge=-90.0, le=90.0)
    lng: float = Field(ge=-180.0, le=180.0)
    weight_kg: float = Field(gt=0.0, le=50000.0)
    volume_m3: float = Field(gt=0.0, le=200.0)
    service_min: int = Field(default=10, ge=0, le=180)
    window_start: datetime | None = None
    window_end: datetime | None = None

    @model_validator(mode="after")
    def validate_window(self) -> "StopInput":
        if self.window_start and self.window_end and self.window_end < self.window_start:
            raise ValueError(f"Stop {self.shipment_id}: window_end cannot precede window_start")
        return self


class RouteOptimizeRequest(BaseModel):
    origin: GeoPoint
    stops: list[StopInput] = Field(min_length=1, max_length=100)
    vehicle_capacity_kg: float = Field(gt=0.0, le=100000.0)
    vehicle_capacity_m3: float = Field(gt=0.0, le=500.0)
    average_speed_kmh: float = Field(default=52.0, gt=5.0, le=130.0)
    departure_time: datetime | None = None
    return_to_origin: bool = False


class SequencedStop(BaseModel):
    sequence_order: int
    shipment_id: str
    address: str
    lat: float
    lng: float
    leg_distance_km: float
    leg_duration_min: int
    eta_at: datetime
    wait_min: int
    window_missed: bool
    tardiness_min: int


class RouteOptimizeResponse(BaseModel):
    optimization_method: str
    feasible_capacity: bool
    feasible_windows: bool
    total_weight_kg: float
    total_volume_m3: float
    capacity_utilization_pct: float
    total_distance_km: float
    estimated_duration_min: int
    sequenced_stops: list[SequencedStop]
    warnings: list[str]
    limitations: list[str]


def _ensure_utc(dt: datetime | None, fallback: datetime) -> datetime:
    if dt is None:
        return fallback
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _route_cost(origin: GeoPoint, order: list[StopInput], return_to_origin: bool) -> float:
    if not order:
        return 0.0
    total = road_distance_km(origin.lat, origin.lng, order[0].lat, order[0].lng)
    for i in range(len(order) - 1):
        total += road_distance_km(order[i].lat, order[i].lng, order[i + 1].lat, order[i + 1].lng)
    if return_to_origin:
        total += road_distance_km(order[-1].lat, order[-1].lng, origin.lat, origin.lng)
    return total


def optimize_route(req: RouteOptimizeRequest) -> RouteOptimizeResponse:
    """Sequences stops using time-window-aware Nearest Neighbor followed by 2-opt local search."""
    total_weight = round(sum(s.weight_kg for s in req.stops), 2)
    total_volume = round(sum(s.volume_m3 for s in req.stops), 2)

    if total_weight > req.vehicle_capacity_kg:
        raise ValueError(
            f"CAPACITY_EXCEEDED: Total shipment weight {total_weight} kg exceeds vehicle capacity {req.vehicle_capacity_kg} kg"
        )
    if total_volume > req.vehicle_capacity_m3:
        raise ValueError(
            f"CAPACITY_EXCEEDED: Total shipment volume {total_volume} m3 exceeds vehicle capacity {req.vehicle_capacity_m3} m3"
        )

    departure = _ensure_utc(req.departure_time, datetime.now(timezone.utc))
    remaining = list(req.stops)
    ordered: list[StopInput] = []
    cur_lat, cur_lng = req.origin.lat, req.origin.lng

    # Step 1: Nearest Neighbor weighted slightly toward earlier delivery window deadlines
    while remaining:
        best_idx = 0
        best_score = float("inf")
        for idx, stop in enumerate(remaining):
            dist = road_distance_km(cur_lat, cur_lng, stop.lat, stop.lng)
            urgency_penalty = 0.0
            if stop.window_end is not None:
                hours_until_due = max(0.0, (_ensure_utc(stop.window_end, departure) - departure).total_seconds() / 3600.0)
                urgency_penalty = hours_until_due * 1.5
            score = dist + urgency_penalty
            if score < best_score:
                best_score = score
                best_idx = idx
        chosen = remaining.pop(best_idx)
        ordered.append(chosen)
        cur_lat, cur_lng = chosen.lat, chosen.lng

    # Step 2: 2-opt refinement (only accept swaps that reduce distance AND do not introduce new window violations)
    def count_violations(candidate: list[StopInput]) -> int:
        t = departure
        p_lat, p_lng = req.origin.lat, req.origin.lng
        misses = 0
        for st in candidate:
            dist = road_distance_km(p_lat, p_lng, st.lat, st.lng)
            travel_min = round((dist / req.average_speed_kmh) * 60)
            t = t + timedelta(minutes=travel_min)
            if st.window_start:
                ws = _ensure_utc(st.window_start, departure)
                if t < ws:
                    t = ws
            if st.window_end and t > _ensure_utc(st.window_end, departure):
                misses += 1
            t = t + timedelta(minutes=st.service_min)
            p_lat, p_lng = st.lat, st.lng
        return misses

    best_dist = _route_cost(req.origin, ordered, req.return_to_origin)
    best_misses = count_violations(ordered)
    improved = True
    while improved and len(ordered) > 2:
        improved = False
        for i in range(len(ordered) - 1):
            for j in range(i + 1, len(ordered)):
                candidate = ordered[:i] + list(reversed(ordered[i : j + 1])) + ordered[j + 1 :]
                cand_dist = _route_cost(req.origin, candidate, req.return_to_origin)
                cand_misses = count_violations(candidate)
                if (cand_misses < best_misses) or (cand_misses == best_misses and cand_dist + 0.05 < best_dist):
                    ordered = candidate
                    best_dist = cand_dist
                    best_misses = cand_misses
                    improved = True

    # Step 3: Project arrival times and evaluate delivery windows
    sequenced: list[SequencedStop] = []
    warnings: list[str] = []
    cur_time = departure
    prev_lat, prev_lng = req.origin.lat, req.origin.lng
    total_distance = 0.0

    for seq_idx, stop in enumerate(ordered, start=1):
        leg_dist = road_distance_km(prev_lat, prev_lng, stop.lat, stop.lng)
        leg_min = max(1, round((leg_dist / req.average_speed_kmh) * 60))
        arrival = cur_time + timedelta(minutes=leg_min)
        wait_min = 0
        if stop.window_start:
            ws = _ensure_utc(stop.window_start, departure)
            if arrival < ws:
                wait_min = round((ws - arrival).total_seconds() / 60.0)
                arrival = ws
        tardiness_min = 0
        window_missed = False
        if stop.window_end:
            we = _ensure_utc(stop.window_end, departure)
            if arrival > we:
                window_missed = True
                tardiness_min = max(1, round((arrival - we).total_seconds() / 60.0))
                warnings.append(f"Stop {seq_idx} ({stop.shipment_id}) arrives {tardiness_min} min after delivery window.")

        sequenced.append(
            SequencedStop(
                sequence_order=seq_idx,
                shipment_id=stop.shipment_id,
                address=stop.address,
                lat=stop.lat,
                lng=stop.lng,
                leg_distance_km=leg_dist,
                leg_duration_min=leg_min,
                eta_at=arrival,
                wait_min=wait_min,
                window_missed=window_missed,
                tardiness_min=tardiness_min,
            )
        )
        total_distance += leg_dist
        cur_time = arrival + timedelta(minutes=stop.service_min)
        prev_lat, prev_lng = stop.lat, stop.lng

    if req.return_to_origin and ordered:
        return_dist = road_distance_km(prev_lat, prev_lng, req.origin.lat, req.origin.lng)
        total_distance += return_dist
        cur_time = cur_time + timedelta(minutes=max(1, round((return_dist / req.average_speed_kmh) * 60)))

    total_duration_min = max(1, round((cur_time - departure).total_seconds() / 60.0))
    utilization_pct = round(max(total_weight / req.vehicle_capacity_kg, total_volume / req.vehicle_capacity_m3) * 100.0, 1)

    return RouteOptimizeResponse(
        optimization_method="nearest_neighbor_2opt_tw",
        feasible_capacity=True,
        feasible_windows=best_misses == 0,
        total_weight_kg=total_weight,
        total_volume_m3=total_volume,
        capacity_utilization_pct=utilization_pct,
        total_distance_km=round(total_distance, 2),
        estimated_duration_min=total_duration_min,
        sequenced_stops=sequenced,
        warnings=warnings,
        limitations=[
            "Uses Haversine straight-line distance multiplied by a 1.25 road winding factor instead of live street-graph travel matrices.",
            "Heuristic Nearest-Neighbor + 2-opt prioritizes sub-10ms deterministic speed; very large fleets (>100 stops) are not globally exact.",
            "Assumes constant average road speed without real-time incident congestion feeds.",
        ],
    )

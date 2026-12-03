from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from pydantic import BaseModel, Field, field_validator

from .optimizer import road_distance_km

MAX_PLAUSIBLE_SPEED_KMH = 220.0


def _to_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


class GpsEventInput(BaseModel):
    event_id: str = Field(min_length=1, max_length=120)
    shipment_id: str = Field(min_length=1, max_length=100)
    vehicle_id: str = Field(min_length=1, max_length=100)
    lat: float
    lng: float
    speed_kmh: float = Field(default=0.0, ge=0.0, le=250.0)
    heading_deg: float = Field(default=0.0, ge=0.0, le=360.0)
    accuracy_m: float = Field(default=10.0, ge=0.0, le=5000.0)
    recorded_at: datetime
    ingested_at: datetime | None = None
    source: str = Field(default="driver_app", max_length=40)

    @field_validator("lat")
    @classmethod
    def check_lat(cls, v: float) -> float:
        if v < -90.0 or v > 90.0:
            raise ValueError("IMPOSSIBLE_COORDINATE: latitude must be between -90 and 90")
        return v

    @field_validator("lng")
    @classmethod
    def check_lng(cls, v: float) -> float:
        if v < -180.0 or v > 180.0:
            raise ValueError("IMPOSSIBLE_COORDINATE: longitude must be between -180 and 180")
        return v


class GpsValidationRequest(BaseModel):
    event: GpsEventInput
    previous_event: GpsEventInput | None = None


class GpsValidationResult(BaseModel):
    accepted: bool
    is_valid: bool
    anomaly_reason: str | None = None
    implied_speed_kmh: float | None = None
    distance_from_prev_km: float | None = None


class GpsProjectionRequest(BaseModel):
    shipment_id: str
    events: list[GpsEventInput] = Field(default_factory=list)


class GpsProjectionResult(BaseModel):
    shipment_id: str
    total_raw_events: int
    unique_events: int
    duplicates_removed: int
    out_of_order_count: int
    latest_position: dict[str, Any] | None
    history: list[dict[str, Any]]


class EtaRequest(BaseModel):
    shipment_id: str
    current_lat: float = Field(ge=-90.0, le=90.0)
    current_lng: float = Field(ge=-180.0, le=180.0)
    destination_lat: float = Field(ge=-90.0, le=90.0)
    destination_lng: float = Field(ge=-180.0, le=180.0)
    current_speed_kmh: float = Field(default=50.0, ge=0.0, le=200.0)
    promised_at: datetime
    as_of: datetime | None = None


class EtaResult(BaseModel):
    shipment_id: str
    remaining_distance_km: float
    effective_speed_kmh: float
    estimated_minutes_remaining: int
    eta_at: datetime
    promised_at: datetime
    is_delayed: bool
    delay_minutes: int


class FleetShipmentSummary(BaseModel):
    shipment_id: str
    status: str
    is_delayed: bool = False
    distance_km: float = 0.0
    delivered_on_time: bool | None = None


class FleetAnalyticsRequest(BaseModel):
    shipments: list[FleetShipmentSummary] = Field(default_factory=list)
    active_vehicles: int = Field(default=0, ge=0)
    total_vehicles: int = Field(default=0, ge=0)
    vehicles_in_maintenance: int = Field(default=0, ge=0)


def validate_gps_event(event: GpsEventInput, previous: GpsEventInput | None = None) -> GpsValidationResult:
    """Validates physical plausibility of GPS pings against null-island and impossible teleportation jumps."""
    if abs(event.lat) < 1e-6 and abs(event.lng) < 1e-6:
        return GpsValidationResult(
            accepted=False,
            is_valid=False,
            anomaly_reason="IMPOSSIBLE_COORDINATE: (0, 0) null-island reading rejected",
        )

    if previous is None:
        return GpsValidationResult(accepted=True, is_valid=True)

    prev_ts = _to_utc(previous.recorded_at)
    cur_ts = _to_utc(event.recorded_at)
    delta_hours = abs((cur_ts - prev_ts).total_seconds()) / 3600.0
    dist_km = road_distance_km(previous.lat, previous.lng, event.lat, event.lng)

    # Allow small GPS jitter (< 0.5 km) even for rapid pings; flag large jumps at impossible speeds
    effective_hours = max(delta_hours, 1.0 / 3600.0)
    implied_speed = round(dist_km / effective_hours, 2)
    if dist_km > 1.0 and implied_speed > MAX_PLAUSIBLE_SPEED_KMH:
        return GpsValidationResult(
            accepted=False,
            is_valid=False,
            anomaly_reason=f"IMPOSSIBLE_JUMP: {dist_km} km in {round(delta_hours * 60, 2)} min ({implied_speed} km/h)",
            implied_speed_kmh=implied_speed,
            distance_from_prev_km=dist_km,
        )

    return GpsValidationResult(
        accepted=True,
        is_valid=True,
        implied_speed_kmh=implied_speed,
        distance_from_prev_km=dist_km,
    )


def project_latest_position(req: GpsProjectionRequest) -> GpsProjectionResult:
    """Deduplicates events, preserves chronological history, and projects trustworthy latest position."""
    seen: dict[str, GpsEventInput] = {}
    duplicates = 0
    for ev in req.events:
        if ev.event_id in seen:
            duplicates += 1
            continue
        seen[ev.event_id] = ev

    unique_list = list(seen.values())
    out_of_order = 0
    max_seen_ts: datetime | None = None
    # Count arrivals that came in with an older recorded_at than an already-seen event
    by_ingest = sorted(
        unique_list,
        key=lambda e: (_to_utc(e.ingested_at) if e.ingested_at else _to_utc(e.recorded_at)),
    )
    for ev in by_ingest:
        rec = _to_utc(ev.recorded_at)
        if max_seen_ts is not None and rec < max_seen_ts:
            out_of_order += 1
        elif max_seen_ts is None or rec > max_seen_ts:
            max_seen_ts = rec

    chronological = sorted(
        unique_list,
        key=lambda e: (_to_utc(e.recorded_at), _to_utc(e.ingested_at) if e.ingested_at else _to_utc(e.recorded_at)),
    )

    history = [
        {
            "event_id": e.event_id,
            "lat": e.lat,
            "lng": e.lng,
            "speed_kmh": e.speed_kmh,
            "recorded_at": _to_utc(e.recorded_at).isoformat(),
            "ingested_at": (_to_utc(e.ingested_at) if e.ingested_at else _to_utc(e.recorded_at)).isoformat(),
            "source": e.source,
        }
        for e in chronological
    ]

    latest = history[-1] if history else None
    return GpsProjectionResult(
        shipment_id=req.shipment_id,
        total_raw_events=len(req.events),
        unique_events=len(unique_list),
        duplicates_removed=duplicates,
        out_of_order_count=out_of_order,
        latest_position=latest,
        history=history,
    )


def compute_eta(req: EtaRequest) -> EtaResult:
    remaining_km = road_distance_km(req.current_lat, req.current_lng, req.destination_lat, req.destination_lng)
    # Clamp stationary or spike speeds so ETA stays stable at stops/traffic lights
    effective_speed = 50.0 if req.current_speed_kmh < 8.0 else min(max(req.current_speed_kmh, 18.0), 110.0)
    est_min = 0 if remaining_km < 0.2 else max(1, round((remaining_km / effective_speed) * 60))
    now = _to_utc(req.as_of) if req.as_of else datetime.now(timezone.utc)
    eta = now + timedelta(minutes=est_min)
    promised = _to_utc(req.promised_at)
    delay_minutes = max(0, round((eta - promised).total_seconds() / 60.0))

    return EtaResult(
        shipment_id=req.shipment_id,
        remaining_distance_km=remaining_km,
        effective_speed_kmh=round(effective_speed, 1),
        estimated_minutes_remaining=est_min,
        eta_at=eta,
        promised_at=promised,
        is_delayed=eta > promised,
        delay_minutes=delay_minutes,
    )


def aggregate_fleet_report(req: FleetAnalyticsRequest) -> dict[str, Any]:
    total = len(req.shipments)
    by_status: dict[str, int] = {}
    delayed = 0
    delivered = 0
    delivered_on_time = 0
    total_distance = 0.0

    for s in req.shipments:
        by_status[s.status] = by_status.get(s.status, 0) + 1
        if s.is_delayed or s.status == "delayed":
            delayed += 1
        if s.status == "delivered":
            delivered += 1
            if s.delivered_on_time is not False:
                delivered_on_time += 1
        total_distance += s.distance_km

    on_time_rate = round((delivered_on_time / delivered) * 100.0, 1) if delivered > 0 else 100.0
    utilization = round((req.active_vehicles / req.total_vehicles) * 100.0, 1) if req.total_vehicles > 0 else 0.0

    return {
        "total_shipments": total,
        "delivered_shipments": delivered,
        "delayed_shipments": delayed,
        "on_time_rate_pct": on_time_rate,
        "active_vehicles": req.active_vehicles,
        "total_vehicles": req.total_vehicles,
        "vehicles_in_maintenance": req.vehicles_in_maintenance,
        "fleet_utilization_pct": utilization,
        "total_distance_km": round(total_distance, 2),
        "by_status": by_status,
    }

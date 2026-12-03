from __future__ import annotations

from fastapi import FastAPI, HTTPException

from .optimizer import RouteOptimizeRequest, RouteOptimizeResponse, optimize_route
from .tracking import (
    EtaRequest,
    EtaResult,
    FleetAnalyticsRequest,
    GpsProjectionRequest,
    GpsProjectionResult,
    GpsValidationRequest,
    GpsValidationResult,
    aggregate_fleet_report,
    compute_eta,
    project_latest_position,
    validate_gps_event,
)

app = FastAPI(
    title="RouteSphere Python Optimization & Tracking Service",
    version="1.0.0",
    description="Stateless FastAPI service for route sequencing, GPS event validation, latest-position projection, ETA calculation, and fleet reporting.",
)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "routesphere-py"}


@app.get("/ready")
def ready() -> dict[str, str]:
    return {"status": "ready"}


@app.post("/routes/optimize", response_model=RouteOptimizeResponse)
def route_optimize(req: RouteOptimizeRequest) -> RouteOptimizeResponse:
    try:
        return optimize_route(req)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/tracking/events", response_model=GpsValidationResult)
def tracking_validate_event(req: GpsValidationRequest) -> GpsValidationResult:
    return validate_gps_event(req.event, req.previous_event)


@app.post("/tracking/project", response_model=GpsProjectionResult)
def tracking_project(req: GpsProjectionRequest) -> GpsProjectionResult:
    return project_latest_position(req)


@app.post("/tracking/eta", response_model=EtaResult)
def tracking_eta(req: EtaRequest) -> EtaResult:
    return compute_eta(req)


@app.post("/analytics/fleet")
def analytics_fleet(req: FleetAnalyticsRequest) -> dict:
    return aggregate_fleet_report(req)

# Incident Report INCIDENT-001 — Logistics Incident Simulations (Assessment 15)

All 5 failure modes are executable and verified via `node backend/dist/scripts/incident-sim.js`.

## Scenario 1: Incorrect GPS Position (Null-Island & Teleportation Jump)
- **Symptom**: Driver device or spoofed webhook reports `(0, 0)` or jumps 1,400 km in 2 minutes.
- **Root Cause**: Unvalidated coordinates directly overwrite `latest_positions`.
- **Fix & Prevention**: `validateGpsViaService` rejects out-of-range coordinates (`400`), `(0,0)` null-island (`422`), and implied speeds > `220 km/h` (`422`), preserving an audit row (`is_valid=false`) in `gps_events` without polluting `latest_positions`.

## Scenario 2: Delayed Tracking & Out-of-Order Pings
- **Symptom**: Network dead-zone buffers an older GPS ping that arrives after a newer ping; ETA appears stale or jumps backward.
- **Root Cause**: Naive `UPSERT` overwrites latest coordinates with the last-arrived HTTP request.
- **Fix & Prevention**: `latest_positions` updates monotonically (`recorded_at >= current.recorded_at`) inside a `FOR UPDATE` transaction while `gps_events` preserves full chronological history; ETA recalculates and raises `SHIPMENT_DELAYED` alert if `eta_at > promised_at`.

## Scenario 3: Route Calculation Failure / Python Service Timeout
- **Symptom**: Python FastAPI optimization service times out or is unreachable during dispatch peak.
- **Root Cause**: Unbounded HTTP call blocks Express dispatch handler.
- **Fix & Prevention**: `pyClient.ts` enforces a `3.5s` `AbortController` timeout and falls back cleanly to deterministic TypeScript Nearest-Neighbor sequencing while tagging `source: "fallback_after_timeout"` and never crashing dispatch.

## Scenario 4: Queue Backlog & Dead-Letter Accumulation
- **Symptom**: Transient downstream failures accumulate failed jobs in `outbox_jobs`.
- **Root Cause**: Blind retries without attempt caps or replay path.
- **Fix & Prevention**: Exponential backoff (`2^attempt * 15s`), `max_attempts = 3` transitioning to `dead_letter`, and `POST /api/v1/analytics/jobs/:id/retry` for controlled operator replay.

## Scenario 5: Notification Provider Outage
- **Symptom**: Email/SMS gateway returns `503 Service Unavailable`.
- **Root Cause**: Synchronous notification call inside shipment creation causes `500` on order creation.
- **Fix & Prevention**: Notifications enqueue to `outbox_jobs` asynchronously; shipment creation succeeds `201`, failed notifications are tracked in `notifications` + `outbox_jobs`, and replay succeeds once gateway recovers.

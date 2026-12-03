# RouteSphere Architecture, ER & Data-Flow Diagrams

## 1. System Architecture Diagram

```mermaid
flowchart LR
  User["Browser / Role Workspaces (Next.js App Router)"] -->|"HTTPS /api/v1/*"| Express["Express Core API (Node 22 / Vercel Serverless)"]
  User -->|"HTTPS /api/py/*"| FastAPI["Python FastAPI Service (Route & Tracking)"]
  Express -->|"REST + Timeout/Fallback"| FastAPI
  Express -->|"SQL Transactions & Outbox"| Postgres["PostgreSQL 16 (or PGlite local/serverless)"]
  Express -->|"Optional Cache/Queue"| Redis["Redis 7 (BullMQ / Outbox fallback)"]
  Webhook["External GPS Telematics Webhook"] -->|"HMAC-SHA256 Signed POST"| Express
```

## 2. Database Entity-Relationship Diagram

```mermaid
erDiagram
  USERS ||--o{ SHIPMENTS : places
  USERS ||--o| DRIVERS : profile
  WAREHOUSES ||--o{ SHIPMENTS : originates
  VEHICLES ||--o{ ASSIGNMENTS : executes
  DRIVERS ||--o{ ASSIGNMENTS : assigned_to
  SHIPMENTS ||--o{ ASSIGNMENTS : active_lock
  SHIPMENTS ||--o{ GPS_EVENTS : breadcrumbs
  SHIPMENTS ||--o| LATEST_POSITIONS : monotonic_projection
  SHIPMENTS ||--o{ STATUS_TRANSITIONS : audit_trail
  SHIPMENTS ||--o| DELIVERY_PROOFS : pod
  VEHICLES ||--o{ MAINTENANCE_RECORDS : service_history
  ROUTE_PLANS ||--o{ ROUTE_STOPS : sequenced_stops
```

## 3. Out-of-Order & Duplicate GPS Event Data-Flow

```mermaid
flowchart TD
  Ping["Incoming GPS Ping (driver_app or HMAC webhook)"] --> Dedup{"Duplicate (shipment_id, event_id)?"}
  Dedup -- Yes --> ReturnExisting["Return 200 deduplicated = true"]
  Dedup -- No --> Validate["Validate bounds & jump speed via FastAPI"]
  Validate -- Invalid --> StoreAnomaly["Record is_valid=false in gps_events, return 422"]
  Validate -- Valid --> InsertHist["Insert into gps_events (full chronological history)"]
  InsertHist --> Monotonic{"recorded_at >= latest_positions.recorded_at?"}
  Monotonic -- No (Late Ping) --> KeepLatest["Keep existing latest_positions; outOfOrderIgnoredForLatest=true"]
  Monotonic -- Yes --> UpdateLatest["Upsert latest_positions & recompute ETA + delay alert"]
```

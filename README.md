# RouteSphere — Fleet, Shipment, Dispatch & Real-Time Delivery Tracking Platform

RouteSphere is a full-stack logistics platform built for five operational roles: **Dispatcher**, **Driver**, **Warehouse Team**, **Customer**, and **Fleet Manager**.

## Tech Stack
- **Frontend**: Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, TanStack Query, Recharts, Lucide Icons
- **Core API**: Node.js 22, Express, Zod, JWT + rotating refresh tokens, Pino structured logging
- **Python Service**: Python 3.13, FastAPI, Pydantic (route optimization, GPS validation, latest-position projection, ETA & fleet analytics)
- **Database**: PostgreSQL 16 (with zero-config local/serverless PGlite fallback when `DATABASE_URL` is unset)
- **Deployment**: Vercel Serverless (`vercel.json`, Next.js `/api/[[...route]]` + `/api/py/index.py`) & Docker Compose + Caddy HTTPS

## Prerequisites
- Node.js 22+
- Python 3.12+ (for local FastAPI tests/service)
- Optional: Docker Desktop & PostgreSQL 16 / Redis 7

## Environment Setup
```bash
cp .env.example .env
```
All demo logins use password `DemoPass123!`:
- Dispatcher: `dispatcher@routesphere.local`
- Driver: `driver@routesphere.local`
- Warehouse Team: `warehouse@routesphere.local`
- Customer: `customer@routesphere.local`
- Fleet Manager: `admin@routesphere.local`

## Local Build, Migrations, Seed & Run
```bash
# 1. Build & migrate/seed backend
cd backend && npm install && npm run build && npm run migrate && npm run seed

# 2. Build & start web (includes serverless Express API at /api/v1/*)
cd ../web && npm install && npm run build && npm run start

# 3. Optional standalone Python FastAPI service
cd ../py && pip install -r requirements.txt && uvicorn app.main:app --port 8000
```

## Automated Tests & Verification Evidence
```bash
# Python FastAPI tests & optimizer benchmark
cd py && python -m pytest -v && python benchmark.py

# Backend unit, security, concurrency & GPS invariant tests
cd backend && npm test

# Capstone (late/out-of-order/duplicate GPS) & 5-scenario Incident Simulations
cd backend && node dist/scripts/capstone.js && node dist/scripts/incident-sim.js

# Web typecheck, unit tests & production build
cd web && npm run typecheck && npm test && npm run build
```

## Documentation
- OpenAPI 3.0 Spec: [docs/openapi.yaml](docs/openapi.yaml) (Interactive UI at `/api/v1/docs`)
- Postman Collection: [docs/postman_collection.json](docs/postman_collection.json)
- Architecture, ER & Data-Flow Diagrams: [docs/diagrams.md](docs/diagrams.md)
- Assessments A01–A15 Matrix: [docs/A01-A15.md](docs/A01-A15.md)
- Incident RCA: [docs/INCIDENT-001.md](docs/INCIDENT-001.md)
- Deployment Guide (Vercel & Docker): [docs/DEPLOY.md](docs/DEPLOY.md)
- Trade-offs & Limitations: [docs/TRADEOFFS.md](docs/TRADEOFFS.md), [docs/LIMITATIONS.md](docs/LIMITATIONS.md)

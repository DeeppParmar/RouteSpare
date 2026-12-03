# Architecture & Engineering Trade-Offs

1. **Vercel Serverless Dual-Runtime Bridge (`[[...route]]` + `api/py/index.py`)**:
   - *Decision*: Wrap Express (`backend/dist/app.js`) inside Next.js App Router catch-all route `/api/[[...route]]` and FastAPI inside `/api/py/index.py` with `PrefixStripperASGI`, while keeping `server.ts`, `worker.ts`, and Docker Compose intact.
   - *Trade-off*: Enables zero-VM serverless deployment on Vercel with a single origin (no CORS friction) while remaining portable to Docker/VM hosting.

2. **PostgreSQL (`DATABASE_URL`) + `@electric-sql/pglite` Dual Mode**:
   - *Decision*: Use `pg.Pool` when `DATABASE_URL` is configured (Neon, Supabase, RDS, Docker Postgres) and fall back to PGlite locally (`.local-pglite`) or in-memory during tests.
   - *Trade-off*: Note that in Vercel serverless without an external `DATABASE_URL`, `/tmp/.routesphere-pglite` is ephemeral across cold starts; production Vercel deployments should set `DATABASE_URL` to a managed PostgreSQL instance.

3. **PostgreSQL Outbox + Optional Redis**:
   - *Decision*: Persist asynchronous notification jobs in `outbox_jobs` with `idempotency_key`, exponential backoff, and dead-letter recovery, alongside optional `REDIS_URL` for Docker/VM setups.
   - *Trade-off*: Guarantees zero lost jobs even in serverless environments where a long-lived BullMQ worker cannot run.

4. **Deterministic 2-Opt + Haversine Route Optimizer**:
   - *Decision*: Nearest-Neighbor seeded with delivery window urgency + 2-opt refinement using Haversine × `1.25` road factor.
   - *Trade-off*: Executes in `< 25 ms` for 25 stops with zero external API keys, trading street-level turn-by-turn routing for deterministic reliability.

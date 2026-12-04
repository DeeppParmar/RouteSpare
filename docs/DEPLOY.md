# RouteSphere Deployment Guide (Vercel Serverless & Docker Production)

## Option A: Vercel Serverless Deployment (Recommended)
1. Push repository to GitHub (`https://github.com/DeeppParmar/RouteSpare`).
2. Import the repository in Vercel (Root Directory: `.`). `vercel.json` automatically configures:
   - `installCommand`: installs `backend` and `web` dependencies.
   - `buildCommand`: compiles TypeScript `backend` (`dist/`) and Next.js `web` (`.next/`).
   - `api/py/index.py`: deploys Python 3 FastAPI service at `/api/py/*` via `@vercel/python@4.5.0`.
   - `web/src/app/api/[[...route]]/route.ts`: serves Express `/api/v1/*` and Swagger `/api/v1/docs`.
3. Set Environment Variables in Vercel Project Settings:
   - `DATABASE_URL`: Supabase **Transaction Pooler** PostgreSQL connection string (port `6543`, IPv4-compatible for Vercel serverless — e.g. `postgresql://postgres.kwczhcllphazngerhdmc:[YOUR-DB-PASSWORD]@aws-0-ap-south-1.pooler.supabase.com:6543/postgres`).
   - `JWT_SECRET`, `JWT_REFRESH_SECRET`, `WEBHOOK_SECRET`: 32+ character random secrets.
   - `NODE_ENV`: `production`.
4. Verify live health endpoints:
   - `GET https://<domain>/api/v1/health`
   - `GET https://<domain>/api/v1/ready`
   - `GET https://<domain>/api/py/health`

## Option B: Docker Compose + Caddy HTTPS (VM / Self-Hosted)
1. Copy `.env.example` to `.env` and populate strong secrets (`POSTGRES_PASSWORD`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `WEBHOOK_SECRET`).
2. Launch production stack with automatic Let's Encrypt HTTPS:
   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```
3. Backup and restore PostgreSQL:
   ```bash
   ./scripts/backup.sh ./backups
   ./scripts/restore.sh ./backups/routesphere-<timestamp>.sql
   ```

# Known Limitations & Sandbox Boundaries

1. **Simulated GPS & Telematics Feeds**: GPS pings are submitted by the driver workspace simulator, API tests, or HMAC-signed webhook payloads rather than physical OBD-II hardware.
2. **Sandbox Integrations (Assessment 08)**:
   - Maps/geocoding uses deterministic Midwest city coordinates + hash projection (`geocodeAddressSandbox`), with a toggleable `429` rate-limit simulation mode.
   - Notifications write to `notifications` and `outbox_jobs` tables instead of sending real SMTP emails/SMS.
   - Carrier shipping labels generate deterministic barcode payloads (`LBL-<TRACKING>-<HUB>`) rather than calling live UPS/FedEx APIs.
3. **Interactive Map Projection**: `RouteNetworkMap` renders a lightweight SVG geographic projection over the Midwest corridor rather than pulling third-party map tiles, avoiding external map API key exposure.
4. **Serverless Ephemerality Without `DATABASE_URL`**: When deployed to Vercel without `DATABASE_URL`, PGlite initializes on `/tmp` per cold container instance; attach Neon/Supabase PostgreSQL via `DATABASE_URL` for persistent production state.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import yaml from 'yaml';
import { ensureDbReady, query } from './db/pool.js';
import { idempotencyMiddleware } from './middleware/idempotency.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { analyticsRouter } from './modules/analytics/routes.js';
import { authRouter } from './modules/auth/routes.js';
import { dispatchRouter } from './modules/dispatch/routes.js';
import { fleetRouter } from './modules/fleet/routes.js';
import { shipmentsRouter } from './modules/shipments/routes.js';
import { trackingRouter } from './modules/tracking/routes.js';
import { errorHandler } from './utils/errors.js';
import { renderPrometheusMetrics } from './utils/metrics.js';

function loadOpenApiSpec(): Record<string, unknown> {
  const candidates = [
    path.resolve(process.cwd(), 'docs', 'openapi.yaml'),
    path.resolve(process.cwd(), '..', 'docs', 'openapi.yaml'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/openapi.yaml'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../docs/openapi.yaml'),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      return yaml.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    }
  }
  return { openapi: '3.0.3', info: { title: 'RouteSphere API', version: '1.0.0' }, paths: {} };
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({ origin: true, credentials: true }));
  app.use(cookieParser());
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as unknown as { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );
  app.use(requestIdMiddleware);

  const limiter = rateLimit({
    windowMs: 60_000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use(limiter);
  app.use(idempotencyMiddleware());

  app.get(['/health', '/api/health', '/api/v1/health'], (_req, res) => {
    res.json({ status: 'ok', service: 'routesphere-api' });
  });

  app.get(['/ready', '/api/ready', '/api/v1/ready'], async (_req, res) => {
    try {
      await ensureDbReady();
      await query('SELECT 1');
      res.json({ status: 'ready' });
    } catch {
      res.status(503).json({ status: 'not_ready' });
    }
  });

  app.get(['/metrics', '/api/metrics', '/api/v1/metrics'], (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; version=0.0.4');
    res.send(renderPrometheusMetrics());
  });

  app.get(['/api/v1/openapi.json', '/openapi.json'], (_req, res) => {
    res.json(loadOpenApiSpec());
  });

  app.get(['/api/v1/docs', '/docs'], (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>RouteSphere API Reference</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.ui = SwaggerUIBundle({ url: '/api/v1/openapi.json', dom_id: '#swagger-ui' });
  </script>
</body>
</html>`);
  });

  const api = express.Router();
  api.use('/auth', authRouter);
  api.use('/shipments', shipmentsRouter);
  api.use('/fleet', fleetRouter);
  api.use('/dispatch', dispatchRouter);
  api.use('/tracking', trackingRouter);
  api.use('/analytics', analyticsRouter);
  // Alias webhook path directly under /api/v1/webhooks/* as well
  api.use('/', trackingRouter);

  app.use('/api/v1', api);
  app.use(errorHandler);

  return app;
}

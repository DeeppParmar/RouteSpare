import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { metrics } from '../utils/metrics.js';
import { logger } from '../utils/logger.js';

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header('x-request-id');
  const requestId = incoming && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  metrics.httpRequestsTotal += 1;
  const start = Date.now();
  res.on('finish', () => {
    if (res.statusCode >= 500) metrics.httpErrorsTotal += 1;
    logger.info(
      {
        requestId,
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        durationMs: Date.now() - start,
      },
      'http_request'
    );
  });

  next();
}

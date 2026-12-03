import type { Request, Response, NextFunction } from 'express';
import { query } from '../db/pool.js';

export function idempotencyMiddleware() {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (req.method !== 'POST' && req.method !== 'PUT' && req.method !== 'PATCH') {
      next();
      return;
    }
    const key = req.header('idempotency-key')?.trim();
    if (!key) {
      next();
      return;
    }

    const scopedKey = `${req.authUser?.sub ?? 'anon'}:${req.method}:${req.baseUrl}${req.path}:${key}`;
    const existing = await query<{ status_code: number; response_body: unknown }>(
      `SELECT status_code, response_body FROM idempotency_keys WHERE key = $1`,
      [scopedKey]
    );
    if (existing.rows[0]) {
      res.setHeader('X-Idempotent-Replay', 'true');
      res.status(existing.rows[0].status_code).json(existing.rows[0].response_body);
      return;
    }

    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.statusCode >= 200 && res.statusCode < 500) {
        query(
          `INSERT INTO idempotency_keys (key, method, path, user_id, status_code, response_body)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb) ON CONFLICT (key) DO NOTHING`,
          [scopedKey, req.method, `${req.baseUrl}${req.path}`, req.authUser?.sub ?? null, res.statusCode, JSON.stringify(body)]
        ).catch(() => {});
      }
      return origJson(body);
    }) as Response['json'];

    next();
  };
}

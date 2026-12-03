import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { logger } from './logger.js';

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function sendOk<T>(req: Request, res: Response, data: T, meta?: Record<string, unknown>, status = 200): void {
  res.status(status).json({
    data,
    meta: meta ?? null,
    requestId: req.requestId ?? 'unknown',
  });
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = req.requestId ?? 'unknown';

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        requestId,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'One or more input fields are invalid.',
        requestId,
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    });
    return;
  }

  const pgCode = (err as { code?: string })?.code;
  if (pgCode === '23505') {
    res.status(409).json({
      error: {
        code: 'CONFLICT',
        message: 'A conflicting record or active assignment already exists.',
        requestId,
      },
    });
    return;
  }
  if (pgCode === '23503' || pgCode === '23514') {
    res.status(422).json({
      error: {
        code: 'CONSTRAINT_VIOLATION',
        message: 'The requested operation violates data integrity rules.',
        requestId,
      },
    });
    return;
  }

  logger.error({ err: err instanceof Error ? err.message : String(err), requestId, path: req.originalUrl }, 'Unhandled API error');
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred. Use requestId when reporting.',
      requestId,
    },
  });
}

import type { Request, Response, NextFunction } from 'express';
import { query } from '../db/pool.js';
import { verifyAccessToken, type AccessTokenPayload, type UserRole } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';

declare global {
  namespace Express {
    interface Request {
      authUser?: AccessTokenPayload;
    }
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.header('authorization');
  const cookieToken = (req.cookies as Record<string, string> | undefined)?.rs_access;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : cookieToken;

  if (!token) {
    next(new AppError(401, 'UNAUTHORIZED', 'Authentication is required.'));
    return;
  }

  try {
    req.authUser = verifyAccessToken(token);
    next();
  } catch {
    next(new AppError(401, 'INVALID_TOKEN', 'Your session has expired or is invalid.'));
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication is required.'));
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      next(new AppError(403, 'FORBIDDEN', 'Your role does not have permission for this action.'));
      return;
    }
    next();
  };
}

export async function recordAuditLog(params: {
  req: Request;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const actor = params.req.authUser;
  await query(
    `INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, request_id, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      actor?.sub ?? null,
      actor?.role ?? 'anonymous',
      params.action,
      params.resourceType,
      params.resourceId,
      params.req.requestId ?? 'unknown',
      JSON.stringify(params.metadata ?? {}),
    ]
  );
}

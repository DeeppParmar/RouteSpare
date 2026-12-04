import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../db/pool.js';
import { requireAuth, requireRole, recordAuditLog } from '../../middleware/auth.js';
import {
  generateRefreshToken,
  sha256Hex,
  signAccessToken,
  verifyPassword,
  type UserRole,
} from '../../utils/crypto.js';
import { AppError, sendOk } from '../../utils/errors.js';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(128),
});

async function issueTokenPair(user: {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  driver_id?: string | null;
}) {
  const accessToken = signAccessToken({
    sub: user.id,
    email: user.email,
    role: user.role,
    fullName: user.full_name,
    driverId: user.driver_id ?? null,
  });
  const refresh = generateRefreshToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 3600_000);
  await query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
    [user.id, refresh.hash, expiresAt.toISOString()]
  );
  return { accessToken, refreshToken: refresh.raw, expiresAt };
}

authRouter.post('/login', async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const found = await query<{
      id: string;
      email: string;
      password_hash: string;
      full_name: string;
      role: UserRole;
      active: boolean;
    }>(`SELECT id, email, password_hash, full_name, role, active FROM users WHERE LOWER(email) = LOWER($1)`, [
      body.email.trim(),
    ]);

    const user = found.rows[0];
    if (!user || !user.active || !verifyPassword(body.password, user.password_hash)) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.');
    }

    let driverId: string | null = null;
    if (user.role === 'driver') {
      const drv = await query<{ id: string }>(`SELECT id FROM drivers WHERE user_id = $1`, [user.id]);
      driverId = drv.rows[0]?.id ?? null;
    }

    const tokens = await issueTokenPair({ ...user, driver_id: driverId });
    res.cookie('rs_access', tokens.accessToken, { httpOnly: true, sameSite: 'lax', path: '/' });
    res.cookie('rs_refresh', tokens.refreshToken, { httpOnly: true, sameSite: 'lax', path: '/' });

    sendOk(req, res, {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        driverId,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const rawRefresh =
      (req.body as { refreshToken?: string })?.refreshToken ||
      (req.cookies as Record<string, string> | undefined)?.rs_refresh;
    if (!rawRefresh) {
      throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Refresh token is required.');
    }

    const tokenHash = sha256Hex(rawRefresh);
    const result = await withTransaction(async (db) => {
      const existing = await db.query<{
        id: string;
        user_id: string;
        expires_at: string;
        revoked_at: string | null;
      }>(`SELECT id, user_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = $1`, [tokenHash]);

      const row = existing.rows[0];
      if (!row) {
        throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Session refresh token is invalid.');
      }
      if (row.revoked_at) {
        // Token reuse detected: revoke all active refresh tokens for this user
        await db.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [
          row.user_id,
        ]);
        throw new AppError(401, 'TOKEN_REVOKED', 'Session was revoked; please sign in again.');
      }
      if (new Date(row.expires_at).getTime() < Date.now()) {
        throw new AppError(401, 'REFRESH_EXPIRED', 'Session expired; please sign in again.');
      }

      const userRes = await db.query<{
        id: string;
        email: string;
        full_name: string;
        role: UserRole;
        active: boolean;
      }>(`SELECT id, email, full_name, role, active FROM users WHERE id = $1`, [row.user_id]);
      const user = userRes.rows[0];
      if (!user || !user.active) {
        throw new AppError(401, 'ACCOUNT_INACTIVE', 'Account is inactive.');
      }

      let driverId: string | null = null;
      if (user.role === 'driver') {
        const drv = await db.query<{ id: string }>(`SELECT id FROM drivers WHERE user_id = $1`, [user.id]);
        driverId = drv.rows[0]?.id ?? null;
      }

      const nextRefresh = generateRefreshToken();
      const inserted = await db.query<{ id: string }>(
        `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '7 days') RETURNING id`,
        [user.id, nextRefresh.hash]
      );
      await db.query(`UPDATE refresh_tokens SET revoked_at = NOW(), replaced_by = $2 WHERE id = $1`, [
        row.id,
        inserted.rows[0].id,
      ]);

      const accessToken = signAccessToken({
        sub: user.id,
        email: user.email,
        role: user.role,
        fullName: user.full_name,
        driverId,
      });

      return { accessToken, refreshToken: nextRefresh.raw, user: { ...user, driverId } };
    });

    res.cookie('rs_access', result.accessToken, { httpOnly: true, sameSite: 'lax', path: '/' });
    res.cookie('rs_refresh', result.refreshToken, { httpOnly: true, sameSite: 'lax', path: '/' });
    sendOk(req, res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      user: {
        id: result.user.id,
        email: result.user.email,
        fullName: result.user.full_name,
        role: result.user.role,
        driverId: result.user.driverId,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    const rawRefresh =
      (req.body as { refreshToken?: string })?.refreshToken ||
      (req.cookies as Record<string, string> | undefined)?.rs_refresh;
    if (rawRefresh) {
      await query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL`, [
        sha256Hex(rawRefresh),
      ]);
    }
    res.clearCookie('rs_access', { path: '/' });
    res.clearCookie('rs_refresh', { path: '/' });
    sendOk(req, res, { loggedOut: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    sendOk(req, res, { user: req.authUser });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/users', requireAuth, requireRole('fleet_admin', 'dispatcher'), async (req, res, next) => {
  try {
    const roleFilter = typeof req.query.role === 'string' ? req.query.role : null;
    if (req.authUser!.role === 'dispatcher' && roleFilter !== 'customer') {
      throw new AppError(403, 'FORBIDDEN', 'Dispatchers may only list customer accounts for order creation.');
    }
    const rows = roleFilter
      ? await query(
          `SELECT id, email, full_name, role, active, created_at FROM users WHERE role = $1 ORDER BY full_name ASC`,
          [roleFilter]
        )
      : await query(`SELECT id, email, full_name, role, active, created_at FROM users ORDER BY role ASC, full_name ASC`);
    sendOk(req, res, rows.rows);
  } catch (err) {
    next(err);
  }
});

const rolePatchSchema = z.object({
  role: z.enum(['dispatcher', 'driver', 'warehouse_operator', 'customer', 'fleet_admin']).optional(),
  active: z.boolean().optional(),
});

authRouter.patch('/users/:id/role', requireAuth, requireRole('fleet_admin'), async (req, res, next) => {
  try {
    const body = rolePatchSchema.parse(req.body);
    if (req.params.id === req.authUser?.sub && body.active === false) {
      throw new AppError(400, 'SELF_DISABLE_FORBIDDEN', 'You cannot deactivate your own admin account.');
    }
    const updated = await query(
      `UPDATE users
       SET role = COALESCE($2, role), active = COALESCE($3, active), updated_at = NOW()
       WHERE id = $1
       RETURNING id, email, full_name, role, active`,
      [req.params.id, body.role ?? null, body.active ?? null]
    );
    if (!updated.rows[0]) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
    }
    await recordAuditLog({
      req,
      action: 'USER_ROLE_UPDATED',
      resourceType: 'user',
      resourceId: String(req.params.id),
      metadata: body,
    });
    sendOk(req, res, updated.rows[0]);
  } catch (err) {
    next(err);
  }
});

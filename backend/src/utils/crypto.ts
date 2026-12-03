import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export type UserRole = 'dispatcher' | 'driver' | 'warehouse_operator' | 'customer' | 'fleet_admin';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
  fullName: string;
  driverId?: string | null;
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, env.jwtSecret, { expiresIn: '2h', algorithm: 'HS256' });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  return jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] }) as AccessTokenPayload;
}

export function generateRefreshToken(): { raw: string; hash: string } {
  const raw = crypto.randomBytes(36).toString('base64url');
  return { raw, hash: sha256Hex(raw) };
}

export function signWebhookPayload(rawBody: string, timestampSec: string): string {
  return crypto.createHmac('sha256', env.webhookSecret).update(`${timestampSec}.${rawBody}`).digest('hex');
}

export function verifyWebhookSignature(rawBody: string, timestampSec: string, signatureHex: string): boolean {
  const ts = Number(timestampSec);
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) {
    return false;
  }
  const expected = signWebhookPayload(rawBody, timestampSec);
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(signatureHex.replace(/^sha256=/, ''), 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

import crypto from 'node:crypto';
import argon2 from 'argon2';
import { SignJWT, jwtVerify } from 'jose';
import { env } from '../config/env.js';
import type { UserRole } from '../types/express.js';

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  role: UserRole;
  type: 'access';
}

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1
  });
}

export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<{ valid: boolean; needsRehash: boolean }> {
  if (storedHash.startsWith('$argon2')) {
    const valid = await argon2.verify(storedHash, password);
    const needsRehash = valid
      ? argon2.needsRehash(storedHash, { memoryCost: 19456, timeCost: 2, parallelism: 1 })
      : false;
    return { valid, needsRehash };
  }

  // Support upgrading Milestone 2 dev-seed scrypt hashes transparently on login in non-prod
  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$');
    if (parts.length === 3 && parts[1] && parts[2]) {
      const derived = crypto.scryptSync(password, parts[1], 64);
      const expected = Buffer.from(parts[2], 'hex');
      if (derived.length === expected.length && crypto.timingSafeEqual(derived, expected)) {
        return { valid: true, needsRehash: true };
      }
    }
    return { valid: false, needsRehash: false };
  }

  return { valid: false, needsRehash: false };
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateOpaqueToken(bytes = 48): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function generateNumericOtp(digits = 6): string {
  const max = 10 ** digits;
  const num = crypto.randomInt(0, max);
  return String(num).padStart(digits, '0');
}

export function hashOtp(targetType: 'EMAIL' | 'PHONE', targetValue: string, purpose: string, code: string): string {
  return crypto
    .createHmac('sha256', env.OTP_SECRET)
    .update(`${targetType}:${targetValue.toLowerCase()}:${purpose}:${code}`)
    .digest('hex');
}

function getAccessKey(): Uint8Array {
  return new TextEncoder().encode(env.ACCESS_TOKEN_SECRET);
}

export async function signAccessToken(payload: Omit<AccessTokenPayload, 'type'>): Promise<string> {
  return new SignJWT({
    sid: payload.sid,
    role: payload.role,
    type: 'access'
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${env.ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(getAccessKey());
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload> {
  const { payload } = await jwtVerify(token, getAccessKey(), {
    algorithms: ['HS256']
  });

  if (
    typeof payload.sub !== 'string' ||
    typeof payload.sid !== 'string' ||
    (payload.role !== 'OWNER' && payload.role !== 'TENANT' && payload.role !== 'SUPER_ADMIN') ||
    payload.type !== 'access'
  ) {
    throw new Error('Invalid access token claims');
  }

  return {
    sub: payload.sub,
    sid: payload.sid,
    role: payload.role,
    type: 'access'
  };
}

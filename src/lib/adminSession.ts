import { createHmac, timingSafeEqual } from "crypto";

export const ADMIN_COOKIE = "admin_token";
export const ADMIN_SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 1 week, in seconds

function getSecret(): string | null {
  // ADMIN_SESSION_SECRET is preferred; falling back to ADMIN_PASSWORD means
  // changing the password also invalidates every existing session.
  return process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD || null;
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function isAdminPasswordValid(password: string): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || typeof password !== "string") return false;
  // Compare HMACs so lengths always match and timing does not leak the password.
  const key = "admin-password-check";
  return safeEqual(sign(password, key), sign(expected, key));
}

export function createAdminSessionToken(now: number = Date.now()): string | null {
  const secret = getSecret();
  if (!secret) return null;
  const expiresAt = Math.floor(now / 1000) + ADMIN_SESSION_MAX_AGE;
  const payload = `admin.${expiresAt}`;
  return `${payload}.${sign(payload, secret)}`;
}

export function verifyAdminSessionToken(token: string | undefined | null, now: number = Date.now()): boolean {
  const secret = getSecret();
  if (!secret || !token) return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "admin") return false;
  const [, exp, signature] = parts;
  const expiresAt = Number(exp);
  if (!Number.isFinite(expiresAt) || expiresAt * 1000 < now) return false;
  return safeEqual(signature, sign(`admin.${exp}`, secret));
}

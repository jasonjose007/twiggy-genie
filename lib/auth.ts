import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { ValidationError } from "./http";
import type { ProfileInput, UserProfile } from "./profile";
import { createSessionToken, hashPassword, hashSessionToken, verifyPassword } from "./security";

export const SESSION_COOKIE_NAME = "twiggy_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
let dummyPasswordHash: Promise<string> | undefined;

export type AuthResult = {
  user: UserProfile;
  token: string;
  expiresAt: Date;
};

function sessionCookie(token: string, expiresAt: Date): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}${secure}`;
}

export function setSessionCookie(token: string, expiresAt: Date): string {
  return sessionCookie(token, expiresAt);
}

export function clearSessionCookie(): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

function extractSessionToken(request: Request): string | undefined {
  const authorization = request.headers.get("authorization");
  if (authorization !== null) {
    const bearer = /^Bearer ([A-Za-z0-9_-]+)$/i.exec(authorization);
    return bearer?.[1];
  }

  const cookie = request.headers.get("cookie");
  if (!cookie) return undefined;
  const entry = cookie.split(";").map(part => part.trim())
    .find(part => part.startsWith(`${SESSION_COOKIE_NAME}=`));
  const token = entry?.slice(SESSION_COOKIE_NAME.length + 1);
  return token && /^[A-Za-z0-9_-]+$/.test(token) ? token : undefined;
}

function normalizeEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  if (normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new ValidationError("Enter a valid email address");
  }
  return normalized;
}

function validatePassword(password: string): void {
  if (password.length < 12 || password.length > 128) {
    throw new ValidationError("Password must be between 12 and 128 characters");
  }
}

function publicUser(userId: string, email: string | null, profile: ProfileInput): UserProfile {
  return { id: userId, email, ...profile };
}

async function createUserWithSession(
  accountType: "standard" | "evaluation",
  email: string | null,
  passwordHash: string | null,
  profile: ProfileInput,
): Promise<AuthResult> {
  const userId = randomUUID();
  const token = createSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.transaction([
    db`INSERT INTO users (id, email, password_hash, account_type)
       VALUES (${userId}, ${email}, ${passwordHash}, ${accountType})`,
    db`INSERT INTO profiles
       (user_id, city, diet, allergens, budget, address, latitude, longitude)
       VALUES (${userId}, ${profile.city}, ${profile.diet}, ${profile.allergens},
               ${profile.budget}, ${profile.address}, ${profile.latitude}, ${profile.longitude})`,
    db`INSERT INTO cart_revisions (user_id) VALUES (${userId})`,
    db`INSERT INTO sessions (token_hash, user_id, expires_at)
       VALUES (${tokenHash}, ${userId}, ${expiresAt})`,
  ]);
  return { user: publicUser(userId, email, profile), token, expiresAt };
}

export async function registerUser(
  email: string,
  password: string,
  profile: ProfileInput,
): Promise<AuthResult> {
  validatePassword(password);
  const normalizedEmail = normalizeEmail(email);
  return createUserWithSession("standard", normalizedEmail, await hashPassword(password), profile);
}

export async function createEvaluationUser(profile: ProfileInput): Promise<string> {
  const result = await createUserWithSession("evaluation", null, null, profile);
  return result.token;
}

export async function loginUser(email: string, password: string): Promise<AuthResult | undefined> {
  const normalizedEmail = normalizeEmail(email);
  validatePassword(password);
  const rows = await db`
    SELECT u.id, u.email, u.password_hash,
           p.city, p.diet, p.allergens, p.budget, p.address, p.latitude, p.longitude
    FROM users u JOIN profiles p ON p.user_id = u.id
    WHERE lower(u.email) = ${normalizedEmail} AND u.account_type = 'standard'
  `;
  const record = rows[0] as (UserProfile & { password_hash: string }) | undefined;
  const storedHash = record?.password_hash
    ?? await (dummyPasswordHash ??= hashPassword("synthetic-login-timing-placeholder"));
  const verified = await verifyPassword(password, storedHash);
  if (!record || !verified) return undefined;

  const token = createSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db`
    INSERT INTO sessions (token_hash, user_id, expires_at)
    VALUES (${hashSessionToken(token)}, ${record.id}, ${expiresAt})
  `;
  const user: UserProfile = {
    id: record.id,
    email: record.email,
    city: record.city,
    diet: record.diet,
    allergens: record.allergens,
    budget: record.budget,
    address: record.address,
    latitude: record.latitude,
    longitude: record.longitude,
  };
  return { user, token, expiresAt };
}

export async function authenticateRequest(request: Request): Promise<UserProfile | undefined> {
  const token = extractSessionToken(request);
  if (!token) return undefined;

  const rows = await db`
    SELECT u.id, u.email, p.city, p.diet, p.allergens, p.budget,
           p.address, p.latitude, p.longitude
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    JOIN profiles p ON p.user_id = u.id
    WHERE s.token_hash = ${hashSessionToken(token)}
      AND s.revoked_at IS NULL AND s.expires_at > now()
  `;
  return rows[0] as UserProfile | undefined;
}

export async function revokeRequestSession(request: Request): Promise<void> {
  const token = extractSessionToken(request);
  if (!token) return;
  await db`
    UPDATE sessions SET revoked_at = now()
    WHERE token_hash = ${hashSessionToken(token)} AND revoked_at IS NULL
  `;
}

export function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error
    && error.code === "23505";
}

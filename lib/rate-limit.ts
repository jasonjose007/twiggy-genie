import "server-only";
import { createHmac } from "node:crypto";
import { db } from "./db";

function requestIp(request: Request): string {
  return request.headers.get("x-real-ip")
    ?? request.headers.get("x-forwarded-for")?.split(",")[0].trim()
    ?? "unknown";
}

function hashKey(scope: string, request: Request, subject: string): string {
  const secret = process.env.RATE_LIMIT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("RATE_LIMIT_SECRET must contain at least 32 characters");
  }
  return createHmac("sha256", secret)
    .update(`${scope}\u0000${requestIp(request)}\u0000${subject}`)
    .digest("hex");
}

async function consumeLimit(
  key: string,
  maximum: number,
  windowSeconds: number,
): Promise<boolean> {
  const rows = await db`
    INSERT INTO auth_rate_limits (key_hash, window_started_at, window_seconds, attempts)
    VALUES (${key}, now(), ${windowSeconds}, 1)
    ON CONFLICT (key_hash) DO UPDATE SET
      attempts = CASE
        WHEN auth_rate_limits.window_started_at
          <= now() - auth_rate_limits.window_seconds * interval '1 second'
        THEN 1 ELSE auth_rate_limits.attempts + 1
      END,
      window_started_at = CASE
        WHEN auth_rate_limits.window_started_at
          <= now() - auth_rate_limits.window_seconds * interval '1 second'
        THEN now() ELSE auth_rate_limits.window_started_at
      END,
      window_seconds = EXCLUDED.window_seconds
    RETURNING attempts
  `;
  return Number(rows[0]?.attempts) <= maximum;
}

export async function allowRegistration(request: Request): Promise<boolean> {
  return consumeLimit(hashKey("register", request, "all"), 10, 3600);
}

export async function allowLogin(request: Request, email: string): Promise<boolean> {
  const perAccount = await consumeLimit(hashKey("login-account", request, email.trim().toLowerCase()), 10, 900);
  if (!perAccount) return false;
  return consumeLimit(hashKey("login-ip", request, "all"), 50, 900);
}

export async function allowEvaluationToken(request: Request): Promise<boolean> {
  return consumeLimit(hashKey("evaluation-token", request, "all"), 20, 3600);
}

// Bound Groq usage across all sessions and server instances. Never overflow into paid usage.
export async function allowModelInference(): Promise<boolean> {
  const secret = process.env.RATE_LIMIT_SECRET;
  if (!secret || secret.length < 32) return false;
  const key = (scope: string) => createHmac("sha256", secret).update("groq:" + scope).digest("hex");
  if (!await consumeLimit(key("minute"), 8, 60)) return false;
  return consumeLimit(key("day"), 85, 86400);
}

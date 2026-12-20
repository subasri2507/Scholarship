import { and, eq, gte, lt, sql } from "drizzle-orm";
import { getDb } from "./db";
import { loginAttempts } from "./schema";

// KAN-13/KAN-20: lock per (IP, email) and per IP (generous, colleges share one NAT address),
// and slow down (never lock) an account under distributed attack.
export const LIMITS = { perPair: 5, perIp: 50, windowMs: 15 * 60_000, accountFreeFailures: 10, maxDelayMs: 8000, tableCap: 5000 };

const count = async (...conds: ReturnType<typeof eq>[]) => {
  const db = await getDb();
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(loginAttempts).where(and(...conds));
  return r.n;
};

/** `ip` is null when no trusted client IP is available; IP-based rules are then skipped (the account delay still applies). */
export async function isLocked(ip: string | null, email: string, now = Date.now()): Promise<boolean> {
  if (!ip) return false;
  const since = gte(loginAttempts.at, new Date(now - LIMITS.windowMs));
  if ((await count(eq(loginAttempts.ip, ip), eq(loginAttempts.email, email), since)) >= LIMITS.perPair) return true;
  return (await count(eq(loginAttempts.ip, ip), since)) >= LIMITS.perIp;
}

/** Exponential backoff once an account has many recent failures from anywhere. 0 for normal use. */
export async function accountDelayMs(email: string, now = Date.now()): Promise<number> {
  const c = await count(eq(loginAttempts.email, email), gte(loginAttempts.at, new Date(now - LIMITS.windowMs)));
  if (c < LIMITS.accountFreeFailures) return 0;
  return Math.min(500 * 2 ** (c - LIMITS.accountFreeFailures), LIMITS.maxDelayMs);
}

export async function recordFailure(ip: string | null, email: string) {
  const db = await getDb();
  await db.delete(loginAttempts).where(lt(loginAttempts.at, new Date(Date.now() - 24 * 3600_000)));
  // Hard cap on table growth even if requests carry no usable IP.
  if ((await count(gte(loginAttempts.at, new Date(Date.now() - LIMITS.windowMs)))) >= LIMITS.tableCap) return;
  await db.insert(loginAttempts).values({ ip: (ip ?? "none").slice(0, 64), email: email.slice(0, 254) });
}

export async function clearFailures(ip: string | null, email: string) {
  const db = await getDb();
  await db.delete(loginAttempts).where(and(eq(loginAttempts.ip, ip ?? "none"), eq(loginAttempts.email, email)));
}

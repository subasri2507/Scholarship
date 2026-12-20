import { and, eq, gte, lt, sql } from "drizzle-orm";
import { getDb } from "./db";
import { loginAttempts } from "./schema";

// KAN-13: throttle per (IP, email) and per IP, so one attacker cannot lock a real user out from elsewhere.
export const LIMITS = { perPair: 5, perIp: 20, windowMs: 15 * 60_000 };

export async function isLocked(ip: string, email: string, now = Date.now()): Promise<boolean> {
  const db = await getDb();
  const since = new Date(now - LIMITS.windowMs);
  const [pair] = await db.select({ n: sql<number>`count(*)::int` }).from(loginAttempts)
    .where(and(eq(loginAttempts.ip, ip), eq(loginAttempts.email, email), gte(loginAttempts.at, since)));
  if (pair.n >= LIMITS.perPair) return true;
  const [byIp] = await db.select({ n: sql<number>`count(*)::int` }).from(loginAttempts)
    .where(and(eq(loginAttempts.ip, ip), gte(loginAttempts.at, since)));
  return byIp.n >= LIMITS.perIp;
}

/** Only called while not locked, so writes per IP are bounded by perIp per window. Old rows are purged. */
export async function recordFailure(ip: string, email: string) {
  const db = await getDb();
  await db.delete(loginAttempts).where(lt(loginAttempts.at, new Date(Date.now() - 24 * 3600_000)));
  await db.insert(loginAttempts).values({ ip: ip.slice(0, 64), email: email.slice(0, 254) });
}

export async function clearFailures(ip: string, email: string) {
  const db = await getDb();
  await db.delete(loginAttempts).where(and(eq(loginAttempts.ip, ip), eq(loginAttempts.email, email)));
}

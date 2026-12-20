import { SignJWT, jwtVerify } from "jose";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { hashPassword, verifyPassword } from "./auth-hash";
import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { auditLog, users } from "./schema";
import { authSecret } from "./secret";
import { accountDelayMs, clearFailures, isLocked, recordFailure } from "./throttle";
import { trustedClientIp } from "./client-ip";

const DUMMY_HASH = hashPassword("not-a-real-password");
export type Role = "admin" | "management" | "staff";
export type SessionUser = { id: number; email: string; name: string; role: Role; department: string | null };
export type LoginResult = "ok" | "invalid" | "locked";

const secret = () => new TextEncoder().encode(authSecret());
const COOKIE = "session";

export { hashPassword, verifyPassword };

async function clientIp(): Promise<string | null> {
  return trustedClientIp(await headers());
}

export async function login(email: string, password: string): Promise<LoginResult> {
  const db = await getDb();
  const em = email.trim().toLowerCase();
  const ip = await clientIp();
  if (await isLocked(ip, em)) return "locked";
  const delay = await accountDelayMs(em);
  if (delay > 0) await new Promise((r) => setTimeout(r, delay)); // backoff under distributed guessing
  const [u] = await db.select().from(users).where(eq(users.email, em));
  // Always run a hash so response time does not reveal whether the email exists.
  const ok = verifyPassword(password, u?.passwordHash ?? DUMMY_HASH) && !!u && u.active;
  if (!ok || !u) {
    await recordFailure(ip, em);
    // Only real accounts reach the audit log, so attacker-chosen text cannot flood it.
    if (u) await db.insert(auditLog).values({ userId: u.id, action: "login.fail", subject: em, metadata: { ip: ip ?? "unknown" } });
    return "invalid";
  }
  await clearFailures(ip, em);
  const token = await new SignJWT({ uid: u.id })
    .setProtectedHeader({ alg: "HS256" }).setExpirationTime("12h").sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 12 * 3600,
  });
  return "ok";
}
export async function logout() { (await cookies()).delete(COOKIE); }

export async function getUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  const key = secret(); // KAN-17: a misconfigured secret must fail loudly, not look like "logged out"
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key);
    const db = await getDb();
    const [u] = await db.select().from(users).where(eq(users.id, Number(payload.uid)));
    if (!u || !u.active) return null;
    return { id: u.id, email: u.email, name: u.name, role: u.role as Role, department: u.department };
  } catch { return null; }
}

/** Use at the top of every page, server action and route handler. */
export async function requireUser(roles?: Role[]): Promise<SessionUser> {
  const u = await getUser();
  if (!u) redirect("/login");
  if (roles && !roles.includes(u.role) && u.role !== "admin") throw new Error("Forbidden");
  return u;
}

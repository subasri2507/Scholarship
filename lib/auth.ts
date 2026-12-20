import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hashPassword, verifyPassword } from "./auth-hash";
import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { auditLog, users } from "./schema";
import { and, eq as eq2, gte, sql } from "drizzle-orm";
import { authSecret } from "./secret";

const DUMMY_HASH = hashPassword("not-a-real-password");
export type Role = "admin" | "management" | "staff";
export type SessionUser = { id: number; email: string; name: string; role: Role; department: string | null };

const secret = () => new TextEncoder().encode(authSecret());
const COOKIE = "session";

export { hashPassword, verifyPassword };

export async function login(email: string, password: string): Promise<boolean> {
  const db = await getDb();
  const em = email.trim().toLowerCase();
  const since = new Date(Date.now() - 15 * 60_000);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(auditLog)
    .where(and(eq2(auditLog.action, "login.fail"), eq2(auditLog.subject, em), gte(auditLog.timestamp, since)));
  if (n >= 5) return false; // locked for 15 minutes after 5 failures
  const [u] = await db.select().from(users).where(eq(users.email, em));
  // Always run a hash so response time does not reveal whether the email exists.
  const ok = verifyPassword(password, u?.passwordHash ?? DUMMY_HASH) && !!u && u.active;
  if (!ok || !u) {
    await db.insert(auditLog).values({ action: "login.fail", subject: em });
    return false;
  }
  const token = await new SignJWT({ uid: u.id })
    .setProtectedHeader({ alg: "HS256" }).setExpirationTime("12h").sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 12 * 3600,
  });
  return true;
}
export async function logout() { (await cookies()).delete(COOKIE); }

export async function getUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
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

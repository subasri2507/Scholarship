import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hashPassword, verifyPassword } from "./auth-hash";
import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { users } from "./schema";

export type Role = "admin" | "management" | "staff";
export type SessionUser = { id: number; email: string; name: string; role: Role; department: string | null };

const secret = () => new TextEncoder().encode(process.env.AUTH_SECRET ?? "dev-only-secret");
const COOKIE = "session";

export { hashPassword, verifyPassword };

export async function login(email: string, password: string): Promise<boolean> {
  const db = await getDb();
  const [u] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  if (!u || !u.active || !verifyPassword(password, u.passwordHash)) return false;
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

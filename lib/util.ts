import { createHmac } from "node:crypto";
import { authSecret } from "./secret";
import { getDb } from "./db";
import { auditLog, settings } from "./schema";
import { eq } from "drizzle-orm";

export const baseUrl = () => process.env.APP_BASE_URL ?? "http://localhost:3000";

export async function audit(userId: number | null, action: string, subject?: string, metadata?: unknown) {
  const db = await getDb();
  await db.insert(auditLog).values({ userId, action, subject: subject ?? null, metadata: (metadata ?? null) as never });
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const db = await getDb();
  const [r] = await db.select().from(settings).where(eq(settings.key, key));
  return (r?.value as T) ?? fallback;
}
export async function setSetting(key: string, value: unknown) {
  const db = await getDb();
  await db.insert(settings).values({ key, value: value as never })
    .onConflictDoUpdate({ target: settings.key, set: { value: value as never } });
}

export const optOutToken = (rollNo: string) =>
  createHmac("sha256", authSecret()).update("optout:" + rollNo).digest("hex").slice(0, 32);
export const optOutUrl = (rollNo: string) =>
  `${baseUrl()}/optout?r=${encodeURIComponent(rollNo)}&t=${optOutToken(rollNo)}`;

/** KAN-9: calendar date in the college timezone (default Asia/Kolkata), not UTC. */
export function todayIn(tz: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
export const today = () => todayIn(process.env.APP_TIMEZONE ?? "Asia/Kolkata");
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export const DEFAULT_QUERIES = [
  "scholarship for engineering students India 2027 last date",
  "National Scholarship Portal new scholarships open",
  "CSR scholarship undergraduate students India apply",
];

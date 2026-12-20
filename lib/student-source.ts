import { getDb } from "./db";
import { students } from "./schema";

type Row = typeof students.$inferInsert;

/** Syncs only the needed fields from a college-hosted read-only API into our own Postgres. */
export async function syncStudents() {
  const url = process.env.STUDENT_API_URL;
  if (!url) return { skipped: true, count: 0 };
  const res = await fetch(url, { headers: process.env.STUDENT_API_TOKEN ? { authorization: `Bearer ${process.env.STUDENT_API_TOKEN}` } : {} });
  if (!res.ok) throw new Error(`student API ${res.status}`);
  const rows = (await res.json()) as Row[];
  const db = await getDb();
  for (const r of rows) {
    const v = { ...r, syncedAt: new Date() };
    // Never overwrite the student's own opt-out with synced data.
    const { optedOut: _o, ...rest } = v;
    await db.insert(students).values(v).onConflictDoUpdate({ target: students.rollNo, set: rest });
  }
  return { skipped: false, count: rows.length };
}

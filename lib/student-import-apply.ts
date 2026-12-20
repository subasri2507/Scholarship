import { inArray, sql } from "drizzle-orm";
import { getDb } from "./db";
import { students } from "./schema";
import type { ParsedStudent } from "./student-import";

type Student = typeof students.$inferSelect;
export type ConsentChange = { rollNo: string; from: boolean | null; to: boolean; source: string };
export type Plan = { merged: (typeof students.$inferInsert)[]; inserted: number; updated: number; consentChanges: ConsentChange[]; fieldsInFile: string[] };

const FIELDS = ["marks", "category", "gender", "state", "incomeBand", "disability", "minority", "consent"] as const;
export const CHUNK = 500;

/**
 * Pure merge (KAN-18/19): only fields present in the file are written, empty cells keep the stored value,
 * and consent follows explicit per-row values only. "allConsent" applies to NEW students with no value, never to existing ones.
 */
export function planRow(r: ParsedStudent, existing: Student | undefined, opts: { allConsent: boolean; source: string }, now = new Date()) {
  const base: typeof students.$inferInsert = existing
    ? { ...existing }
    : { rollNo: r.rollNo, name: r.name, email: r.email, course: r.course, branch: r.branch, year: r.year, disability: false, minority: false, emailConsent: false };
  const merged: typeof students.$inferInsert = { ...base, rollNo: r.rollNo, name: r.name, email: r.email, course: r.course, branch: r.branch, year: r.year, syncedAt: now };
  if (r.marks !== undefined) merged.marks = r.marks;
  if (r.category !== undefined) merged.category = r.category;
  if (r.gender !== undefined) merged.gender = r.gender;
  if (r.state !== undefined) merged.state = r.state;
  if (r.incomeBand !== undefined) merged.incomeBand = r.incomeBand;
  if (r.disability !== undefined) merged.disability = r.disability;
  if (r.minority !== undefined) merged.minority = r.minority;

  let change: ConsentChange | null = null;
  const was = existing ? existing.emailConsent : null;
  if (r.consent !== undefined) {
    merged.emailConsent = r.consent;
    if (r.consent && !existing?.consentAt) merged.consentAt = now; // never overwrite an existing timestamp
    merged.consentSource = `import:${opts.source}`;
    if (was !== r.consent) change = { rollNo: r.rollNo, from: was, to: r.consent, source: merged.consentSource };
  } else if (!existing && opts.allConsent) {
    merged.emailConsent = true;
    merged.consentAt = now;
    merged.consentSource = `import:${opts.source} (bulk assertion by admin)`;
    change = { rollNo: r.rollNo, from: null, to: true, source: merged.consentSource };
  }
  return { merged, isNew: !existing, change };
}

export async function planImport(rows: ParsedStudent[], opts: { allConsent: boolean; source: string }): Promise<Plan> {
  const db = await getDb();
  const existing = new Map<string, Student>();
  for (let i = 0; i < rows.length; i += CHUNK) {
    const found = await db.select().from(students).where(inArray(students.rollNo, rows.slice(i, i + CHUNK).map((r) => r.rollNo)));
    for (const s of found) existing.set(s.rollNo, s);
  }
  const plan: Plan = { merged: [], inserted: 0, updated: 0, consentChanges: [], fieldsInFile: FIELDS.filter((f) => rows.some((r) => r[f] !== undefined)) };
  for (const r of rows) {
    const p = planRow(r, existing.get(r.rollNo), opts);
    plan.merged.push(p.merged);
    p.isNew ? plan.inserted++ : plan.updated++;
    if (p.change) plan.consentChanges.push(p.change);
  }
  return plan;
}

/** KAN-21: one transaction, multi-row upserts in chunks. opted_out is never in the update set. */
export async function writePlan(plan: Plan) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    for (let i = 0; i < plan.merged.length; i += CHUNK) {
      await tx.insert(students).values(plan.merged.slice(i, i + CHUNK)).onConflictDoUpdate({
        target: students.rollNo,
        set: {
          name: sql`excluded.name`, email: sql`excluded.email`, course: sql`excluded.course`, branch: sql`excluded.branch`,
          year: sql`excluded.year`, marks: sql`excluded.marks`, category: sql`excluded.category`, gender: sql`excluded.gender`,
          state: sql`excluded.state`, incomeBand: sql`excluded.income_band`, disability: sql`excluded.disability`,
          minority: sql`excluded.minority`, emailConsent: sql`excluded.email_consent`, consentAt: sql`excluded.consent_at`,
          consentSource: sql`excluded.consent_source`, syncedAt: sql`excluded.synced_at`,
        },
      });
    }
  });
}

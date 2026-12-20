import { and, asc, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { getDb } from "./db";
import {
  applications, auditLog, bulkItems, bulkRuns, eligibilityRules, emailDrafts, emailItems, emailLog, reminders,
  scholarships, students,
} from "./schema";
import { normRoll } from "./student-import";
import { criteriaSummary, failedRules, type Rule, type StudentProfile, validRoll } from "./matching";
import { rankMatches } from "./llm";
import { composeMatchEmail, composeStatusEmail, sendEmail, type EmailItem } from "./email";
import { audit, getSetting, optOutUrl, today } from "./util";
import { sendAlert } from "./alert";
import type { SessionUser } from "./auth";

type Student = typeof students.$inferSelect;
type Scholarship = typeof scholarships.$inferSelect;

export const toProfile = (s: Student): StudentProfile => ({
  rollNo: s.rollNo, course: s.course, branch: s.branch, year: s.year, marks: s.marks, category: s.category,
  gender: s.gender, state: s.state, incomeBand: s.incomeBand, disability: s.disability, minority: s.minority,
});
const toRule = (r: typeof eligibilityRules.$inferSelect | undefined): Rule => ({
  minMarks: r?.minMarks ?? null, maxIncome: r?.maxIncome ?? null, categories: r?.categories ?? [],
  courses: r?.courses ?? [], years: r?.years ?? [], states: r?.states ?? [], gender: r?.gender ?? null,
  minorityOnly: r?.minorityOnly ?? false, disabilityOnly: r?.disabilityOnly ?? false,
});

export type LookupResult =
  | { ok: false; error: string }
  | { ok: true; student: Student; matches: { s: Scholarship; rule: Rule }[] };

export function canAccessStudent(user: SessionUser, s: Student) {
  return user.role === "admin" || !user.department || user.department.toLowerCase() === s.branch.toLowerCase();
}

/** Published, open, not-yet-emailed, not-yet-applied scholarships that pass the hard rules. */
export async function findMatches(user: SessionUser, rollNo: string, opts: { includeSent?: boolean } = {}): Promise<LookupResult> {
  rollNo = normRoll(rollNo);
  if (!validRoll(rollNo)) return { ok: false, error: "Invalid roll number format." };
  const db = await getDb();
  const [student] = await db.select().from(students).where(eq(students.rollNo, rollNo));
  if (!student || !canAccessStudent(user, student)) return { ok: false, error: "Student not found." };
  if (!student.emailConsent) return { ok: false, error: "Student has not given email consent." };
  if (student.optedOut) return { ok: false, error: "Student has opted out of emails." };

  const sent = (await db.select({ id: emailItems.scholarshipId }).from(emailItems).where(eq(emailItems.rollNo, rollNo))).map((r) => r.id);
  const applied = (await db.select({ id: applications.scholarshipId }).from(applications).where(eq(applications.rollNo, rollNo))).map((r) => r.id);
  const exclude = new Set(opts.includeSent ? applied : [...sent, ...applied]);

  const open = await db.select({ s: scholarships, r: eligibilityRules }).from(scholarships)
    .leftJoin(eligibilityRules, eq(eligibilityRules.scholarshipId, scholarships.id))
    .where(and(eq(scholarships.status, "published"), or(isNull(scholarships.deadline), gte(scholarships.deadline, today()))));
  const profile = toProfile(student);
  const matches = open
    .filter(({ s }) => !exclude.has(s.id))
    .map(({ s, r }) => ({ s, rule: toRule(r ?? undefined) }))
    .filter(({ rule }) => failedRules(profile, rule).length === 0);
  return { ok: true, student, matches };
}

async function buildItems(student: Student, matches: { s: Scholarship; rule: Rule }[]) {
  const ranked = await rankMatches(
    { course: student.course, year: student.year, branch: student.branch },
    matches.map(({ s, rule }) => ({ id: s.id, name: s.name, track: s.track, amount: s.amount, criteria: criteriaSummary(rule) })),
  );
  const byId = new Map(matches.map((m) => [m.s.id, m.s]));
  const items: EmailItem[] = ranked.order.map((id) => {
    const s = byId.get(id)!;
    return {
      id: s.id, track: s.track, name: s.name, provider: s.provider, amount: s.amount, deadline: s.deadline,
      applyLink: s.applyLink, applyInstructions: s.applyInstructions, documents: s.documents,
      sourceUrl: s.sourceUrl, reason: ranked.reasons[id],
    };
  });
  return { items, model: ranked.model };
}

/** Creates (or returns the existing) pending draft for a roll number. */
export async function createDraft(user: SessionUser | null, rollNo: string) {
  const db = await getDb();
  const lookupUser = user ?? ({ id: 0, role: "admin", department: null } as SessionUser);
  const res = await findMatches(lookupUser, rollNo);
  if (!res.ok) return { ok: false as const, error: res.error };
  const [pending] = await db.select().from(emailDrafts)
    .where(and(eq(emailDrafts.rollNo, res.student.rollNo), eq(emailDrafts.status, "pending"), eq(emailDrafts.kind, "matches")));
  if (pending) return { ok: true as const, draftId: pending.id, existing: true };
  if (res.matches.length === 0) return { ok: true as const, draftId: null, existing: false };

  const { items, model } = await buildItems(res.student, res.matches);
  const mail = composeMatchEmail({ name: res.student.name, rollNo: res.student.rollNo }, items);
  const [d] = await db.insert(emailDrafts).values({
    rollNo: res.student.rollNo, kind: "matches", scholarshipIds: items.map((i) => i.id),
    subject: mail.subject, bodyText: mail.text, bodyHtml: mail.html, createdBy: user?.id ?? null,
    llmMeta: { model, at: new Date().toISOString() },
  }).returning();
  await audit(user?.id ?? null, "draft.create", rollNo, { draftId: d.id, count: items.length });
  if (await getSetting("autoSend", false)) await approveAndSend(user, d.id);
  return { ok: true as const, draftId: d.id, existing: false };
}

/** Approve and send a draft. Duplicate (student, scholarship) pairs are skipped; sending is idempotent per draft. */
export async function approveAndSend(user: SessionUser | null, draftId: number) {
  const db = await getDb();
  if (user) {
    const [d0] = await db.select().from(emailDrafts).where(eq(emailDrafts.id, draftId));
    const [s0] = d0 ? await db.select().from(students).where(eq(students.rollNo, d0.rollNo)) : [];
    if (!d0 || !s0 || !canAccessStudent(user, s0)) return { ok: false as const, error: "Not allowed." };
  }
  const claimed = await db.update(emailDrafts)
    .set({ status: "approved", approvedBy: user?.id ?? null })
    .where(and(eq(emailDrafts.id, draftId), eq(emailDrafts.status, "pending"))).returning();
  const draft = claimed[0];
  if (!draft) return { ok: false as const, error: "Draft is not pending." };

  const [student] = await db.select().from(students).where(eq(students.rollNo, draft.rollNo));
  const fail = async (error: string) => {
    await db.update(emailDrafts).set({ status: "failed", error }).where(eq(emailDrafts.id, draftId));
    return { ok: false as const, error };
  };
  if (!student?.emailConsent || student.optedOut) return fail("Student has no consent or has opted out.");

  if (draft.kind === "matches") {
    const ins = await db.insert(emailItems)
      .values(draft.scholarshipIds.map((sid) => ({ draftId, rollNo: draft.rollNo, scholarshipId: sid })))
      .onConflictDoNothing().returning();
    if (ins.length === 0) return fail("All scholarships were already emailed to this student.");
    if (ins.length < draft.scholarshipIds.length) {
      // Some pairs were already sent: rebuild so the email only lists new items.
      await db.delete(emailItems).where(eq(emailItems.draftId, draftId));
      return fail("Some scholarships were already emailed; discard this draft and run the lookup again.");
    }
  }
  let sent: { id: string };
  try {
    sent = await sendEmail(student.email, draft.subject, draft.bodyText, draft.bodyHtml, `draft-${draftId}`, optOutUrl(draft.rollNo));
  } catch (e) {
    // Nothing was delivered, so it is safe to release the (student, scholarship) pairs.
    if (draft.kind === "matches") await db.delete(emailItems).where(eq(emailItems.draftId, draftId));
    return fail(e instanceof Error ? e.message : "send failed");
  }
  // The email is out. Never roll back email_items from here on; log bookkeeping failures instead.
  const after = async (label: string, fn: () => Promise<unknown>) => {
    try { await fn(); } catch (e) { console.error(`post-send step "${label}" failed for draft ${draftId}`, e); }
  };
  await after("mark sent", () => db.update(emailDrafts).set({ status: "sent" }).where(eq(emailDrafts.id, draftId)));
  await after("email log", () => db.insert(emailLog).values({ draftId, providerMessageId: sent.id }));
  await after("audit", () => audit(user?.id ?? null, "email.send", draft.rollNo, { draftId }));
  if (draft.kind === "matches") await after("reminders", () => scheduleReminders(draft.rollNo, draft.scholarshipIds));
  return { ok: true as const };
}

async function scheduleReminders(rollNo: string, ids: number[]) {
  if (!ids.length) return;
  const db = await getDb();
  const list = await db.select().from(scholarships).where(inArray(scholarships.id, ids));
  const rows = list.flatMap((s) => (s.deadline ? [7, 2].map((off) => {
    const d = new Date(s.deadline + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - off);
    return { rollNo, scholarshipId: s.id, offsetDays: off, dueAt: d.toISOString().slice(0, 10) };
  }) : [])).filter((r) => r.dueAt >= today());
  if (rows.length) await db.insert(reminders).values(rows).onConflictDoNothing();
}

/** Daily: queue reminder drafts for due reminders (sent straight away if auto-send is on). */
export async function processReminders() {
  const db = await getDb();
  const due = await db.select().from(reminders).where(and(isNull(reminders.sentAt), lte(reminders.dueAt, today())));
  const byStudent = new Map<string, typeof due>();
  for (const r of due) byStudent.set(r.rollNo, [...(byStudent.get(r.rollNo) ?? []), r]);
  let created = 0;
  for (const [rollNo, rs] of byStudent) {
    const [student] = await db.select().from(students).where(eq(students.rollNo, rollNo));
    const applied = new Set((await db.select().from(applications).where(eq(applications.rollNo, rollNo))).map((a) => a.scholarshipId));
    const ids = [...new Set(rs.map((r) => r.scholarshipId))];
    const schol = ids.length ? await db.select().from(scholarships).where(inArray(scholarships.id, ids)) : [];
    const live = schol.filter((s) => s.status === "published" && s.deadline && s.deadline >= today() && !applied.has(s.id));
    const skip = !student || !student.emailConsent || student.optedOut || live.length === 0;
    if (!skip) {
      const items: EmailItem[] = live.map((s) => ({
        id: s.id, track: s.track, name: s.name, provider: s.provider, amount: s.amount, deadline: s.deadline,
        applyLink: s.applyLink, applyInstructions: s.applyInstructions, documents: s.documents, sourceUrl: s.sourceUrl,
        reason: "The deadline is approaching.",
      }));
      const mail = composeMatchEmail({ name: student.name, rollNo }, items, true);
      const [d] = await db.insert(emailDrafts).values({
        rollNo, kind: "reminder", scholarshipIds: live.map((s) => s.id), subject: mail.subject,
        bodyText: mail.text, bodyHtml: mail.html,
      }).returning();
      created++;
      if (await getSetting("autoSend", false)) await approveAndSend(null, d.id);
    }
    await db.update(reminders).set({ sentAt: new Date() }).where(inArray(reminders.id, rs.map((r) => r.id)));
  }
  return { created };
}

export async function closeExpired() {
  const db = await getDb();
  const r = await db.update(scholarships).set({ status: "closed" })
    .where(and(eq(scholarships.status, "published"), sql`${scholarships.deadline} < ${today()}`)).returning({ id: scholarships.id });
  return r.length;
}

/** Management changes an application's status and the student gets a status email. */
export const APPLICATION_STATUSES = ["applied", "under_review", "more_info_needed", "approved", "rejected"] as const;

export async function setApplicationStatus(user: SessionUser, appId: number, status: string, remarks: string) {
  if (!Number.isInteger(appId) || appId <= 0) throw new Error("Invalid application.");
  if (!(APPLICATION_STATUSES as readonly string[]).includes(status)) throw new Error("Invalid status.");
  const db = await getDb();
  const [existing] = await db.select().from(applications).where(eq(applications.id, appId));
  if (!existing) return;
  const [owner] = await db.select().from(students).where(eq(students.rollNo, existing.rollNo));
  if (!owner || !canAccessStudent(user, owner)) throw new Error("Forbidden");
  const [a] = await db.update(applications).set({ status, remarks: remarks.slice(0, 1000) || null, reviewedBy: user.id })
    .where(eq(applications.id, appId)).returning();
  if (!a) return;
  await audit(user.id, "application.status", a.rollNo, { appId, status });
  const [student] = await db.select().from(students).where(eq(students.rollNo, a.rollNo));
  const [sch] = await db.select().from(scholarships).where(eq(scholarships.id, a.scholarshipId));
  if (!student?.emailConsent || student.optedOut || !sch) return;
  const mail = composeStatusEmail({ name: student.name, rollNo: student.rollNo }, sch.name, status, a.remarks);
  const [d] = await db.insert(emailDrafts).values({
    rollNo: a.rollNo, kind: "status", scholarshipIds: [sch.id], subject: mail.subject,
    bodyText: mail.text, bodyHtml: mail.html, createdBy: user.id,
  }).returning();
  // KAN-25: same review queue and autoSend gate as every other email.
  if (await getSetting("autoSend", false)) await approveAndSend(user, d.id);
}

// ---- Bulk runs (resumable steps so each call finishes within serverless limits) ----
/** KAN-31: per-user daily caps on bulk runs and rolls; hitting a cap or a very large run alerts the admins. */
export const BULK_LIMITS = {
  runsPerDay: Number(process.env.BULK_MAX_RUNS_PER_DAY ?? 10),
  rollsPerDay: Number(process.env.BULK_MAX_ROLLS_PER_DAY ?? 5000),
  alertRolls: Number(process.env.BULK_ALERT_ROLLS ?? 1000),
};

export async function startBulk(user: SessionUser, rolls: string[]) {
  const db = await getDb();
  const uniq = [...new Set(rolls.map((r) => normRoll(r)).filter(Boolean))].slice(0, 2000);
  const [used] = await db.select({
    runs: sql<number>`count(*)::int`, rolls: sql<number>`coalesce(sum((metadata->>'count')::int), 0)::int`,
  }).from(auditLog).where(and(eq(auditLog.userId, user.id), eq(auditLog.action, "bulk.start"), gte(auditLog.timestamp, new Date(Date.now() - 86_400_000))));
  if (used.runs >= BULK_LIMITS.runsPerDay || used.rolls + uniq.length > BULK_LIMITS.rollsPerDay) {
    await audit(user.id, "bulk.blocked", undefined, { runsToday: used.runs, rollsToday: used.rolls, requested: uniq.length });
    await sendAlert("Bulk lookup limit reached", `User ${user.id} (${user.role}) tried a bulk run of ${uniq.length} roll numbers; ${used.runs} runs / ${used.rolls} rolls in the last 24 hours.`);
    throw new Error("Daily bulk lookup limit reached for your account. Ask an admin if you need more.");
  }
  if (uniq.length >= BULK_LIMITS.alertRolls) await sendAlert("Large bulk lookup", `User ${user.id} (${user.role}) started a bulk run of ${uniq.length} roll numbers.`);
  const [run] = await db.insert(bulkRuns).values({ createdBy: user.id }).returning();
  if (uniq.length) await db.insert(bulkItems).values(uniq.map((rollNo) => ({ runId: run.id, rollNo })));
  await audit(user.id, "bulk.start", String(run.id), { count: uniq.length });
  return run.id;
}

export const CLAIM_TIMEOUT_MS = Number(process.env.BULK_CLAIM_TIMEOUT_MS ?? 120_000);

export async function stepBulk(user: SessionUser, runId: number, batch = 5) {
  const db = await getDb();
  const [run] = await db.select().from(bulkRuns).where(eq(bulkRuns.id, runId));
  if (!run || (run.createdBy !== user.id && user.role !== "admin")) throw new Error("Forbidden");
  // KAN-12: a claim older than the timeout means that request died; put its items back in the queue.
  await db.update(bulkItems).set({ status: "pending", claimedAt: null })
    .where(and(eq(bulkItems.runId, runId), eq(bulkItems.status, "processing"), or(isNull(bulkItems.claimedAt), lt(bulkItems.claimedAt, new Date(Date.now() - CLAIM_TIMEOUT_MS)))));
  const candidates = await db.select({ id: bulkItems.id }).from(bulkItems)
    .where(and(eq(bulkItems.runId, runId), eq(bulkItems.status, "pending"))).orderBy(asc(bulkItems.id)).limit(batch);
  // Atomic claim: a concurrent call only gets the rows whose status it flipped itself.
  const pending = candidates.length
    ? await db.update(bulkItems).set({ status: "processing", claimedAt: new Date() })
        .where(and(inArray(bulkItems.id, candidates.map((c) => c.id)), eq(bulkItems.status, "pending"))).returning()
    : [];
  for (const it of pending) {
    await audit(user.id, "bulk.lookup", it.rollNo, { runId });
    try {
      const res = await createDraft(user, it.rollNo);
      if (!res.ok) await db.update(bulkItems).set({ status: "skipped", message: res.error }).where(eq(bulkItems.id, it.id));
      else if (res.draftId == null) await db.update(bulkItems).set({ status: "no_matches" }).where(eq(bulkItems.id, it.id));
      else await db.update(bulkItems).set({ status: "drafted", draftId: res.draftId }).where(eq(bulkItems.id, it.id));
    } catch (e) {
      await db.update(bulkItems).set({ status: "error", message: e instanceof Error ? e.message : "error" }).where(eq(bulkItems.id, it.id));
    }
  }
  const items = await db.select().from(bulkItems).where(eq(bulkItems.runId, runId)).orderBy(asc(bulkItems.id));
  const done = items.every((i) => i.status !== "pending" && i.status !== "processing");
  if (done && run.status !== "done") await db.update(bulkRuns).set({ status: "done" }).where(eq(bulkRuns.id, runId));
  return { done, items };
}

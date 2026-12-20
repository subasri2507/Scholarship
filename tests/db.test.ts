process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";

/* eslint-disable @typescript-eslint/no-explicit-any */
let getDb: typeof import("../lib/db").getDb;
let S: typeof import("../lib/schema");
let svc: typeof import("../lib/service");
let th: typeof import("../lib/throttle");
let scholarshipInput: typeof import("../lib/scholarship-input").scholarshipInput;
let isRealDate: typeof import("../lib/scholarship-input").isRealDate;
let safeNext: typeof import("../lib/url").safeNext;
type U = import("../lib/auth").SessionUser;

const admin = { id: 1, role: "admin", department: null, email: "a", name: "A" } as U;
const ece = { id: 2, role: "management", department: "ECE", email: "m", name: "M" } as U;
const base = { course: "B.E", state: "Tamil Nadu", emailConsent: true, year: 3, marks: 90, incomeBand: "lt1" };

before(async () => {
  ({ getDb } = await import("../lib/db"));
  S = await import("../lib/schema");
  svc = await import("../lib/service");
  th = await import("../lib/throttle");
  ({ scholarshipInput, isRealDate } = await import("../lib/scholarship-input"));
  ({ safeNext } = await import("../lib/url"));
  const db = await getDb();
  await db.insert(S.students).values([
    { ...base, rollNo: "T-CSE-1", name: "Cse One", email: "c1@x.test", branch: "CSE" },
    { ...base, rollNo: "T-CSE-2", name: "Cse Two", email: "c2@x.test", branch: "CSE" },
  ]);
  const [sch] = await db.insert(S.scholarships).values({ track: "A", name: "Merit", status: "published", deadline: "2099-01-01", amount: "1" }).returning();
  await db.insert(S.eligibilityRules).values({ scholarshipId: sch.id });
});

test("KAN-5: department-scoped user cannot send another department's draft or change its application", async () => {
  const d = await svc.createDraft(admin, "T-CSE-1");
  assert.ok(d.ok && d.draftId);
  assert.equal((await svc.approveAndSend(ece, d.draftId!)).ok, false);
  const db = await getDb();
  const [row] = await db.select().from(S.emailDrafts);
  assert.equal(row.status, "pending"); // untouched
  const [a] = await db.insert(S.applications).values({ rollNo: "T-CSE-1", scholarshipId: 1 }).returning();
  await assert.rejects(svc.setApplicationStatus(ece, a.id, "approved", ""));
});

test("KAN-7: invalid status and id are rejected on the server", async () => {
  await assert.rejects(svc.setApplicationStatus(admin, 1, "<script>", ""));
  await assert.rejects(svc.setApplicationStatus(admin, Number.NaN, "approved", ""));
});

test("KAN-6: a failure after the email is delivered keeps email_items (no duplicate on next lookup)", async () => {
  const db = await getDb();
  const d = await svc.createDraft(admin, "T-CSE-2");
  assert.ok(d.ok && d.draftId);
  await db.execute(sql`DROP TABLE email_log`); // makes a post-send write fail
  const res = await svc.approveAndSend(admin, d.draftId!);
  assert.equal(res.ok, true);
  const items = await db.select().from(S.emailItems).where(sql`roll_no = 'T-CSE-2'`);
  assert.equal(items.length, 1);
  const again = await svc.findMatches(admin, "T-CSE-2");
  assert.ok(again.ok && again.matches.length === 0);
});

test("KAN-10/14: scholarship input validation", () => {
  const ok = { id: null, track: "A", name: "Valid name", seats: 5, deadline: "2027-03-01", applyLink: "https://a.b/c", minMarks: 50, maxIncomeLakh: 3, years: [2] };
  assert.ok(scholarshipInput.safeParse(ok).success);
  for (const bad of [
    { ...ok, seats: NaN }, { ...ok, track: "C" }, { ...ok, minMarks: -1 }, { ...ok, minMarks: 101 },
    { ...ok, deadline: "2027-02-31" }, { ...ok, deadline: "tomorrow" }, { ...ok, applyLink: "javascript:alert(1)" }, { ...ok, name: "ab" },
  ]) assert.equal(scholarshipInput.safeParse(bad).success, false, JSON.stringify(bad));
  assert.equal(isRealDate("2027-02-31"), false);
  assert.equal(isRealDate("2028-02-29"), true);
});

test("KAN-13: lockout is per (ip,email) and per ip, and clears on success", async () => {
  for (let i = 0; i < 5; i++) await th.recordFailure("1.1.1.1", "admin@college.test");
  assert.equal(await th.isLocked("1.1.1.1", "admin@college.test"), true);
  assert.equal(await th.isLocked("2.2.2.2", "admin@college.test"), false, "another IP can still sign in as admin");
  await th.clearFailures("1.1.1.1", "admin@college.test");
  assert.equal(await th.isLocked("1.1.1.1", "admin@college.test"), false);
  for (let i = 0; i < 20; i++) await th.recordFailure("3.3.3.3", `x${i}@y.test`);
  assert.equal(await th.isLocked("3.3.3.3", "new@y.test"), true, "one IP spraying many emails is blocked");
});

test("KAN-12: stale 'processing' claims are re-queued, fresh claims are left alone", async () => {
  const db = await getDb();
  const [run] = await db.insert(S.bulkRuns).values({ createdBy: 1 }).returning();
  const old = new Date(Date.now() - svc.CLAIM_TIMEOUT_MS - 60_000);
  await db.insert(S.bulkItems).values([
    { runId: run.id, rollNo: "T-CSE-1", status: "processing", claimedAt: old },
    { runId: run.id, rollNo: "T-NOPE", status: "processing", claimedAt: new Date() },
  ]);
  const r = await svc.stepBulk(admin, run.id);
  const byRoll = Object.fromEntries(r.items.map((i) => [i.rollNo, i.status]));
  assert.notEqual(byRoll["T-CSE-1"], "processing");
  assert.notEqual(byRoll["T-CSE-1"], "pending");
  assert.equal(byRoll["T-NOPE"], "processing");
  assert.equal(r.done, false);
});

test("KAN-15: only same-site relative redirect targets are accepted", () => {
  assert.equal(safeNext("/queue?all=1", "/x"), "/queue?all=1");
  for (const bad of ["https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)", "", null, "queue", "/a b"]) {
    assert.equal(safeNext(bad as string, "/x"), "/x", String(bad));
  }
});

test("done", () => { setTimeout(() => process.exit(process.exitCode ?? 0), 100).unref?.(); });

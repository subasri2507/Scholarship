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
  for (let i = 0; i < th.LIMITS.perIp; i++) await th.recordFailure("3.3.3.3", `x${i}@y.test`);
  assert.equal(await th.isLocked("3.3.3.3", "new@y.test"), true, "one IP spraying many emails is blocked");
  assert.equal(await th.isLocked(null, "new@y.test"), false, "no trusted IP: IP rules are skipped, not shared in one bucket");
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

test("KAN-20: distributed guessing against one account is slowed down, not locked", async () => {
  for (let i = 0; i < th.LIMITS.accountFreeFailures; i++) await th.recordFailure(`9.9.9.${i}`, "victim@college.test");
  assert.ok((await th.accountDelayMs("victim@college.test")) > 0);
  assert.equal(await th.accountDelayMs("someone-else@college.test"), 0);
  for (let i = 0; i < 9; i++) assert.equal(await th.isLocked(`9.9.9.${i}`, "victim@college.test"), false, "slowed, but each IP is not locked out");
});

test("KAN-23: a processing item with NULL claimed_at is re-queued", async () => {
  const db = await getDb();
  const [run] = await db.insert(S.bulkRuns).values({ createdBy: 1 }).returning();
  await db.insert(S.bulkItems).values({ runId: run.id, rollNo: "T-CSE-1", status: "processing", claimedAt: null });
  const r = await svc.stepBulk(admin, run.id);
  assert.notEqual(r.items[0].status, "processing");
  assert.equal(r.done, true);
});

test("KAN-18/19/21: import merges instead of wiping, protects consent, and batches", async () => {
  const db = await getDb();
  const { mapRows, parseCsv } = await import("../lib/student-import");
  const { planImport, writePlan } = await import("../lib/student-import-apply");
  await db.insert(S.students).values([
    { ...base, rollNo: "IMP-1", name: "Old One", email: "o1@x.test", branch: "CSE", category: "BC", gender: "Female", state: "Kerala", disability: true, minority: true, emailConsent: true, consentAt: new Date("2025-01-01"), consentSource: "form" },
    { ...base, rollNo: "IMP-2", name: "Old Two", email: "o2@x.test", branch: "CSE", emailConsent: false, optedOut: true },
  ]);
  // File with only required columns: must not wipe marks/category/gender/flags (KAN-18)
  let p = mapRows(parseCsv("roll no,name,email,course,branch,year\nimp-1,New One,n1@x.test,B.E,ECE,4\nimp-2,New Two,n2@x.test,B.E,ECE,4\n"));
  await writePlan(await planImport(p.rows, { allConsent: false, source: "a.csv" }));
  let [s1] = await db.select().from(S.students).where(sql`roll_no = 'IMP-1'`);
  assert.deepEqual([s1.name, s1.branch, s1.year, s1.marks, s1.category, s1.gender, s1.state, s1.disability, s1.minority], ["New One", "ECE", 4, 90, "BC", "Female", "Kerala", true, true]);
  // Bulk consent box must not flip existing no-consent students; explicit "no" wins; consentAt is preserved (KAN-19)
  p = mapRows(parseCsv("roll no,name,email,course,branch,year,consent\nIMP-1,New One,n1@x.test,B.E,ECE,4,no\nIMP-2,New Two,n2@x.test,B.E,ECE,4,\nIMP-3,Fresh,f@x.test,B.E,ECE,1,\nIMP-4,Declined,d@x.test,B.E,ECE,1,no\n"));
  const plan = await planImport(p.rows, { allConsent: true, source: "b.csv" });
  await writePlan(plan);
  const all = Object.fromEntries((await db.select().from(S.students)).map((s) => [s.rollNo, s]));
  assert.equal(all["IMP-1"].emailConsent, false, "explicit no applied");
  assert.equal(all["IMP-1"].consentAt?.toISOString().slice(0, 10), "2025-01-01", "consent timestamp kept");
  assert.equal(all["IMP-2"].emailConsent, false, "existing no-consent not flipped by bulk box");
  assert.equal(all["IMP-2"].optedOut, true, "opt-out preserved");
  assert.equal(all["IMP-3"].emailConsent, true, "new student with no value gets bulk consent");
  assert.match(all["IMP-3"].consentSource ?? "", /bulk assertion/);
  assert.equal(all["IMP-4"].emailConsent, false, "new student with explicit no stays no");
  assert.ok(plan.consentChanges.some((c) => c.rollNo === "IMP-1" && c.to === false));
  // Large file: multi-row batches in one transaction (KAN-21)
  const lines = ["roll no,name,email,course,branch,year"];
  for (let i = 0; i < 1200; i++) lines.push(`BIG-${i},Student ${i},s${i}@x.test,B.E,CSE,2`);
  const big = mapRows(parseCsv(lines.join("\n")));
  const bp = await planImport(big.rows, { allConsent: false, source: "big.csv" });
  assert.equal(bp.inserted, 1200);
  await writePlan(bp);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(S.students).where(sql`roll_no like 'BIG-%'`);
  assert.equal(n, 1200);
});

test("KAN-25: status email goes to the review queue, not straight out, when auto-send is off", async () => {
  const db = await getDb();
  const [sch] = await db.select().from(S.scholarships).limit(1);
  const [a] = await db.select().from(S.applications).where(sql`roll_no = 'T-CSE-1'`);
  assert.ok(sch && a);
  await svc.setApplicationStatus(admin, a.id, "approved", "Congratulations");
  const drafts = await db.select().from(S.emailDrafts).where(sql`roll_no = 'T-CSE-1' and kind = 'status'`);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].status, "pending");
});

test("KAN-31: bulk runs are capped per user per day", async () => {
  const u = { id: 77, role: "staff", department: null, email: "s", name: "S" } as U;
  for (let i = 0; i < svc.BULK_LIMITS.runsPerDay; i++) await svc.startBulk(u, ["T-CSE-1"]);
  await assert.rejects(svc.startBulk(u, ["T-CSE-1"]), /limit/);
  const big = { id: 78, role: "staff", department: null, email: "s2", name: "S2" } as U;
  const rolls = (n: number, o: number) => Array.from({ length: n }, (_, i) => `R${i + o}`);
  await svc.startBulk(big, rolls(2000, 1000)); await svc.startBulk(big, rolls(2000, 4000));
  await assert.rejects(svc.startBulk(big, rolls(2000, 7000)), /limit/);
});

test("done", () => { setTimeout(() => process.exit(process.exitCode ?? 0), 100).unref?.(); });

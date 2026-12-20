"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { applications, auditLog, eligibilityRules, emailDrafts, scholarships, students } from "@/lib/schema";
import { login, logout, requireUser } from "@/lib/auth";
import { approveAndSend, canAccessStudent, createDraft, setApplicationStatus, startBulk } from "@/lib/service";
import { validRoll } from "@/lib/matching";
import { audit, esc, optOutToken, setSetting } from "@/lib/util";
import { runCrawl } from "@/lib/crawl";
import { z } from "zod";
import { safeHttpUrl } from "@/lib/url";

export async function loginAction(fd: FormData) {
  const ok = await login(String(fd.get("email") ?? ""), String(fd.get("password") ?? ""));
  redirect(ok ? "/lookup" : "/login?error=1");
}
export async function logoutAction() { await logout(); redirect("/login"); }

const LOOKUPS_PER_MINUTE = 30;
async function rateLimit(userId: number) {
  const db = await getDb();
  const since = new Date(Date.now() - 60_000);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(auditLog)
    .where(and(eq(auditLog.userId, userId), eq(auditLog.action, "lookup"), gte(auditLog.timestamp, since)));
  if (n >= LOOKUPS_PER_MINUTE) throw new Error("Lookup rate limit reached. Try again in a minute.");
}

export async function lookupAction(fd: FormData) {
  const user = await requireUser();
  const roll = String(fd.get("rollNo") ?? "").trim();
  if (!validRoll(roll)) redirect("/lookup?error=format");
  await rateLimit(user.id);
  await audit(user.id, "lookup", roll);
  const db = await getDb();
  const [s] = await db.select().from(students).where(eq(students.rollNo, roll));
  if (!s || !canAccessStudent(user, s)) redirect("/lookup?error=notfound");
  const res = await createDraft(user, roll);
  if (!res.ok) redirect(`/student/${encodeURIComponent(roll)}?error=${encodeURIComponent(res.error)}`);
  redirect(`/student/${encodeURIComponent(roll)}`);
}

export async function bulkAction(fd: FormData) {
  const user = await requireUser();
  const file = fd.get("csv") as File | null;
  if (!file || file.size === 0) redirect("/lookup?error=csv");
  const text = await file!.text();
  const rolls = text.split(/\r?\n/).map((l) => l.split(",")[0].replace(/^"|"$/g, "").trim())
    .filter((r) => r && r.toLowerCase() !== "roll_no" && r.toLowerCase() !== "rollno" && validRoll(r));
  if (!rolls.length) redirect("/lookup?error=csv");
  const id = await startBulk(user, rolls);
  redirect(`/bulk/${id}`);
}

export async function draftAction(fd: FormData) {
  const user = await requireUser();
  const id = Number(fd.get("id"));
  const op = String(fd.get("op"));
  const db = await getDb();
  const [d] = await db.select().from(emailDrafts).where(eq(emailDrafts.id, id));
  if (!d) return;
  const [s] = await db.select().from(students).where(eq(students.rollNo, d.rollNo));
  if (s && !canAccessStudent(user, s)) throw new Error("Forbidden");
  if (op === "reject") {
    await db.update(emailDrafts).set({ status: "rejected" }).where(and(eq(emailDrafts.id, id), eq(emailDrafts.status, "pending")));
    await audit(user.id, "draft.reject", d.rollNo, { id });
  } else {
    if (op === "save" || op === "approve") {
      const body = fd.get("body");
      if (typeof body === "string" && body.trim() && body !== d.bodyText) {
        const html = `<div style="font-family:Arial,sans-serif;max-width:640px">${esc(body).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("")}</div>`;
        await db.update(emailDrafts).set({ bodyText: body, bodyHtml: html }).where(and(eq(emailDrafts.id, id), eq(emailDrafts.status, "pending")));
        await audit(user.id, "draft.edit", d.rollNo, { id });
      }
    }
    if (op === "approve") await approveAndSend(user, id);
  }
  revalidatePath("/queue");
  redirect(String(fd.get("next") || "/queue"));
}

export async function bulkApproveAction(fd: FormData) {
  const user = await requireUser();
  const ids = fd.getAll("id").map(Number);
  for (const id of ids) await approveAndSend(user, id);
  revalidatePath("/queue");
  redirect("/queue");
}

const list = (v: FormDataEntryValue | null) => String(v ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const num = (v: FormDataEntryValue | null) => (String(v ?? "").trim() === "" ? null : Number(v));

const optNum = (min: number, max: number) => z.number().finite().min(min).max(max).nullable();
const optUrl = z.string().nullable().refine((u) => u === null || safeHttpUrl(u) !== null, "Links must start with http:// or https://");
const scholarshipInput = z.object({
  id: z.number().int().positive().nullable(),
  track: z.enum(["A", "B"]),
  name: z.string().trim().min(3, "Name is required").max(200),
  seats: optNum(0, 100000),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Last date must be a valid date").refine((d) => !Number.isNaN(Date.parse(d)), "Invalid date").nullable(),
  applyLink: optUrl,
  minMarks: optNum(0, 100),
  maxIncomeLakh: optNum(0, 10000),
  years: z.array(z.number().int().min(1).max(8)),
});

export async function saveScholarship(fd: FormData) {
  const user = await requireUser();
  const id = num(fd.get("id"));
  const [existing] = id ? await (await getDb()).select().from(scholarships).where(eq(scholarships.id, id)) : [];
  const parsed = scholarshipInput.safeParse({
    id, track: existing?.track ?? String(fd.get("track") || "A"), name: String(fd.get("name") ?? ""),
    seats: num(fd.get("seats")), deadline: String(fd.get("deadline") || "") || null,
    applyLink: String(fd.get("applyLink") || "").trim() || null,
    minMarks: num(fd.get("minMarks")), maxIncomeLakh: num(fd.get("maxIncomeLakh")),
    years: list(fd.get("years")).map(Number),
  });
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "));
  const track = parsed.data.track;
  if (track === "A" && user.role === "staff") throw new Error("Only management can manage college scholarships.");
  const db = await getDb();
  const incomeLakh = num(fd.get("maxIncomeLakh"));
  const values = {
    name: String(fd.get("name") ?? "").trim(), provider: String(fd.get("provider") ?? "").trim(),
    amount: String(fd.get("amount") ?? "").trim(), seats: num(fd.get("seats")),
    deadline: String(fd.get("deadline") || "") || null,
    applyLink: parsed.data.applyLink,
    applyInstructions: String(fd.get("applyInstructions") || "") || null,
    documents: list(fd.get("documents")),
    applyMode: track === "A" ? "college" : "external",
  };
  if (!values.name) throw new Error("Name is required.");
  const rule = {
    minMarks: num(fd.get("minMarks")), maxIncome: incomeLakh == null ? null : Math.round(incomeLakh * 100000),
    categories: list(fd.get("categories")), courses: list(fd.get("courses")),
    years: parsed.data.years,
    states: list(fd.get("states")), gender: String(fd.get("gender") || "") || null,
    minorityOnly: fd.get("minorityOnly") === "on", disabilityOnly: fd.get("disabilityOnly") === "on",
    notes: String(fd.get("notes") || "") || null,
  };
  let sid = id;
  if (id) {
    const reopen = existing?.status === "published" ? { status: track === "B" ? "needs_review" : "draft" } : {};
    await db.update(scholarships).set({ ...values, ...reopen }).where(eq(scholarships.id, id));
  } else {
    const [row] = await db.insert(scholarships).values({ ...values, track, status: "draft", createdBy: user.id }).returning();
    sid = row.id;
  }
  await db.insert(eligibilityRules).values({ scholarshipId: sid!, ...rule })
    .onConflictDoUpdate({ target: eligibilityRules.scholarshipId, set: rule });
  await audit(user.id, id ? "scholarship.update" : "scholarship.create", String(sid));
  revalidatePath("/scholarships");
  redirect(`/scholarships/${sid}`);
}

export async function scholarshipStatus(fd: FormData) {
  const user = await requireUser();
  const id = Number(fd.get("id")); const status = String(fd.get("status"));
  if (!["draft", "published", "closed"].includes(status)) throw new Error("Bad status");
  const db = await getDb();
  const [s] = await db.select().from(scholarships).where(eq(scholarships.id, id));
  if (!s) return;
  if (s.track === "A" && user.role === "staff") throw new Error("Only management can publish college scholarships.");
  if (status === "published" && (!s.deadline || (s.track === "B" && !s.applyLink))) {
    redirect(`/scholarships/${id}?error=${encodeURIComponent("A deadline (and an apply link for external scholarships) is required before publishing.")}`);
  }
  await db.update(scholarships).set({
    status, ...(status === "published" ? { verifiedBy: user.id, verifiedAt: new Date() } : {}),
  }).where(eq(scholarships.id, id));
  await audit(user.id, `scholarship.${status}`, String(id));
  revalidatePath("/scholarships"); revalidatePath("/review");
  redirect(String(fd.get("next") || `/scholarships/${id}`));
}

export async function recordApplication(fd: FormData) {
  const user = await requireUser();
  const roll = String(fd.get("rollNo")); const sid = Number(fd.get("scholarshipId"));
  const db = await getDb();
  const [s] = await db.select().from(students).where(eq(students.rollNo, roll));
  if (!s || !canAccessStudent(user, s)) throw new Error("Forbidden");
  await db.insert(applications).values({ rollNo: roll, scholarshipId: sid }).onConflictDoNothing();
  await audit(user.id, "application.record", roll, { sid });
  revalidatePath("/applications");
  redirect(`/student/${encodeURIComponent(roll)}`);
}

export async function applicationStatusAction(fd: FormData) {
  const user = await requireUser(["management"]);
  await setApplicationStatus(user, Number(fd.get("id")), String(fd.get("status")), String(fd.get("remarks") ?? ""));
  revalidatePath("/applications");
}

export async function saveSettings(fd: FormData) {
  const user = await requireUser(["admin"]);
  await setSetting("autoSend", fd.get("autoSend") === "on");
  await setSetting("searchQueries", list(fd.get("queries")));
  await setSetting("trustedDomains", list(fd.get("domains")));
  await audit(user.id, "settings.save");
  revalidatePath("/settings");
}

export async function crawlNowAction() {
  const user = await requireUser(["admin"]);
  await runCrawl();
  await audit(user.id, "crawl.manual");
  revalidatePath("/dashboard");
  redirect("/dashboard");
}

export async function optOutAction(fd: FormData) {
  const roll = String(fd.get("r")); const token = String(fd.get("t"));
  if (token !== optOutToken(roll)) redirect("/optout?bad=1");
  const db = await getDb();
  await db.update(students).set({ optedOut: true }).where(eq(students.rollNo, roll));
  await db.update(emailDrafts).set({ status: "rejected" }).where(and(eq(emailDrafts.rollNo, roll), eq(emailDrafts.status, "pending")));
  await audit(null, "student.optout", roll);
  redirect("/optout?done=1");
}

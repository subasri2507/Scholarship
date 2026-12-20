import { getDb } from "../lib/db";
import { users, students, scholarships, eligibilityRules } from "../lib/schema";
import { hashPassword } from "../lib/auth-hash";
import { todayIn } from "../lib/util";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

async function main() {
  // KAN-16: demo accounts must never be created in a real database by accident.
  const remote = process.env.NODE_ENV === "production" || !!process.env.DATABASE_URL;
  if (remote && !process.argv.includes("--force")) {
    console.error("Refusing to seed: DATABASE_URL is set or NODE_ENV=production. This script creates demo users. Re-run with --force only if you really mean it, and set SEED_PASSWORD.");
    process.exit(1);
  }
  if (remote && !process.env.SEED_PASSWORD) {
    console.error("SEED_PASSWORD is required when seeding a non-local database.");
    process.exit(1);
  }
  const db = await getDb();
  const generated = !process.env.SEED_PASSWORD;
  const pw = process.env.SEED_PASSWORD ?? randomBytes(9).toString("base64url");
  await db.insert(users).values([
    { email: "admin@college.test", name: "Admin", role: "admin", passwordHash: hashPassword(pw) },
    { email: "management@college.test", name: "Principal Office", role: "management", passwordHash: hashPassword(pw) },
    { email: "staff@college.test", name: "Scholarship Cell", role: "staff", passwordHash: hashPassword(pw) },
  ]).onConflictDoNothing();
  const base = { course: "B.E", state: "Tamil Nadu", emailConsent: true, consentAt: new Date() };
  await db.insert(students).values([
    { ...base, rollNo: "21CS001", name: "Anitha R", email: "anitha@students.test", branch: "CSE", year: 3, marks: 82, category: "BC", gender: "Female", incomeBand: "1to2.5", minority: false },
    { ...base, rollNo: "21CS002", name: "Karthik S", email: "karthik@students.test", branch: "CSE", year: 3, marks: 58, category: "OC", gender: "Male", incomeBand: "gt8" },
    { ...base, rollNo: "21EC001", name: "Fathima N", email: "fathima@students.test", branch: "ECE", year: 2, marks: 74, category: "MBC", gender: "Female", incomeBand: "lt1", minority: true },
    { ...base, rollNo: "21ME001", name: "No Consent", email: "nc@students.test", branch: "MECH", year: 2, marks: 90, category: "SC", gender: "Male", incomeBand: "lt1", emailConsent: false },
  ]).onConflictDoNothing();
  const [{ n }] = (await db.select().from(scholarships)).length ? [{ n: 1 }] : [{ n: 0 }];
  if (!n) {
    // Dates are calendar dates in the college timezone (see KAN-9).
    const d = (days: number) => {
      const t = new Date(todayIn(process.env.APP_TIMEZONE ?? "Asia/Kolkata") + "T00:00:00Z");
      t.setUTCDate(t.getUTCDate() + days);
      return t.toISOString().slice(0, 10);
    };
    const add = async (s: Partial<typeof scholarships.$inferInsert>, r: Partial<typeof eligibilityRules.$inferInsert>) => {
      const [row] = await db.insert(scholarships).values({ track: "A", name: "x", status: "published", ...s }).returning();
      await db.insert(eligibilityRules).values({ scholarshipId: row.id, ...r });
    };
    await add({ name: "Founder's Merit Scholarship", provider: "College Management", amount: "Rs 25,000 per year", seats: 20, deadline: d(30), applyMode: "college",
      applyInstructions: "Submit the form at the scholarship office. Management approval is required.", documents: ["Mark sheet", "Fee receipt"] }, { minMarks: 75 });
    await add({ name: "Means-cum-Merit Fee Waiver", provider: "College Management", amount: "50% tuition waiver", deadline: d(14), applyMode: "college",
      applyInstructions: "Apply at the college office with income certificate.", documents: ["Income certificate"] }, { maxIncome: 250000, minMarks: 60 });
    await add({ track: "B", name: "Post Matric Scholarship for Minorities", provider: "Ministry of Minority Affairs", amount: "Up to Rs 30,000", deadline: d(45),
      applyMode: "external", applyLink: "https://scholarships.gov.in", sourceUrl: "https://scholarships.gov.in", documents: ["Aadhaar", "Income certificate", "Mark sheet"] },
      { minorityOnly: true, maxIncome: 250000 });
  }
  if (generated) {
    // Written to a git-ignored file instead of being printed to the console or logs.
    mkdirSync(".data", { recursive: true });
    writeFileSync(".data/seed-credentials.txt", `Demo logins (admin@, management@, staff@college.test)\nPassword: ${pw}\n`);
    console.log("Seeded demo users. Generated password saved to .data/seed-credentials.txt");
  } else console.log("Seeded demo users with the password from SEED_PASSWORD.");
  process.exit(0);
}
main();

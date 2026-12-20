// Usage: PASSWORD=... npx tsx scripts/create-user.ts email role [department]
import { getDb } from "../lib/db";
import { users } from "../lib/schema";
import { hashPassword } from "../lib/auth-hash";

(async () => {
  const [email, role, department] = process.argv.slice(2);
  const password = process.env.PASSWORD;
  if (!email || !["admin", "management", "staff"].includes(role) || !password || password.length < 12) {
    console.error("Usage: PASSWORD=<12+ chars> tsx scripts/create-user.ts <email> <admin|management|staff> [department]");
    process.exit(1);
  }
  const db = await getDb();
  await db.insert(users).values({ email: email.toLowerCase(), role, department: department ?? null, passwordHash: hashPassword(password) })
    .onConflictDoNothing();
  console.log(`User ${email} (${role}) created if it did not already exist.`);
  process.exit(0);
})();

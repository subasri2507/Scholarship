import { desc, eq, ilike, or } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { auditLog, users } from "@/lib/schema";
import { Page } from "@/app/ui";

export default async function Audit({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireUser(["admin"]);
  const { q } = await searchParams;
  const db = await getDb();
  const rows = await db.select({ l: auditLog, u: users.email }).from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.userId))
    .where(q ? or(ilike(auditLog.action, `%${q}%`), ilike(auditLog.subject, `%${q}%`), ilike(users.email, `%${q}%`)) : undefined)
    .orderBy(desc(auditLog.id)).limit(300);
  return (
    <Page title="Audit log">
      <form className="flex gap-2"><input className="input max-w-xs" name="q" defaultValue={q} placeholder="Search user, action or roll no" /><button className="btn">Search</button></form>
      <div className="card"><table className="tbl"><thead><tr><th>Time</th><th>User</th><th>Action</th><th>Subject</th></tr></thead><tbody>
        {rows.map(({ l, u }) => <tr key={l.id}><td>{l.timestamp.toLocaleString("en-IN")}</td><td>{u ?? "system"}</td><td>{l.action}</td><td>{l.subject}</td></tr>)}
      </tbody></table></div>
    </Page>
  );
}

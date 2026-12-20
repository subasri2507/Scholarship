import Link from "next/link";
import { desc, eq, inArray } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { emailDrafts, students } from "@/lib/schema";
import { canAccessStudent } from "@/lib/service";
import { bulkApproveAction } from "@/app/actions";
import { Badge, Page, fmt } from "@/app/ui";

export default async function Queue({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const user = await requireUser();
  const { all } = await searchParams;
  const db = await getDb();
  const rows = await db.select({ d: emailDrafts, s: students }).from(emailDrafts)
    .innerJoin(students, eq(students.rollNo, emailDrafts.rollNo))
    .where(all ? inArray(emailDrafts.status, ["pending", "approved", "sent", "rejected", "failed"]) : eq(emailDrafts.status, "pending"))
    .orderBy(desc(emailDrafts.id)).limit(200);
  const visible = rows.filter((r) => canAccessStudent(user, r.s));
  const pending = visible.filter((r) => r.d.status === "pending");
  return (
    <Page title={all ? "All emails" : "Email queue"} actions={<Link className="btn-ghost" href={all ? "/queue" : "/queue?all=1"}>{all ? "Pending only" : "Show all"}</Link>}>
      <form action={bulkApproveAction} className="card space-y-2">
        <table className="tbl"><thead><tr><th></th><th>Student</th><th>Kind</th><th>Subject</th><th>Created</th><th>Status</th><th></th></tr></thead><tbody>
          {visible.map(({ d, s }) => (
            <tr key={d.id}>
              <td>{d.status === "pending" && <input type="checkbox" name="id" value={d.id} />}</td>
              <td>{s.name}<div className="text-xs text-slate-500">{s.rollNo}</div></td><td>{d.kind}</td><td>{d.subject}{d.error && <div className="text-xs text-rose-600">{d.error}</div>}</td>
              <td>{fmt(d.createdAt)}</td><td><Badge v={d.status} /></td>
              <td><Link className="text-indigo-700" href={`/student/${encodeURIComponent(s.rollNo)}`}>Open</Link></td>
            </tr>
          ))}
          {!visible.length && <tr><td colSpan={7} className="text-slate-400">Nothing here.</td></tr>}
        </tbody></table>
        {pending.length > 0 && <button className="btn">Approve and send selected</button>}
      </form>
    </Page>
  );
}

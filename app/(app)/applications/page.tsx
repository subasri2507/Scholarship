import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { applications, scholarships, students } from "@/lib/schema";
import { applicationStatusAction } from "@/app/actions";
import { APPLICATION_STATUSES, canAccessStudent } from "@/lib/service";
import { Badge, Page, fmt } from "@/app/ui";

const STATUSES = [...APPLICATION_STATUSES];

export default async function Applications({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const user = await requireUser();
  if (user.role === "staff") return <Page title="Not allowed"><p>Management only.</p></Page>;
  const { status } = await searchParams;
  const db = await getDb();
  let rows = await db.select({ a: applications, s: scholarships, st: students }).from(applications)
    .innerJoin(scholarships, eq(scholarships.id, applications.scholarshipId))
    .innerJoin(students, eq(students.rollNo, applications.rollNo)).orderBy(desc(applications.id));
  rows = rows.filter((r) => canAccessStudent(user, r.st));
  if (status) rows = rows.filter((r) => r.a.status === status);
  return (
    <Page title="Applications (management queue)">
      <p className="text-sm text-slate-500">Filter: <Link className="text-indigo-700" href="/applications">all</Link>{STATUSES.map((s) => <span key={s}> · <Link className="text-indigo-700" href={`?status=${s}`}>{s.replace(/_/g, " ")}</Link></span>)}</p>
      {rows.map(({ a, s, st }) => (
        <form key={a.id} action={applicationStatusAction} className="card flex flex-wrap items-end gap-3">
          <input type="hidden" name="id" value={a.id} />
          <div className="min-w-48 flex-1"><div className="font-medium">{s.name}</div>
            <div className="text-xs text-slate-500">{st.name} ({st.rollNo}) · applied {fmt(a.submittedAt)}</div></div>
          <Badge v={a.status} />
          <div><label className="label">Status</label><select name="status" defaultValue={a.status} className="input">{STATUSES.map((x) => <option key={x} value={x}>{x.replace(/_/g, " ")}</option>)}</select></div>
          <div className="min-w-48 flex-1"><label className="label">Remarks</label><input className="input" name="remarks" defaultValue={a.remarks ?? ""} /></div>
          <button className="btn">Update and notify</button>
        </form>
      ))}
      {!rows.length && <p className="text-sm text-slate-400">No applications.</p>}
    </Page>
  );
}

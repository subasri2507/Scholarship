import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { applications, emailDrafts, scholarships, students } from "@/lib/schema";
import { canAccessStudent, findMatches } from "@/lib/service";
import { INCOME_BANDS } from "@/lib/matching";
import { audit } from "@/lib/util";
import { normRoll } from "@/lib/student-import";
import { draftAction, recordApplication } from "@/app/actions";
import { Badge, Page, fmt } from "@/app/ui";

export default async function StudentPage({ params, searchParams }: { params: Promise<{ rollNo: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { rollNo: raw } = await params;
  const rollNo = normRoll(decodeURIComponent(raw));
  const { error } = await searchParams;
  const db = await getDb();
  const [s] = await db.select().from(students).where(eq(students.rollNo, rollNo));
  if (!s || !canAccessStudent(user, s)) return <Page title="Student not found"><Link href="/lookup" className="btn-ghost">Back</Link></Page>;
  await audit(user.id, "student.view", rollNo);

  const [draft] = await db.select().from(emailDrafts)
    .where(and(eq(emailDrafts.rollNo, rollNo), eq(emailDrafts.status, "pending"))).orderBy(desc(emailDrafts.id)).limit(1);
  const res = await findMatches(user, rollNo);
  const matches = res.ok ? res.matches : [];
  const apps = await db.select({ a: applications, s: scholarships }).from(applications)
    .innerJoin(scholarships, eq(scholarships.id, applications.scholarshipId)).where(eq(applications.rollNo, rollNo));
  const sent = await db.select().from(emailDrafts).where(and(eq(emailDrafts.rollNo, rollNo), eq(emailDrafts.status, "sent"))).orderBy(desc(emailDrafts.id));

  return (
    <Page title={`${s.name} (${s.rollNo})`} actions={<Link href="/lookup" className="btn-ghost">New lookup</Link>}>
      {(error || (!res.ok)) && <p className="rounded bg-rose-50 p-2 text-sm text-rose-700">{error ?? (res.ok ? "" : res.error)}</p>}
      <div className="card grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
        <div><span className="label">Course</span>{s.course} - {s.branch}</div>
        <div><span className="label">Year</span>{s.year}</div>
        <div><span className="label">Marks</span>{s.marks ?? "-"}%</div>
        <div><span className="label">Income band</span>{s.incomeBand ? INCOME_BANDS[s.incomeBand]?.label : "-"}</div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card space-y-3">
          <h2 className="font-medium">Matched scholarships ({matches.length})</h2>
          {(["A", "B"] as const).map((t) => (
            <div key={t}>
              <h3 className="text-xs font-semibold uppercase text-slate-500">{t === "A" ? "Track A: college (approval required)" : "Track B: external"}</h3>
              {matches.filter((m) => m.s.track === t).map(({ s: sc }) => (
                <div key={sc.id} className="mt-1 flex items-center justify-between gap-2 rounded border border-slate-100 p-2 text-sm">
                  <div><Link className="font-medium text-indigo-700" href={`/scholarships/${sc.id}`}>{sc.name}</Link><div className="text-xs text-slate-500">{sc.amount} · last date {fmt(sc.deadline)}</div></div>
                  <form action={recordApplication}><input type="hidden" name="rollNo" value={rollNo} /><input type="hidden" name="scholarshipId" value={sc.id} /><button className="btn-ghost" title="Student told us they applied">Mark applied</button></form>
                </div>
              ))}
              {!matches.some((m) => m.s.track === t) && <p className="text-xs text-slate-400">None</p>}
            </div>
          ))}
        </section>

        <section className="card space-y-2">
          <h2 className="font-medium">Draft email</h2>
          {draft ? (
            <form action={draftAction} className="space-y-2">
              <input type="hidden" name="id" value={draft.id} />
              <input type="hidden" name="next" value={`/student/${encodeURIComponent(rollNo)}`} />
              <p className="text-sm"><b>To:</b> {s.email}<br /><b>Subject:</b> {draft.subject}</p>
              <textarea name="body" defaultValue={draft.bodyText} rows={16} className="input font-mono text-xs" />
              <div className="flex gap-2">
                <button name="op" value="approve" className="btn">Approve and send</button>
                <button name="op" value="save" className="btn-ghost">Save edits</button>
                <button name="op" value="reject" className="btn-danger">Reject</button>
              </div>
            </form>
          ) : <p className="text-sm text-slate-500">{matches.length ? "No pending draft." : "No new matching scholarships to email."}</p>}
        </section>
      </div>

      <section className="card">
        <h2 className="mb-2 font-medium">Applications</h2>
        <table className="tbl"><tbody>
          {apps.map(({ a, s: sc }) => <tr key={a.id}><td>{sc.name}</td><td><Badge v={a.status} /></td><td>{a.remarks}</td></tr>)}
          {!apps.length && <tr><td className="text-slate-400">None recorded</td></tr>}
        </tbody></table>
        <h2 className="mb-2 mt-4 font-medium">Emails sent</h2>
        <ul className="text-sm">{sent.map((d) => <li key={d.id}>{fmt(d.createdAt)} - {d.subject}</li>)}{!sent.length && <li className="text-slate-400">None</li>}</ul>
      </section>
    </Page>
  );
}

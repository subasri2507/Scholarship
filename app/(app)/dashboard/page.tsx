import { desc, gte, sql, eq, and } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { applications, crawlRuns, emailDrafts, emailLog, scholarships } from "@/lib/schema";
import { crawlNowAction } from "@/app/actions";
import { Page, fmt } from "@/app/ui";
import { today } from "@/lib/util";

export default async function Dashboard() {
  await requireUser(["admin"]);
  const db = await getDb();
  const [sent] = await db.select({ n: sql<number>`count(*)::int` }).from(emailDrafts).where(eq(emailDrafts.status, "sent"));
  const [pending] = await db.select({ n: sql<number>`count(*)::int` }).from(emailDrafts).where(eq(emailDrafts.status, "pending"));
  const [failed] = await db.select({ n: sql<number>`count(*)::int` }).from(emailDrafts).where(eq(emailDrafts.status, "failed"));
  const [bounced] = await db.select({ n: sql<number>`count(*)::int` }).from(emailLog).where(sql`${emailLog.deliveryStatus} in ('bounced','complained')`);
  const [opened] = await db.select({ n: sql<number>`count(*)::int` }).from(emailLog).where(eq(emailLog.deliveryStatus, "opened"));
  const byStatus = await db.select({ status: applications.status, n: sql<number>`count(*)::int` }).from(applications).groupBy(applications.status);
  const upcoming = await db.select().from(scholarships)
    .where(and(eq(scholarships.status, "published"), gte(scholarships.deadline, today()))).orderBy(scholarships.deadline).limit(10);
  const runs = await db.select().from(crawlRuns).orderBy(desc(crawlRuns.id)).limit(5);
  const stat = (l: string, v: number) => <div className="card"><div className="text-2xl font-semibold">{v}</div><div className="text-xs text-slate-500">{l}</div></div>;
  return (
    <Page title="Dashboard" actions={<form action={crawlNowAction}><button className="btn-ghost">Run crawl now</button></form>}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {stat("Emails sent", sent.n)}{stat("Pending drafts", pending.n)}{stat("Failed", failed.n)}{stat("Bounced", bounced.n)}{stat("Opened", opened.n)}
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="card"><h2 className="mb-2 font-medium">Applications by status</h2>
          {byStatus.map((r) => <div key={r.status} className="flex justify-between text-sm"><span>{r.status.replace(/_/g, " ")}</span><b>{r.n}</b></div>)}
          {!byStatus.length && <p className="text-sm text-slate-400">None yet</p>}</div>
        <div className="card"><h2 className="mb-2 font-medium">Upcoming deadlines</h2>
          {upcoming.map((s) => <div key={s.id} className="flex justify-between text-sm"><span>{s.name}</span><b>{fmt(s.deadline)}</b></div>)}
          {!upcoming.length && <p className="text-sm text-slate-400">None</p>}</div>
        <div className="card"><h2 className="mb-2 font-medium">Crawler health</h2>
          {runs.map((r) => <div key={r.id} className="text-sm">{fmt(r.startedAt)} · {r.source} · found {r.itemsFound}, new {r.itemsNew}{Array.isArray(r.errors) && r.errors.length ? <span className="text-rose-600"> · {r.errors.length} error(s)</span> : null}</div>)}
          {!runs.length && <p className="text-sm text-slate-400">No runs yet</p>}</div>
      </div>
    </Page>
  );
}

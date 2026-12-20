import Link from "next/link";
import { eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { scholarships } from "@/lib/schema";
import { scholarshipStatus } from "@/app/actions";
import { Page, fmt } from "@/app/ui";

export default async function Review() {
  await requireUser();
  const db = await getDb();
  const rows = await db.select().from(scholarships).where(eq(scholarships.status, "needs_review"));
  return (
    <Page title="Review external scholarships (Track B)">
      <p className="text-sm text-slate-500">Items found by the daily crawl. Check the source, fix any fields, then publish. Only published items appear in emails.</p>
      {rows.map((s) => (
        <div key={s.id} className="card flex flex-wrap items-center justify-between gap-2">
          <div><Link className="font-medium text-indigo-700" href={`/scholarships/${s.id}`}>{s.name}</Link>
            <div className="text-xs text-slate-500">{s.provider} · {s.amount} · last date {fmt(s.deadline)}</div>
            {s.reviewNote && <div className="text-xs text-amber-700">⚠ {s.reviewNote}</div>}
            {s.sourceUrl && <a className="text-xs text-indigo-700 underline" href={s.sourceUrl} target="_blank">{s.sourceUrl}</a>}</div>
          <div className="flex gap-2">
            <Link className="btn-ghost" href={`/scholarships/${s.id}`}>Open and edit</Link>
            <form action={scholarshipStatus}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="status" value="closed" /><input type="hidden" name="next" value="/review" /><button className="btn-danger">Reject</button></form>
          </div>
        </div>
      ))}
      {!rows.length && <p className="text-sm text-slate-400">Nothing awaiting review.</p>}
    </Page>
  );
}

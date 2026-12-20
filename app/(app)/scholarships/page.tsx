import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { scholarships } from "@/lib/schema";
import { Badge, Page, fmt } from "@/app/ui";

export default async function List({ searchParams }: { searchParams: Promise<{ status?: string; track?: string }> }) {
  const user = await requireUser();
  const { status, track } = await searchParams;
  const db = await getDb();
  let rows = await db.select().from(scholarships).orderBy(desc(scholarships.id));
  if (status) rows = rows.filter((r) => r.status === status);
  if (track) rows = rows.filter((r) => r.track === track);
  const tab = (href: string, t: string) => <Link href={href} className="text-indigo-700">{t}</Link>;
  return (
    <Page title="Scholarships" actions={<div className="flex gap-2">
      {user.role !== "staff" && <Link className="btn" href="/scholarships/new?track=A">New college scholarship</Link>}
      <Link className="btn-ghost" href="/scholarships/new?track=B">Add external</Link></div>}>
      <p className="text-sm text-slate-500">Filter: {tab("/scholarships", "all")} · {tab("?track=A", "college")} · {tab("?track=B", "external")} · {tab("?status=published", "published")} · {tab("?status=draft", "draft")} · {tab("?status=closed", "closed")}</p>
      <div className="card"><table className="tbl"><thead><tr><th>Name</th><th>Track</th><th>Amount</th><th>Last date</th><th>Status</th></tr></thead><tbody>
        {rows.map((s) => <tr key={s.id}><td><Link className="text-indigo-700" href={`/scholarships/${s.id}`}>{s.name}</Link><div className="text-xs text-slate-500">{s.provider}</div></td><td>{s.track}</td><td>{s.amount}</td><td>{fmt(s.deadline)}</td><td><Badge v={s.status} /></td></tr>)}
        {!rows.length && <tr><td colSpan={5} className="text-slate-400">No scholarships.</td></tr>}
      </tbody></table></div>
    </Page>
  );
}

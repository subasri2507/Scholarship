import { eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { eligibilityRules, scholarships } from "@/lib/schema";
import { scholarshipStatus } from "@/app/actions";
import { Badge, Page, fmt } from "@/app/ui";
import { ScholarshipForm } from "@/app/scholarship-form";

export default async function Detail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { id } = await params; const { error } = await searchParams;
  const db = await getDb();
  const [s] = await db.select().from(scholarships).where(eq(scholarships.id, Number(id)));
  if (!s) return <Page title="Not found"><p>No such scholarship.</p></Page>;
  const [r] = await db.select().from(eligibilityRules).where(eq(eligibilityRules.scholarshipId, s.id));
  const canEdit = !(s.track === "A" && user.role === "staff");
  const btn = (status: string, label: string, cls = "btn-ghost") => (
    <form action={scholarshipStatus}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="status" value={status} /><button className={cls}>{label}</button></form>
  );
  return (
    <Page title={s.name} actions={<Badge v={s.status} />}>
      {error && <p className="rounded bg-rose-50 p-2 text-sm text-rose-700">{error}</p>}
      <p className="text-sm text-slate-500">Track {s.track}{s.sourceUrl && <> · source: <a className="text-indigo-700 underline" href={s.sourceUrl} target="_blank">{s.sourceUrl}</a></>}{s.fetchedAt && <> · fetched {fmt(s.fetchedAt)}</>}</p>
      {canEdit && <div className="flex gap-2">
        {s.status !== "published" && btn("published", s.status === "needs_review" ? "Verify and publish" : "Publish", "btn")}
        {s.status === "published" && btn("draft", "Unpublish")}
        {s.status !== "closed" && btn("closed", "Close", "btn-danger")}
      </div>}
      {canEdit ? <ScholarshipForm s={s} r={r} track={s.track} /> : <p className="text-sm">Only management can edit college scholarships.</p>}
    </Page>
  );
}

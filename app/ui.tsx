const tone: Record<string, string> = {
  published: "bg-emerald-100 text-emerald-800", sent: "bg-emerald-100 text-emerald-800", approved: "bg-emerald-100 text-emerald-800",
  pending: "bg-amber-100 text-amber-800", needs_review: "bg-amber-100 text-amber-800", under_review: "bg-amber-100 text-amber-800",
  applied: "bg-sky-100 text-sky-800", draft: "bg-slate-200 text-slate-700", closed: "bg-slate-200 text-slate-700",
  rejected: "bg-rose-100 text-rose-800", failed: "bg-rose-100 text-rose-800", more_info_needed: "bg-orange-100 text-orange-800",
};
export function Badge({ v }: { v: string }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${tone[v] ?? "bg-slate-100 text-slate-700"}`}>{v.replace(/_/g, " ")}</span>;
}
export function Page({ title, children, actions }: { title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3"><h1 className="text-xl font-semibold">{title}</h1>{actions}</div>
      {children}
    </div>
  );
}
export const fmt = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-";

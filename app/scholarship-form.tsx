import { saveScholarship } from "./actions";
import type { scholarships, eligibilityRules } from "@/lib/schema";

type S = typeof scholarships.$inferSelect;
type R = typeof eligibilityRules.$inferSelect;

export function ScholarshipForm({ s, r, track }: { s?: S; r?: R; track: string }) {
  const T = (name: string, label: string, def?: string | number | null, type = "text", req = false) => (
    <div><label className="label">{label}</label><input className="input" name={name} type={type} defaultValue={def ?? ""} required={req} /></div>
  );
  return (
    <form action={saveScholarship} className="card grid gap-3 md:grid-cols-2">
      {s && <input type="hidden" name="id" value={s.id} />}
      <input type="hidden" name="track" value={track} />
      {T("name", "Name", s?.name, "text", true)}
      {T("provider", "Provider", s?.provider)}
      {T("amount", "Amount (as shown to students)", s?.amount)}
      {T("seats", "Seats", s?.seats, "number")}
      {T("deadline", "Last date", s?.deadline, "date")}
      {T("applyLink", track === "A" ? "Portal link (optional)" : "Apply link", s?.applyLink, "url")}
      <div className="md:col-span-2"><label className="label">How to apply</label><textarea className="input" name="applyInstructions" rows={2} defaultValue={s?.applyInstructions ?? (track === "A" ? "Submit your application at the college scholarship office. Management approval is required." : "")} /></div>
      {T("documents", "Documents required (comma separated)", s?.documents.join(", "))}
      
      <h3 className="md:col-span-2 mt-2 text-sm font-semibold">Eligibility rules (blank = no restriction)</h3>
      {T("minMarks", "Minimum marks (%)", r?.minMarks, "number")}
      {T("maxIncomeLakh", "Maximum family income (lakh per year)", r?.maxIncome != null ? r.maxIncome / 100000 : null, "number")}
      {T("categories", "Categories (comma separated)", r?.categories.join(", "))}
      {T("courses", "Courses (comma separated)", r?.courses.join(", "))}
      {T("years", "Years (e.g. 2, 3)", r?.years.join(", "))}
      {T("states", "States (comma separated)", r?.states.join(", "))}
      <div><label className="label">Gender</label>
        <select className="input" name="gender" defaultValue={r?.gender ?? ""}><option value="">Any</option><option>Female</option><option>Male</option></select></div>
      <div className="flex items-end gap-4 text-sm">
        <label><input type="checkbox" name="minorityOnly" defaultChecked={r?.minorityOnly} /> Minority only</label>
        <label><input type="checkbox" name="disabilityOnly" defaultChecked={r?.disabilityOnly} /> Disability only</label>
      </div>
      <div className="md:col-span-2"><label className="label">Notes</label><textarea className="input" name="notes" rows={2} defaultValue={r?.notes ?? ""} /></div>
      <div className="md:col-span-2"><button className="btn">Save</button></div>
    </form>
  );
}

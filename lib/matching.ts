// Pure eligibility rules. SQL narrows by status/deadline/not-yet-sent; these rules decide eligibility.
export type StudentProfile = {
  rollNo: string; course: string; branch: string; year: number; marks: number | null;
  category: string | null; gender: string | null; state: string | null; incomeBand: string | null;
  disability: boolean; minority: boolean;
};
export type Rule = {
  minMarks: number | null; maxIncome: number | null; categories: string[]; courses: string[];
  years: number[]; states: string[]; gender: string | null; minorityOnly: boolean; disabilityOnly: boolean;
};

// Upper bound of each income band, in rupees per year.
export const INCOME_BANDS: Record<string, { label: string; upper: number }> = {
  lt1: { label: "Below 1 lakh", upper: 100000 },
  "1to2.5": { label: "1 to 2.5 lakh", upper: 250000 },
  "2.5to5": { label: "2.5 to 5 lakh", upper: 500000 },
  "5to8": { label: "5 to 8 lakh", upper: 800000 },
  gt8: { label: "Above 8 lakh", upper: Infinity },
};

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
const inList = (list: string[], v: string | null) => list.length === 0 || list.some((x) => norm(x) === norm(v));

/** Returns the list of failed criteria; empty means eligible. Unknown student data fails a rule that needs it. */
export function failedRules(s: StudentProfile, r: Rule): string[] {
  const f: string[] = [];
  if (r.minMarks != null && (s.marks == null || s.marks < r.minMarks)) f.push("marks");
  if (r.maxIncome != null) {
    const band = s.incomeBand ? INCOME_BANDS[s.incomeBand] : undefined;
    if (!band || band.upper > r.maxIncome) f.push("income");
  }
  if (!inList(r.categories, s.category)) f.push("category");
  if (!inList(r.courses, s.course)) f.push("course");
  if (r.years.length && !r.years.includes(s.year)) f.push("year");
  if (!inList(r.states, s.state)) f.push("state");
  if (r.gender && norm(r.gender) !== "any" && norm(r.gender) !== norm(s.gender)) f.push("gender");
  if (r.minorityOnly && !s.minority) f.push("minority");
  if (r.disabilityOnly && !s.disability) f.push("disability");
  return f;
}
export const isEligible = (s: StudentProfile, r: Rule) => failedRules(s, r).length === 0;

/** Short non-sensitive description of which criteria a match was checked on. */
export function criteriaSummary(r: Rule): string {
  const parts: string[] = [];
  if (r.minMarks != null) parts.push(`marks of ${r.minMarks}% or more`);
  if (r.maxIncome != null) parts.push("family income within the limit");
  if (r.courses.length) parts.push(`course (${r.courses.join(", ")})`);
  if (r.years.length) parts.push(`year ${r.years.join("/")}`);
  if (r.states.length) parts.push(`state (${r.states.join(", ")})`);
  if (r.categories.length) parts.push("category criteria");
  return parts.length ? `You meet the listed criteria: ${parts.join("; ")}.` : "Open to all students.";
}

export const ROLL_RE = /^[A-Za-z0-9][A-Za-z0-9\-_/]{3,19}$/;
export const validRoll = (r: string) => ROLL_RE.test(r.trim());

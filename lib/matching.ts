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

/** KAN-26: email bodies never state income, category, marks, disability, minority or gender. */
export const GENERIC_REASON = "Matches the scholarship's published eligibility criteria.";
export function criteriaSummary(_r?: Rule): string { return GENERIC_REASON; }

const SENSITIVE = /\b(income|lakh|lpa|salary|earning|categor(?:y|ies)|caste|community|sc\/st|scheduled|obc|bc|mbc|ews|marks?|percent(?:age)?|cgpa|gpa|grade|disab\w*|handicap\w*|pwd|minorit\w*|muslim|christian|sikh|jain|buddhist|gender|female|male|woman|women|girl|boy|religio\w*|poor|low-income|economically|backward)\b|\d+\s?%/i;
/** Replaces any model-written reason that mentions sensitive attributes with the generic one. */
export function sanitizeReason(r: string | undefined | null): string {
  const t = (r ?? "").trim();
  return !t || SENSITIVE.test(t) ? GENERIC_REASON : t;
}

export const ROLL_RE = /^[A-Za-z0-9][A-Za-z0-9\-_/]{3,19}$/;
export const validRoll = (r: string) => ROLL_RE.test(r.trim());

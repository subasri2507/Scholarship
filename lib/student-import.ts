import { INCOME_BANDS, validRoll } from "./matching";

export type ParsedStudent = {
  rollNo: string; name: string; email: string; course: string; branch: string; year: number;
  marks: number | null; category: string | null; gender: string | null; state: string | null;
  incomeBand: string | null; disability: boolean; minority: boolean; emailConsent?: boolean;
};
export type ImportResult = { rows: ParsedStudent[]; errors: { line: number; message: string }[]; unknownColumns: string[] };

const SYNONYMS: Record<string, string[]> = {
  rollNo: ["rollno", "rollnumber", "roll", "registerno", "registernumber", "regno", "registrationno", "admissionno"],
  name: ["name", "studentname", "fullname"],
  email: ["email", "emailid", "emailaddress", "mail", "mailid"],
  course: ["course", "programme", "program", "degree"],
  branch: ["branch", "department", "dept", "specialization", "stream"],
  year: ["year", "yearofstudy", "currentyear", "studyyear"],
  marks: ["marks", "percentage", "mark", "percent", "aggregate"],
  category: ["category", "community", "caste", "socialcategory"],
  gender: ["gender", "sex"],
  state: ["state", "domicile"],
  income: ["income", "familyincome", "annualincome", "parentincome", "incomeband", "annualfamilyincome"],
  disability: ["disability", "disabled", "pwd", "differentlyabled"],
  minority: ["minority"],
  consent: ["consent", "emailconsent", "consenttoemail"],
};
const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** RFC-4180-ish CSV parser (quotes, escaped quotes, CRLF, commas/newlines inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  const t = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(cur); cur = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

/** First table of a Word document, via mammoth's HTML output. */
export function tableFromHtml(html: string): string[][] {
  const table = html.match(/<table[\s\S]*?<\/table>/i)?.[0] ?? "";
  const decode = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
  return [...table.matchAll(/<tr[\s\S]*?<\/tr>/gi)]
    .map((tr) => [...tr[0].matchAll(/<t[dh][\s\S]*?<\/t[dh]>/gi)].map((td) => decode(td[0])))
    .filter((r) => r.some((x) => x));
}

export function incomeToBand(v: string): string | null {
  const s = v.trim().toLowerCase().replace(/\s/g, "");
  if (!s) return null;
  if (s in INCOME_BANDS) return s;
  let n = Number(s.replace(/[,₹]|rs\.?|inr/g, "").replace(/lakhs?|lpa|l$/, ""));
  if (Number.isNaN(n)) return null;
  if (/lakh|lpa|l$/.test(s) || n < 1000) n *= 100000;
  return n <= 100000 ? "lt1" : n <= 250000 ? "1to2.5" : n <= 500000 ? "2.5to5" : n <= 800000 ? "5to8" : "gt8";
}

const yes = (v: string) => /^(y|yes|true|1|t)$/i.test(v.trim());
const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4 };
function parseYear(v: string): number | null {
  const s = v.trim().toLowerCase().replace(/(st|nd|rd|th)?\s*year$/, "").replace(/(st|nd|rd|th)$/, "").trim();
  const n = ROMAN[s] ?? Number(s);
  return Number.isInteger(n) && n >= 1 && n <= 8 ? n : null;
}
function parseGender(v: string): string | null {
  const s = v.trim().toLowerCase();
  if (!s) return null;
  if (/^(f|female|woman|girl)$/.test(s)) return "Female";
  if (/^(m|male|man|boy)$/.test(s)) return "Male";
  return "Other";
}

export function mapRows(table: string[][]): ImportResult {
  const errors: ImportResult["errors"] = [];
  if (table.length < 2) return { rows: [], errors: [{ line: 1, message: "No data rows found (need a header row and at least one student)." }], unknownColumns: [] };
  const headers = table[0].map(norm);
  const col: Record<string, number> = {};
  for (const [field, syns] of Object.entries(SYNONYMS)) {
    const i = headers.findIndex((h) => syns.includes(h));
    if (i >= 0) col[field] = i;
  }
  const used = new Set(Object.values(col));
  const unknownColumns = table[0].filter((_, i) => !used.has(i)).map((h) => h.trim()).filter(Boolean);
  for (const f of ["rollNo", "name", "email", "course", "branch", "year"]) {
    if (!(f in col)) errors.push({ line: 1, message: `Missing required column: ${f}` });
  }
  if (errors.length) return { rows: [], errors, unknownColumns };

  const rows: ParsedStudent[] = [];
  const seen = new Set<string>();
  table.slice(1).forEach((r, idx) => {
    const line = idx + 2;
    const g = (f: string) => (f in col ? (r[col[f]] ?? "").trim() : "");
    const bad = (message: string) => errors.push({ line, message });
    const rollNo = g("rollNo");
    if (!validRoll(rollNo)) return bad(`Invalid roll number "${rollNo}"`);
    if (seen.has(rollNo)) return bad(`Duplicate roll number ${rollNo} in file`);
    const email = g("email").toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(`${rollNo}: invalid email "${g("email")}"`);
    if (g("name").length < 2) return bad(`${rollNo}: name is required`);
    if (!g("course") || !g("branch")) return bad(`${rollNo}: course and branch are required`);
    const year = parseYear(g("year"));
    if (year == null) return bad(`${rollNo}: invalid year "${g("year")}"`);
    let marks: number | null = null;
    if (g("marks")) {
      marks = Number(g("marks").replace("%", ""));
      if (Number.isNaN(marks) || marks < 0 || marks > 100) return bad(`${rollNo}: marks must be a percentage between 0 and 100 (got "${g("marks")}")`);
    }
    let incomeBand: string | null = null;
    if (g("income")) {
      incomeBand = incomeToBand(g("income"));
      if (!incomeBand) return bad(`${rollNo}: could not read income "${g("income")}"`);
    }
    seen.add(rollNo);
    rows.push({
      rollNo, name: g("name"), email, course: g("course"), branch: g("branch"), year, marks,
      category: g("category") || null, gender: parseGender(g("gender")), state: g("state") || null, incomeBand,
      disability: yes(g("disability")), minority: yes(g("minority")),
      ...("consent" in col ? { emailConsent: yes(g("consent")) } : {}),
    });
  });
  return { rows, errors, unknownColumns };
}

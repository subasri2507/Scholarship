import { INCOME_BANDS, validRoll } from "./matching";

/** Optional fields are `undefined` when the column is absent or the cell is empty, meaning "leave the stored value alone". */
export type ParsedStudent = {
  rollNo: string; name: string; email: string; course: string; branch: string; year: number;
  marks?: number; category?: string; gender?: string; state?: string; incomeBand?: string;
  disability?: boolean; minority?: boolean; consent?: boolean;
};
export type RowMessage = { line: number; message: string };
export type ImportResult = {
  rows: ParsedStudent[]; errors: RowMessage[]; warnings: RowMessage[]; unknownColumns: string[];
  mappedColumns: { header: string; field: string }[];
};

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

/** KAN-22: roll numbers are case-insensitive in practice; store and look up one canonical form. */
export const normRoll = (r: string) => r.trim().toUpperCase();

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

/** Entities decoded in one pass, so "&amp;lt;" stays "&lt;" (KAN-22 double-decode). */
function decodeEntities(s: string): string {
  return s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " }[e as string] as string));
}

/** First table of a Word document (mammoth HTML). Honours colspan and rowspan so merged cells do not shift columns. */
export function tableFromHtml(html: string): string[][] {
  const table = html.match(/<table[\s\S]*?<\/table>/i)?.[0] ?? "";
  const grid: string[][] = [];
  const pending: Record<number, { text: string; left: number }> = {}; // column -> rowspan carry
  for (const tr of table.matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
    const out: string[] = [];
    let col = 0;
    const fillCarry = () => { while (pending[col]?.left > 0) { out[col] = pending[col].text; pending[col].left--; col++; } };
    fillCarry();
    for (const td of tr[0].matchAll(/<t([dh])([^>]*)>([\s\S]*?)<\/t[dh]>/gi)) {
      fillCarry();
      const attrs = td[2];
      const colspan = Math.max(1, Number(attrs.match(/colspan\s*=\s*"?(\d+)/i)?.[1] ?? 1));
      const rowspan = Math.max(1, Number(attrs.match(/rowspan\s*=\s*"?(\d+)/i)?.[1] ?? 1));
      const text = decodeEntities(td[3].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
      for (let k = 0; k < colspan; k++) {
        out[col] = k === 0 ? text : "";
        if (rowspan > 1) pending[col] = { text: k === 0 ? text : "", left: rowspan - 1 };
        col++;
      }
    }
    fillCarry();
    if (out.some((x) => x)) grid.push(Array.from(out, (x) => x ?? ""));
  }
  return grid;
}

export function incomeToBand(v: string): string | null {
  const s = v.trim().toLowerCase().replace(/\s/g, "");
  if (!s) return null;
  if (s in INCOME_BANDS) return s;
  const hasUnit = /lakh|lpa|lac/.test(s) || /\d\s*l$/.test(s);
  const n = Number(s.replace(/[,₹]|rs\.?|inr/g, "").replace(/lakhs?|lpa|lacs?|l$/, ""));
  if (Number.isNaN(n) || n < 0) return null;
  // KAN-22: a bare small number could be lakhs, thousands per month, or a typo. Do not guess.
  if (!hasUnit && n < 1000) return null;
  const rupees = hasUnit ? n * 100000 : n;
  return rupees <= 100000 ? "lt1" : rupees <= 250000 ? "1to2.5" : rupees <= 500000 ? "2.5to5" : rupees <= 800000 ? "5to8" : "gt8";
}

const YES = /^(y|yes|true|1|t)$/i, NO = /^(n|no|false|0|f)$/i;
/** undefined = empty cell, null = unrecognised. */
function parseBool(v: string): boolean | undefined | null {
  const s = v.trim();
  if (!s) return undefined;
  if (YES.test(s)) return true;
  if (NO.test(s)) return false;
  return null;
}
const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4 };
function parseYear(v: string): number | null {
  const s = v.trim().toLowerCase().replace(/(st|nd|rd|th)?\s*year$/, "").replace(/(st|nd|rd|th)$/, "").trim();
  const n = ROMAN[s] ?? Number(s);
  return Number.isInteger(n) && n >= 1 && n <= 8 ? n : null;
}
function parseGender(v: string): string | undefined | null {
  const s = v.trim().toLowerCase();
  if (!s) return undefined;
  if (/^(f|female|woman|girl)$/.test(s)) return "Female";
  if (/^(m|male|man|boy)$/.test(s)) return "Male";
  if (/^(o|other|others|transgender|third gender|non-?binary)$/.test(s)) return "Other";
  return null; // unrecognised: leave unknown rather than guessing "Other"
}

export function mapRows(table: string[][]): ImportResult {
  const errors: RowMessage[] = [], warnings: RowMessage[] = [];
  const empty = { rows: [], warnings, unknownColumns: [] as string[], mappedColumns: [] as ImportResult["mappedColumns"] };
  if (table.length < 2) return { ...empty, errors: [{ line: 1, message: "No data rows found (need a header row and at least one student)." }] };
  const headers = table[0].map(norm);
  const col: Record<string, number> = {};
  for (const [field, syns] of Object.entries(SYNONYMS)) {
    const i = headers.findIndex((h) => syns.includes(h));
    if (i >= 0) col[field] = i;
  }
  const used = new Set(Object.values(col));
  const mappedColumns = Object.entries(col).map(([field, i]) => ({ header: table[0][i].trim(), field }));
  const unknownColumns = table[0].filter((_, i) => !used.has(i)).map((h) => h.trim()).filter(Boolean);
  if (unknownColumns.some((h) => /cgpa|gpa/i.test(h))) {
    warnings.push({ line: 1, message: "A CGPA/GPA column was ignored. Marks must be a percentage (0 to 100); convert CGPA first." });
  }
  for (const f of ["rollNo", "name", "email", "course", "branch", "year"]) {
    if (!(f in col)) errors.push({ line: 1, message: `Missing required column: ${f}` });
  }
  if (errors.length) return { ...empty, errors, unknownColumns, mappedColumns };

  const rows: ParsedStudent[] = [];
  const seen = new Set<string>();
  table.slice(1).forEach((r, idx) => {
    const line = idx + 2;
    const g = (f: string) => (f in col ? (r[col[f]] ?? "").trim() : "");
    const bad = (message: string) => errors.push({ line, message });
    const warn = (message: string) => warnings.push({ line, message });
    // KAN-22: extra non-empty cells beyond the header mean the row is misaligned (e.g. merged cells in Word).
    if (r.slice(table[0].length).some((x) => x.trim() !== "")) return bad(`Row has more cells (${r.length}) than the header (${table[0].length}); columns may be misaligned`);
    const rollNo = normRoll(g("rollNo"));
    if (!validRoll(rollNo)) return bad(`Invalid roll number "${g("rollNo")}"`);
    if (seen.has(rollNo)) return bad(`Duplicate roll number ${rollNo} in file`);
    const email = g("email").toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(`${rollNo}: invalid email "${g("email")}"`);
    if (g("name").length < 2) return bad(`${rollNo}: name is required`);
    if (!g("course") || !g("branch")) return bad(`${rollNo}: course and branch are required`);
    const year = parseYear(g("year"));
    if (year == null) return bad(`${rollNo}: invalid year "${g("year")}"`);

    const s: ParsedStudent = { rollNo, name: g("name"), email, course: g("course"), branch: g("branch"), year };
    if (g("marks")) {
      const m = Number(g("marks").replace("%", ""));
      if (Number.isNaN(m) || m < 0 || m > 100) return bad(`${rollNo}: marks must be a percentage between 0 and 100 (got "${g("marks")}")`);
      if (m > 0 && m <= 10) return bad(`${rollNo}: marks "${g("marks")}" look like a CGPA; give a percentage`);
      s.marks = m;
    }
    if (g("income")) {
      const b = incomeToBand(g("income"));
      if (!b) return bad(`${rollNo}: income "${g("income")}" is unclear. Use rupees per year (e.g. 180000) or add "lakh" (e.g. 1.8 lakh)`);
      s.incomeBand = b;
    }
    const gender = parseGender(g("gender"));
    if (gender === null) warn(`${rollNo}: unrecognised gender "${g("gender")}" left unknown`); else if (gender) s.gender = gender;
    for (const f of ["disability", "minority"] as const) {
      const b = parseBool(g(f));
      if (b === null) return bad(`${rollNo}: ${f} must be yes or no (got "${g(f)}")`);
      if (b !== undefined) s[f] = b;
    }
    const consent = parseBool(g("consent"));
    if (consent === null) return bad(`${rollNo}: consent must be yes or no (got "${g("consent")}")`);
    if (consent !== undefined) s.consent = consent;
    if (g("category")) s.category = g("category");
    if (g("state")) s.state = g("state");
    seen.add(rollNo);
    rows.push(s);
  });
  return { rows, errors, warnings, unknownColumns, mappedColumns };
}

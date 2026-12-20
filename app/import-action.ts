"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { mapRows, parseCsv, tableFromHtml, type RowMessage } from "@/lib/student-import";
import { planImport, writePlan } from "@/lib/student-import-apply";
import { audit } from "@/lib/util";

export type ImportState = {
  ok: boolean; mode?: "preview" | "import"; message: string;
  inserted?: number; updated?: number; consentChanges?: number;
  errors?: RowMessage[]; warnings?: RowMessage[]; unknownColumns?: string[];
  mappedColumns?: { header: string; field: string }[]; fieldsInFile?: string[];
  sample?: Record<string, string | number | boolean | undefined>[];
} | null;

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 20000;

export async function importStudentsAction(_prev: ImportState, fd: FormData): Promise<ImportState> {
  const user = await requireUser(["admin"]);
  const file = fd.get("file") as File | null;
  const intent = fd.get("intent") === "import" ? "import" : "preview";
  if (!file || file.size === 0) return { ok: false, message: "Choose a .csv or .docx file." };
  if (file.size > MAX_BYTES) return { ok: false, message: "File is larger than 5 MB." };
  const name = file.name.toLowerCase();

  let table: string[][];
  try {
    if (name.endsWith(".csv")) table = parseCsv(await file.text());
    else if (name.endsWith(".docx")) {
      const mammoth = await import("mammoth");
      const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(await file.arrayBuffer()) });
      table = tableFromHtml(value);
      if (!table.length) return { ok: false, message: "No table found in the Word file. Put the student list in a table with a header row." };
    } else return { ok: false, message: "Only .csv and .docx files are supported. For Excel, save as CSV first." };
  } catch (e) {
    return { ok: false, message: `Could not read the file: ${e instanceof Error ? e.message : "unknown error"}` };
  }

  const parsed = mapRows(table);
  const shown = { errors: parsed.errors.slice(0, 50), warnings: parsed.warnings.slice(0, 50), unknownColumns: parsed.unknownColumns, mappedColumns: parsed.mappedColumns };
  if (!parsed.rows.length) return { ok: false, message: "No valid students to import.", ...shown };
  if (parsed.rows.length > MAX_ROWS) return { ok: false, message: `Too many rows (${parsed.rows.length}). Split the file into parts of at most ${MAX_ROWS}.`, ...shown };

  const allConsent = fd.get("allConsent") === "on";
  const source = file.name.slice(0, 120);
  const plan = await planImport(parsed.rows, { allConsent, source });
  const base = { ...shown, inserted: plan.inserted, updated: plan.updated, consentChanges: plan.consentChanges.length, fieldsInFile: plan.fieldsInFile };

  if (intent === "preview") {
    const sample = parsed.rows.slice(0, 5).map((r) => ({ ...r }));
    return {
      ok: true, mode: "preview", sample, ...base,
      message: `Preview: ${plan.inserted} new and ${plan.updated} existing student(s) would be written; ${parsed.errors.length} row(s) skipped. Nothing has been saved yet.`,
    };
  }

  // KAN-21: record the attempt first so a timeout or crash still leaves an audit trail.
  await audit(user.id, "students.import.start", file.name, { rows: parsed.rows.length, allConsent });
  try {
    await writePlan(plan);
  } catch (e) {
    await audit(user.id, "students.import.failed", file.name, { error: e instanceof Error ? e.message : String(e) });
    return { ok: false, message: "Import failed and nothing was saved (the whole file is imported in one transaction). Try again, or split the file.", ...shown };
  }
  await audit(user.id, "students.import", file.name, {
    inserted: plan.inserted, updated: plan.updated, skipped: parsed.errors.length, allConsent,
    fieldsInFile: plan.fieldsInFile, consentChanges: plan.consentChanges.slice(0, 1000), consentChangeCount: plan.consentChanges.length,
  });
  revalidatePath("/lookup");
  return {
    ok: true, mode: "import", ...base,
    message: `Imported ${parsed.rows.length} student(s): ${plan.inserted} new, ${plan.updated} updated. ${parsed.errors.length} row(s) skipped.`,
  };
}

"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { students } from "@/lib/schema";
import { mapRows, parseCsv, tableFromHtml } from "@/lib/student-import";
import { audit } from "@/lib/util";

export type ImportState = { ok: boolean; message: string; inserted?: number; updated?: number; errors?: { line: number; message: string }[]; unknownColumns?: string[] } | null;

const MAX_BYTES = 5 * 1024 * 1024;

export async function importStudentsAction(_prev: ImportState, fd: FormData): Promise<ImportState> {
  const user = await requireUser(["admin"]);
  const file = fd.get("file") as File | null;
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

  const { rows, errors, unknownColumns } = mapRows(table);
  if (!rows.length) return { ok: false, message: "No valid students to import.", errors: errors.slice(0, 50), unknownColumns };

  const allConsent = fd.get("allConsent") === "on";
  const db = await getDb();
  const existing = new Set((await db.select({ r: students.rollNo }).from(students)).map((s) => s.r));
  let inserted = 0, updated = 0;
  for (const r of rows) {
    const consent = allConsent ? true : r.emailConsent;
    const values = { ...r, ...(consent !== undefined ? { emailConsent: consent, consentAt: consent ? new Date() : null } : {}), syncedAt: new Date() };
    // opted_out is never overwritten by an import.
    await db.insert(students).values(values).onConflictDoUpdate({ target: students.rollNo, set: values });
    existing.has(r.rollNo) ? updated++ : inserted++;
  }
  await audit(user.id, "students.import", file.name, { inserted, updated, skipped: errors.length, allConsent });
  revalidatePath("/lookup");
  return {
    ok: true, inserted, updated, errors: errors.slice(0, 50), unknownColumns,
    message: `Imported ${rows.length} student(s): ${inserted} new, ${updated} updated. ${errors.length} row(s) skipped.`,
  };
}

import { z } from "zod";
import { safeHttpUrl } from "./url";

/** KAN-14: a real calendar date, not just something Date.parse rolls over (2027-02-31). */
export function isRealDate(d: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = new Date(d + "T00:00:00Z");
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
}

const optNum = (min: number, max: number) => z.number().finite().min(min).max(max).nullable();

export const scholarshipInput = z.object({
  id: z.number().int().positive().nullable(),
  track: z.enum(["A", "B"]),
  name: z.string().trim().min(3, "Name must be at least 3 characters").max(200),
  seats: optNum(0, 100000),
  deadline: z.string().refine(isRealDate, "Last date must be a real date (YYYY-MM-DD)").nullable(),
  applyLink: z.string().nullable().refine((u) => u === null || safeHttpUrl(u) !== null, "Links must start with http:// or https://"),
  minMarks: optNum(0, 100),
  maxIncomeLakh: optNum(0, 10000),
  years: z.array(z.number().int().min(1).max(8)),
});

export const formatIssues = (e: z.ZodError) => e.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");

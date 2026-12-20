import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { safeHttpUrl } from "./url";

export const MODELS = { extract: "claude-haiku-5-5", rank: "claude-sonnet-5-5", hard: "claude-opus-5-5" };
const client = () => (process.env.ANTHROPIC_API_KEY ? new Anthropic() : null);

function parseJson(text: string): unknown {
  const m = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  if (!m) throw new Error("no json");
  return JSON.parse(m[0]);
}

/** Calls the model, validates with zod, retries once, else throws (caller flags for human review). */
async function structured<T>(model: string, system: string, user: string, schema: z.ZodType<T>): Promise<T> {
  const c = client();
  if (!c) throw new Error("ANTHROPIC_API_KEY not set");
  let lastErr: unknown;
  for (let i = 0; i < 2; i++) {
    try {
      const res = await c.messages.create({
        model, max_tokens: 2000, system, messages: [{ role: "user", content: user }],
      });
      const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      return schema.parse(parseJson(text));
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

export type Candidate = { id: number; name: string; track: string; amount: string; criteria: string };
export type Coarse = { course: string; year: number; branch: string };

/** Ranks candidates and writes a short reason each. Only ordering and reasons come from the model. */
export async function rankMatches(profile: Coarse, cands: Candidate[]) {
  const fallback = () => ({
    order: cands.map((c) => c.id),
    reasons: Object.fromEntries(cands.map((c) => [c.id, c.criteria])) as Record<number, string>,
    model: "rules-only",
  });
  if (!client() || cands.length === 0) return fallback();
  const schema = z.object({ ranked: z.array(z.object({ id: z.number(), reason: z.string().max(240) })) });
  try {
    const out = await structured(
      MODELS.rank,
      "You rank scholarships for a student and write one plain, polite sentence per item on why it may suit them. Use ONLY the supplied fields. Never state deadlines, amounts or links. Never promise an award; say 'may'. Reply with JSON only: {\"ranked\":[{\"id\":number,\"reason\":string}]}.",
      JSON.stringify({ student: profile, scholarships: cands }),
      schema,
    );
    const known = new Set(cands.map((c) => c.id));
    const ranked = out.ranked.filter((r) => known.has(r.id));
    const seen = new Set(ranked.map((r) => r.id));
    const order = [...ranked.map((r) => r.id), ...cands.map((c) => c.id).filter((i) => !seen.has(i))];
    const reasons: Record<number, string> = Object.fromEntries(cands.map((c) => [c.id, c.criteria]));
    for (const r of ranked) reasons[r.id] = r.reason;
    return { order, reasons, model: MODELS.rank };
  } catch { return fallback(); }
}

export const extractedSchema = z.object({
  name: z.string().min(3),
  provider: z.string().default(""),
  amount: z.string().default(""),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  applyLink: z.string().url().refine((u) => safeHttpUrl(u) !== null, "link must be http(s)"),
  documents: z.array(z.string()).default([]),
  maxIncome: z.number().nullable().default(null),
  minMarks: z.number().nullable().default(null),
  categories: z.array(z.string()).default([]),
  courses: z.array(z.string()).default([]),
  states: z.array(z.string()).default([]),
});
export type Extracted = z.infer<typeof extractedSchema>;

export async function extractScholarship(pageText: string, url: string): Promise<Extracted | null> {
  const schema = z.union([extractedSchema, z.object({ none: z.literal(true) })]);
  const out = await structured(
    MODELS.extract,
    "Extract ONE scholarship from the page text. Reply with JSON only. If the page is not a specific open scholarship with a deadline and apply link, reply {\"none\":true}. Keys: name, provider, amount (as written), deadline (YYYY-MM-DD), applyLink (absolute URL), documents (string[]), maxIncome (rupees per year or null), minMarks (percent or null), categories, courses, states (string[]; empty means open to all). Do not guess missing values.",
    `URL: ${url}\n\n${pageText.slice(0, 12000)}`,
    schema,
  );
  return "none" in out ? null : out;
}

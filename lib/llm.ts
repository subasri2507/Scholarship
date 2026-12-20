import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { safeHttpUrl } from "./url";
import { GENERIC_REASON, sanitizeReason } from "./matching";
import { isRealDate } from "./scholarship-input";

/** Provider: LLM_PROVIDER=groq|anthropic, else Groq if GROQ_API_KEY is set, else Anthropic if ANTHROPIC_API_KEY is set. */
export type Provider = "groq" | "anthropic" | null;
export function provider(): Provider {
  const p = (process.env.LLM_PROVIDER ?? "").toLowerCase();
  if (p === "groq" && process.env.GROQ_API_KEY) return "groq";
  if (p === "anthropic" && process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (process.env.GROQ_API_KEY) return "groq";
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  return null;
}
export const llmConfigured = () => provider() !== null;

const groqModels = () => ({
  extract: process.env.GROQ_MODEL_FAST ?? "llama-3.1-8b-instant",
  rank: process.env.GROQ_MODEL_RANK ?? "llama-3.3-70b-versatile",
  hard: process.env.GROQ_MODEL_HARD ?? "llama-3.3-70b-versatile",
});
const claudeModels = { extract: "claude-haiku-5-5", rank: "claude-sonnet-5-5", hard: "claude-opus-5-5" };
/** Model ids for the active provider (tiers: extract = cheap/fast, rank = ranking, hard = unclear or low-confidence pages). */
export const models = () => (provider() === "groq" ? groqModels() : claudeModels);
export const MODELS = claudeModels;

async function complete(model: string, system: string, user: string): Promise<string> {
  const p = provider();
  if (p === "groq") {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.GROQ_API_KEY}` },
      body: JSON.stringify({
        model, temperature: 0, max_tokens: 2000, response_format: { type: "json_object" },
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`Groq ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j = await res.json();
    return j.choices?.[0]?.message?.content ?? "";
  }
  if (p === "anthropic") {
    const res = await new Anthropic().messages.create({ model, max_tokens: 2000, system, messages: [{ role: "user", content: user }] });
    return res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  }
  throw new Error("No LLM key set (GROQ_API_KEY or ANTHROPIC_API_KEY)");
}

function parseJson(text: string): unknown {
  const m = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  if (!m) throw new Error("no json");
  return JSON.parse(m[0]);
}

/** Calls the model, validates with zod, retries once, else throws (caller flags for human review). */
async function structured<T>(model: string, system: string, user: string, schema: z.ZodType<T>): Promise<T> {
  if (!llmConfigured()) throw new Error("No LLM key set (GROQ_API_KEY or ANTHROPIC_API_KEY)");
  let lastErr: unknown;
  for (let i = 0; i < 2; i++) {
    try {
      const text = await complete(model, system, user);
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
  if (!llmConfigured() || cands.length === 0) return fallback();
  const schema = z.object({ ranked: z.array(z.object({ id: z.number(), reason: z.string().max(240) })) });
  try {
    const out = await structured(
      models().rank,
      "You rank scholarships for a student and write one plain, polite sentence per item on why it may suit them. Use ONLY the supplied fields. Never mention income, category, caste, marks, percentages, disability, minority status, gender or religion. Never state deadlines, amounts or links. Never promise an award; say 'may'. Reply with JSON only: {\"ranked\":[{\"id\":number,\"reason\":string}]}.",
      JSON.stringify({ student: profile, scholarships: cands }),
      schema,
    );
    const known = new Set(cands.map((c) => c.id));
    const ranked = out.ranked.filter((r) => known.has(r.id));
    const seen = new Set(ranked.map((r) => r.id));
    const order = [...ranked.map((r) => r.id), ...cands.map((c) => c.id).filter((i) => !seen.has(i))];
    const reasons: Record<number, string> = Object.fromEntries(cands.map((c) => [c.id, c.criteria]));
    for (const r of ranked) reasons[r.id] = sanitizeReason(r.reason);
    return { order, reasons, model: models().rank };
  } catch { return fallback(); }
}

const MAX_HORIZON_DAYS = 548; // about 18 months

export const extractedSchema = z.object({
  name: z.string().min(3),
  provider: z.string().default(""),
  amount: z.string().default(""),
  deadline: z.string().refine(isRealDate, "deadline must be a real date (YYYY-MM-DD)"),
  applyLink: z.string().url().refine((u) => safeHttpUrl(u) !== null, "link must be http(s)"),
  documents: z.array(z.string()).default([]),
  maxIncome: z.number().finite().min(1000).max(100_000_000).nullable().default(null),
  minMarks: z.number().finite().min(0).max(100).nullable().default(null),
  categories: z.array(z.string()).default([]),
  courses: z.array(z.string()).default([]),
  states: z.array(z.string()).default([]),
  confidence: z.enum(["high", "low"]).default("high"),
  uncertainty: z.string().default(""),
});
export type Extracted = z.infer<typeof extractedSchema>;

/** KAN-32: the deadline must be in the future and within a sane horizon. Returns a problem or null. */
export function deadlineProblem(deadline: string, todayStr: string): string | null {
  if (!isRealDate(deadline)) return "deadline is not a real date";
  if (deadline < todayStr) return "deadline has already passed";
  const days = (Date.parse(deadline + "T00:00:00Z") - Date.parse(todayStr + "T00:00:00Z")) / 86_400_000;
  return days > MAX_HORIZON_DAYS ? "deadline is more than 18 months away" : null;
}

const EXTRACT_PROMPT =
  "Extract ONE scholarship from the page text. Reply with JSON only. If the page is not a specific open scholarship with a deadline and apply link, reply {\"none\":true}. Keys: name, provider, amount (as written), deadline (YYYY-MM-DD), applyLink (absolute URL), documents (string[]), maxIncome (rupees per year or null), minMarks (percent or null), categories, courses, states (string[]; empty means open to all), confidence (\"high\" or \"low\"), uncertainty (one short sentence when confidence is low, e.g. unclear or contradictory eligibility rules). Use confidence \"low\" if rules are unclear or contradictory. Do not guess missing values.";

export type ExtractResult = { data: Extracted; model: string; escalated: boolean } | null;

/** KAN-27: Haiku first; on schema failure or low confidence retry once with the Opus tier. */
export async function extractScholarship(pageText: string, url: string): Promise<ExtractResult> {
  const schema = z.union([extractedSchema, z.object({ none: z.literal(true) })]);
  const user = `URL: ${url}\n\n${pageText.slice(0, 12000)}`;
  let first: z.infer<typeof schema> | null = null;
  try { first = await structured(models().extract, EXTRACT_PROMPT, user, schema); } catch { first = null; }
  if (first && "none" in first) return null;
  if (first && first.confidence === "high") return { data: first, model: models().extract, escalated: false };
  const hard = await structured(models().hard, EXTRACT_PROMPT, user, schema); // throws if it also fails: caller records the error
  if ("none" in hard) return null;
  return { data: hard, model: models().hard, escalated: true };
}

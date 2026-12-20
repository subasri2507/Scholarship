import { eq, or } from "drizzle-orm";
import { getDb } from "./db";
import { crawlRuns, eligibilityRules, scholarships } from "./schema";
import { deadlineProblem, extractScholarship, llmConfigured } from "./llm";
import { logEvent } from "./alert";
import { DEFAULT_QUERIES, getSetting, today } from "./util";

const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

async function tavily(path: "search" | "extract", body: object) {
  const res = await fetch(`https://api.tavily.com/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${process.env.TAVILY_API_KEY}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Tavily ${path} ${res.status}`);
  return res.json();
}

type Hit = { url: string; content: string };

/** KAN-32: Brave Search API is the backup when Tavily fails or is not configured. */
async function brave(q: string): Promise<Hit[]> {
  const res = await fetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=8`, {
    headers: { accept: "application/json", "x-subscription-token": process.env.BRAVE_API_KEY ?? "" },
  });
  if (!res.ok) throw new Error(`Brave search ${res.status}`);
  const j = await res.json();
  return (j.web?.results ?? []).map((r: { url: string; description?: string; title?: string }) => ({ url: r.url, content: `${r.title ?? ""}\n${r.description ?? ""}` }));
}

async function search(q: string, trusted: string[]): Promise<Hit[]> {
  if (process.env.TAVILY_API_KEY) {
    try {
      const r = await tavily("search", { query: q, max_results: 8, include_raw_content: "text", ...(trusted.length ? { include_domains: trusted } : {}) });
      return (r.results ?? []).map((h: { url: string; raw_content?: string; content?: string }) => ({ url: h.url, content: h.raw_content || h.content || "" }));
    } catch (e) {
      if (!process.env.BRAVE_API_KEY) throw e;
      logEvent("warn", "crawl.tavily_failed_using_brave", { query: q, error: String(e) });
    }
  }
  return brave(q);
}

/** KAN-32: sites where scraping is not allowed are listed in the "blockedDomains" setting (add those scholarships by hand). */
export function isBlocked(url: string, blocked: string[]): boolean {
  let host: string;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return true; }
  return blocked.some((d) => { const x = d.toLowerCase().trim().replace(/^\./, ""); return x && (host === x || host.endsWith("." + x)); });
}

const robotsCache = new Map<string, string[]>();
/** Returns false if the site's robots.txt disallows this path for all agents. A missing/unreadable robots.txt allows. */
export async function robotsAllows(url: string, fetchFn: typeof fetch = fetch): Promise<boolean> {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  let rules = robotsCache.get(u.origin);
  if (!rules) {
    rules = [];
    try {
      const r = await fetchFn(`${u.origin}/robots.txt`, { signal: AbortSignal.timeout(4000) });
      if (r.ok) {
        let star = false;
        for (const raw of (await r.text()).split(/\r?\n/)) {
          const line = raw.split("#")[0].trim();
          const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
          if (!m) continue;
          const k = m[1].toLowerCase();
          if (k === "user-agent") star = m[2].trim() === "*";
          else if (k === "disallow" && star && m[2].trim()) rules.push(m[2].trim());
        }
      }
    } catch { /* unreadable: allow */ }
    robotsCache.set(u.origin, rules);
  }
  const path = u.pathname + u.search;
  return !rules.some((p) => path.startsWith(p.replace(/\*.*$/, "")));
}

/** One crawl step per query so a cron call stays short. New items land as "needs_review". */
export async function runCrawl(limitQueries = 3) {
  const db = await getDb();
  if ((!process.env.TAVILY_API_KEY && !process.env.BRAVE_API_KEY) || !llmConfigured()) {
    await db.insert(crawlRuns).values({ source: "skipped", errors: ["Search key (TAVILY_API_KEY or BRAVE_API_KEY) or an LLM key (GROQ_API_KEY / ANTHROPIC_API_KEY) not set"] });
    return { skipped: true, found: 0, added: 0 };
  }
  const queries = (await getSetting<string[]>("searchQueries", DEFAULT_QUERIES)).slice(0, limitQueries);
  const trusted = await getSetting<string[]>("trustedDomains", []);
  const blocked = await getSetting<string[]>("blockedDomains", []);
  let skippedByPolicy = 0;
  let found = 0, added = 0;
  const errors: string[] = [];
  const existing = await db.select({ u: scholarships.sourceUrl, n: scholarships.name }).from(scholarships);
  const seenUrl = new Set(existing.map((e) => e.u));
  const seenName = new Set(existing.map((e) => normName(e.n)));

  for (const q of queries) {
    try {
      for (const hit of await search(q, trusted)) {
        found++;
        if (seenUrl.has(hit.url)) continue;
        if (isBlocked(hit.url, blocked) || !(await robotsAllows(hit.url))) { skippedByPolicy++; continue; }
        try {
          const res = await extractScholarship(hit.content, hit.url);
          if (!res || seenName.has(normName(res.data.name))) continue;
          const ex = res.data;
          const bad = deadlineProblem(ex.deadline, today());
          if (bad) { errors.push(`${hit.url}: ${bad}`); continue; }
          const [row] = await db.insert(scholarships).values({
            track: "B", name: ex.name, provider: ex.provider, amount: ex.amount, deadline: ex.deadline,
            applyMode: "external", applyLink: ex.applyLink, documents: ex.documents, sourceUrl: hit.url,
            fetchedAt: new Date(), status: "needs_review",
            reviewNote: res.escalated ? `Needs careful review: ${ex.uncertainty || "the first extraction was unsure or invalid"} (rechecked with the stronger model).` : null,
          }).returning();
          await db.insert(eligibilityRules).values({
            scholarshipId: row.id, minMarks: ex.minMarks, maxIncome: ex.maxIncome, categories: ex.categories,
            courses: ex.courses, states: ex.states, years: [],
          });
          seenUrl.add(hit.url); seenName.add(normName(ex.name)); added++;
        } catch (e) { errors.push(`${hit.url}: ${e instanceof Error ? e.message : e}`); }
      }
    } catch (e) { errors.push(`${q}: ${e instanceof Error ? e.message : e}`); }
  }
  if (skippedByPolicy) errors.push(`${skippedByPolicy} page(s) skipped: blocked domain or robots.txt disallows`);
  await db.insert(crawlRuns).values({ source: process.env.TAVILY_API_KEY ? "tavily" : "brave", itemsFound: found, itemsNew: added, errors });
  if (errors.length) logEvent("warn", "crawl.errors", { count: errors.length, sample: errors.slice(0, 5) });
  return { skipped: false, found, added, errors };
}

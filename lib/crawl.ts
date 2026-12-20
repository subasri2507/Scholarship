import { eq, or } from "drizzle-orm";
import { getDb } from "./db";
import { crawlRuns, eligibilityRules, scholarships } from "./schema";
import { extractScholarship } from "./llm";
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

/** One crawl step per query so a cron call stays short. New items land as "needs_review". */
export async function runCrawl(limitQueries = 3) {
  const db = await getDb();
  if (!process.env.TAVILY_API_KEY || !process.env.ANTHROPIC_API_KEY) {
    await db.insert(crawlRuns).values({ source: "skipped", errors: ["TAVILY_API_KEY or ANTHROPIC_API_KEY not set"] });
    return { skipped: true, found: 0, added: 0 };
  }
  const queries = (await getSetting<string[]>("searchQueries", DEFAULT_QUERIES)).slice(0, limitQueries);
  const trusted = await getSetting<string[]>("trustedDomains", []);
  let found = 0, added = 0;
  const errors: string[] = [];
  const existing = await db.select({ u: scholarships.sourceUrl, n: scholarships.name }).from(scholarships);
  const seenUrl = new Set(existing.map((e) => e.u));
  const seenName = new Set(existing.map((e) => normName(e.n)));

  for (const q of queries) {
    try {
      const r = await tavily("search", { query: q, max_results: 8, include_raw_content: "text", ...(trusted.length ? { include_domains: trusted } : {}) });
      for (const hit of r.results ?? []) {
        found++;
        if (seenUrl.has(hit.url)) continue;
        try {
          const ex = await extractScholarship(hit.raw_content || hit.content || "", hit.url);
          if (!ex || ex.deadline < today() || seenName.has(normName(ex.name))) continue;
          const [row] = await db.insert(scholarships).values({
            track: "B", name: ex.name, provider: ex.provider, amount: ex.amount, deadline: ex.deadline,
            applyMode: "external", applyLink: ex.applyLink, documents: ex.documents, sourceUrl: hit.url,
            fetchedAt: new Date(), status: "needs_review",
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
  await db.insert(crawlRuns).values({ source: "tavily", itemsFound: found, itemsNew: added, errors });
  return { skipped: false, found, added, errors };
}

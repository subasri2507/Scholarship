/**
 * KAN-28: compare LLM tiers on saved scholarship pages.
 * Put pages in tests/fixtures/extraction/<name>.txt and the human-entered answer in <name>.json
 * ({"name","deadline","applyLink","minMarks","maxIncome"}). Run: npm run eval:extraction
 * Target: zero wrong deadlines and zero wrong links. Re-run after any prompt or model change.
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { extractScholarship, models, provider } from "../lib/llm";

const dir = "tests/fixtures/extraction";
if (!existsSync(dir)) { console.log(`No fixtures in ${dir}. Add <name>.txt + <name>.json pairs first.`); process.exit(0); }
if (!provider()) { console.log("Set GROQ_API_KEY or ANTHROPIC_API_KEY first."); process.exit(1); }
const names = readdirSync(dir).filter((f) => f.endsWith(".txt")).map((f) => f.slice(0, -4));
let wrongDeadline = 0, wrongLink = 0, total = 0, failed = 0;
for (const n of names) {
  const truth = JSON.parse(readFileSync(`${dir}/${n}.json`, "utf8"));
  total++;
  try {
    const r = await extractScholarship(readFileSync(`${dir}/${n}.txt`, "utf8"), truth.applyLink);
    if (!r) { failed++; console.log(n, "-> none"); continue; }
    const d = r.data;
    if (d.deadline !== truth.deadline) { wrongDeadline++; console.log(n, "deadline", d.deadline, "expected", truth.deadline); }
    if (d.applyLink !== truth.applyLink) { wrongLink++; console.log(n, "link", d.applyLink, "expected", truth.applyLink); }
  } catch (e) { failed++; console.log(n, "error", String(e).slice(0, 120)); }
}
console.log(`\nprovider=${provider()} fast=${models().extract} hard=${models().hard}\npages=${total} wrongDeadline=${wrongDeadline} wrongLink=${wrongLink} failed=${failed}`);
process.exit(wrongDeadline || wrongLink ? 1 : 0);

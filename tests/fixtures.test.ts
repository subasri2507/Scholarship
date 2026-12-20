import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isEligible, GENERIC_REASON, criteriaSummary, sanitizeReason, type Rule, type StudentProfile } from "../lib/matching";
import { deadlineProblem } from "../lib/llm";
import { isBlocked, robotsAllows } from "../lib/crawl";

const fx = JSON.parse(readFileSync("tests/fixtures/profiles.json", "utf8")) as {
  rules: Record<string, Rule>; profiles: (StudentProfile & { expect: string[] })[];
};

test("KAN-28: 40 hand-checked student profiles match exactly the expected scholarships", () => {
  assert.ok(fx.profiles.length >= 30);
  for (const p of fx.profiles) {
    const got = Object.entries(fx.rules).filter(([, r]) => isEligible(p, r)).map(([k]) => k).sort();
    assert.deepEqual(got, p.expect, `profile ${p.rollNo}`);
  }
});

test("KAN-26: reasons never mention income, category, marks, disability or gender", () => {
  for (const r of Object.values(fx.rules)) assert.equal(criteriaSummary(r), GENERIC_REASON);
  for (const bad of ["Your family income is within the limit", "Suits BC category students", "You scored 82% marks", "For students with disability", "Open to women", "Minority scholarship", "CGPA above 8"])
    assert.equal(sanitizeReason(bad), GENERIC_REASON, bad);
  assert.equal(sanitizeReason("A good fit for a third-year engineering student."), "A good fit for a third-year engineering student.");
});

test("KAN-32: extracted deadlines must be real, future and within 18 months", () => {
  assert.equal(deadlineProblem("2027-01-10", "2026-12-20"), null);
  assert.match(deadlineProblem("2027-02-31", "2026-12-20")!, /real date/);
  assert.match(deadlineProblem("2026-12-01", "2026-12-20")!, /passed/);
  assert.match(deadlineProblem("2031-01-01", "2026-12-20")!, /18 months/);
});

test("KAN-32: blocked domains and robots.txt are respected", async () => {
  assert.equal(isBlocked("https://www.example.com/a", ["example.com"]), true);
  assert.equal(isBlocked("https://other.org/a", ["example.com"]), false);
  assert.equal(isBlocked("not a url", []), true);
  const fakeFetch = (async () => new Response("User-agent: *\nDisallow: /private\n")) as unknown as typeof fetch;
  assert.equal(await robotsAllows("https://robots-test.example/private/x", fakeFetch), false);
  assert.equal(await robotsAllows("https://robots-test.example/public/x", fakeFetch), true);
});

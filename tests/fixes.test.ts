import { test } from "node:test";
import assert from "node:assert/strict";
import { todayIn } from "../lib/util";
import { safeHttpUrl } from "../lib/url";
import { authSecret } from "../lib/secret";
import { composeMatchEmail } from "../lib/email";

test("KAN-9: date is taken in Asia/Kolkata, not UTC", () => {
  // 20:00 UTC on 19 Dec is already 20 Dec 01:30 in India.
  assert.equal(todayIn("Asia/Kolkata", new Date("2026-12-19T20:00:00Z")), "2026-12-20");
  assert.equal(todayIn("UTC", new Date("2026-12-19T20:00:00Z")), "2026-12-19");
});

test("KAN-8: only http(s) links survive", () => {
  assert.equal(safeHttpUrl("javascript:alert(1)"), null);
  assert.equal(safeHttpUrl("data:text/html,x"), null);
  assert.equal(safeHttpUrl("not a url"), null);
  assert.ok(safeHttpUrl("https://scholarships.gov.in/apply"));
});

test("KAN-8: unsafe links are not rendered in emails", () => {
  const mail = composeMatchEmail({ name: "A", rollNo: "21CS001" }, [{
    id: 1, track: "B", name: "X Scholarship", provider: "", amount: "", deadline: "2027-01-01",
    applyLink: "javascript:alert(1)", applyInstructions: null, documents: [], sourceUrl: "data:text/html,x", reason: "r",
  }]);
  assert.ok(!mail.html.includes("javascript:") && !mail.text.includes("javascript:") && !mail.html.includes("data:text"));
});

test("KAN-4: production refuses a missing or placeholder AUTH_SECRET", () => {
  const env = process.env as Record<string, string | undefined>;
  const old = { n: env.NODE_ENV, s: env.AUTH_SECRET };
  try {
    env.NODE_ENV = "production";
    delete env.AUTH_SECRET;
    assert.throws(() => authSecret());
    env.AUTH_SECRET = "dev-only-secret";
    assert.throws(() => authSecret());
    env.AUTH_SECRET = "x".repeat(40);
    assert.equal(authSecret(), "x".repeat(40));
  } finally { env.NODE_ENV = old.n; env.AUTH_SECRET = old.s; }
});

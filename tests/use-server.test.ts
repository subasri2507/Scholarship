import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Next.js rejects any non-async-function export from a "use server" file, and only at request time.
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

test('"use server" files export only async functions (or types)', () => {
  for (const f of walk("app")) {
    const src = readFileSync(f, "utf8");
    if (!/^\s*["']use server["']/.test(src)) continue;
    const bad = src.split("\n").filter((l) => /^export\s+(const|let|var|function\s|default)/.test(l) && !/^export\s+async\s+function/.test(l));
    assert.deepEqual(bad, [], `${f} has non-async exports`);
  }
});

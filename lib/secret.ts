const PLACEHOLDERS = new Set(["", "change-me-to-a-long-random-string", "dev-only-secret"]);

/** KAN-4: never fall back to a known secret in production. */
export function authSecret(): string {
  const s = process.env.AUTH_SECRET ?? "";
  if (process.env.NODE_ENV === "production") {
    if (PLACEHOLDERS.has(s) || s.length < 32) {
      throw new Error("AUTH_SECRET must be set to a random value of at least 32 characters in production.");
    }
    return s;
  }
  return s || "dev-only-secret";
}

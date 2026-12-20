/** KAN-8: only http(s) links may reach the database or an email. */
export function safeHttpUrl(v: string | null | undefined): string | null {
  if (!v) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch { return null; }
}

/** KAN-15: redirect targets must be same-site relative paths ("/x"), never "//host", "/\host" or absolute URLs. */
export function safeNext(v: FormDataEntryValue | string | null | undefined, fallback: string): string {
  const s = typeof v === "string" ? v : "";
  return /^\/(?![\/\\])[^\s\\]*$/.test(s) && !s.includes("://") ? s : fallback;
}

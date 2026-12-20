type Headers = { get(name: string): string | null };

/**
 * KAN-20: only headers set by a trusted platform proxy are used. Plain X-Forwarded-For is client-controlled
 * unless a proxy overwrites it, so it is NOT trusted by default. Returns null when no trusted IP is available.
 * Set TRUSTED_IP_HEADER (e.g. "x-real-ip") if you run behind your own proxy that overwrites that header.
 */
export function trustedClientIp(h: Headers, env: Record<string, string | undefined> = process.env): string | null {
  const names = [env.TRUSTED_IP_HEADER, "x-vercel-forwarded-for"].filter(Boolean) as string[];
  for (const n of names) {
    const v = h.get(n)?.split(",")[0]?.trim();
    if (v) return v.slice(0, 64);
  }
  return null;
}

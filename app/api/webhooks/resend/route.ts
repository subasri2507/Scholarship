import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { emailLog } from "@/lib/schema";

// Svix-style signature verification (Resend webhooks).
function verify(body: string, h: Headers, secret: string) {
  const id = h.get("svix-id"), ts = h.get("svix-timestamp"), sig = h.get("svix-signature");
  if (!id || !ts || !sig) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64");
  return sig.split(" ").some((p) => {
    const v = p.split(",")[1] ?? "";
    return v.length === expected.length && timingSafeEqual(Buffer.from(v), Buffer.from(expected));
  });
}

const MAP: Record<string, string> = {
  "email.delivered": "delivered", "email.bounced": "bounced", "email.complained": "complained", "email.opened": "opened",
};

export async function POST(req: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return new Response("Not configured", { status: 503 });
  const body = await req.text();
  if (!verify(body, req.headers, secret)) return new Response("Bad signature", { status: 401 });
  const evt = JSON.parse(body);
  const status = MAP[evt.type];
  if (status && evt.data?.email_id) {
    const db = await getDb();
    await db.update(emailLog).set({ deliveryStatus: status }).where(eq(emailLog.providerMessageId, evt.data.email_id));
  }
  return Response.json({ ok: true });
}

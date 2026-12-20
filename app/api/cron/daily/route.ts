import { closeExpired, processReminders } from "@/lib/service";
import { runCrawl } from "@/lib/crawl";
import { syncStudents } from "@/lib/student-source";

export const maxDuration = 300;

// Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. One trigger fans out the daily steps.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const out: Record<string, unknown> = {};
  for (const [name, fn] of Object.entries({
    sync: syncStudents, closed: closeExpired, crawl: () => runCrawl(), reminders: processReminders,
  })) {
    try { out[name] = await fn(); } catch (e) { out[name] = { error: e instanceof Error ? e.message : String(e) }; console.error("cron step failed", name, e); }
  }
  return Response.json(out);
}

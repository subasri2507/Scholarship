import { closeExpired, processReminders } from "@/lib/service";
import { runCrawl } from "@/lib/crawl";
import { syncStudents } from "@/lib/student-source";
import { logEvent, sendAlert } from "@/lib/alert";
import { getDb } from "@/lib/db";
import { emailDrafts } from "@/lib/schema";
import { and, eq, gte } from "drizzle-orm";

export const maxDuration = 300;

// Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. One trigger fans out the daily steps.
// KAN-29: any failed step (or a skipped crawl in production) alerts someone and returns 500 so Vercel Cron shows a failure.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const out: Record<string, unknown> = {};
  const problems: string[] = [];
  for (const [name, fn] of Object.entries({
    sync: syncStudents, closed: closeExpired, crawl: () => runCrawl(), reminders: processReminders,
  })) {
    try { out[name] = await fn(); logEvent("info", "cron.step_ok", { step: name }); }
    catch (e) { const m = e instanceof Error ? e.message : String(e); out[name] = { error: m }; problems.push(`${name}: ${m}`); logEvent("error", "cron.step_failed", { step: name, error: m }); }
  }
  const crawl = out.crawl as { skipped?: boolean; errors?: string[] } | undefined;
  if (crawl?.skipped && process.env.NODE_ENV === "production") problems.push("crawl: skipped because API keys are not configured");
  if (crawl?.errors?.length) problems.push(`crawl: ${crawl.errors.length} error(s), first: ${crawl.errors[0]}`);
  try {
    const db = await getDb();
    const failed = await db.select({ id: emailDrafts.id }).from(emailDrafts)
      .where(and(eq(emailDrafts.status, "failed"), gte(emailDrafts.createdAt, new Date(Date.now() - 24 * 3600_000))));
    if (failed.length) problems.push(`email: ${failed.length} draft(s) failed to send in the last 24 hours`);
  } catch (e) { problems.push(`email check: ${e instanceof Error ? e.message : e}`); }
  if (problems.length) {
    await sendAlert("Daily job needs attention", problems.join("\n"));
    return Response.json({ ...out, problems }, { status: 500 });
  }
  return Response.json(out);
}

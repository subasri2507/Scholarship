import { requireUser } from "@/lib/auth";
import { saveSettings } from "@/app/actions";
import { getSetting, DEFAULT_QUERIES } from "@/lib/util";
import { Page } from "@/app/ui";
import { provider } from "@/lib/llm";
import { emailProvider } from "@/lib/email";

export default async function Settings() {
  await requireUser(["admin"]);
  const autoSend = await getSetting("autoSend", false);
  const queries = await getSetting<string[]>("searchQueries", DEFAULT_QUERIES);
  const domains = await getSetting<string[]>("trustedDomains", []);
  const blocked = await getSetting<string[]>("blockedDomains", []);
  return (
    <Page title="Settings">
      <form action={saveSettings} className="card space-y-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="autoSend" defaultChecked={autoSend} /> Send emails automatically without staff approval (keep off during the pilot)</label>
        <div><label className="label">Crawler search queries (one per line)</label><textarea className="input" name="queries" rows={5} defaultValue={queries.join("\n")} /></div>
        <div><label className="label">Trusted domains to restrict the search to (one per line, optional)</label><textarea className="input" name="domains" rows={3} defaultValue={domains.join("\n")} /></div>
        <div><label className="label">Blocked domains: scraping not allowed, add those scholarships by hand (one per line)</label><textarea className="input" name="blocked" rows={3} defaultValue={blocked.join("\n")} /></div>
        <button className="btn">Save</button>
      </form>
      <div className="card text-sm text-slate-600">
        <b>Integrations</b>: LLM {provider() ? `configured (${provider()})` : "not set (rules-only ranking)"} · Search {process.env.TAVILY_API_KEY || process.env.BRAVE_API_KEY ? "configured" : "not set (crawl skipped)"} · Email {emailProvider() ? `configured (${emailProvider()})` : "not set (dev mode: emails are logged, not sent)"}
      </div>
    </Page>
  );
}

import { emailProvider, sendEmail } from "./email";

/** KAN-29: one JSON line per event so a log drain / error tracker can pick it up. */
export function logEvent(level: "info" | "warn" | "error", event: string, data: Record<string, unknown> = {}) {
  const line = JSON.stringify({ level, event, at: new Date().toISOString(), ...data });
  (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(line);
}

/** Alerts go to ALERT_EMAIL (Resend) and/or ALERT_WEBHOOK_URL (Slack-style {text}). Never throws. */
export async function sendAlert(subject: string, detail: string): Promise<{ delivered: boolean }> {
  logEvent("error", "alert", { subject, detail: detail.slice(0, 2000) });
  let delivered = false;
  const text = `${subject}\n\n${detail}`.slice(0, 3500);
  try {
    const hook = process.env.ALERT_WEBHOOK_URL;
    if (hook) { const r = await fetch(hook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) }); delivered ||= r.ok; }
  } catch (e) { logEvent("warn", "alert.webhook_failed", { error: String(e) }); }
  try {
    const to = process.env.ALERT_EMAIL;
    if (to && emailProvider()) {
      await sendEmail(to, `[Scholarship Agent] ${subject}`, text, `<pre style="font-family:inherit">${text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!))}</pre>`, `alert-${Date.now()}`);
      delivered = true;
    }
  } catch (e) { logEvent("warn", "alert.email_failed", { error: String(e) }); }
  return { delivered };
}

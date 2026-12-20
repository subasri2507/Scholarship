import { Resend } from "resend";
import nodemailer from "nodemailer";
import { esc, optOutUrl } from "./util";
import { safeHttpUrl } from "./url";

export type EmailItem = {
  id: number; track: string; name: string; provider: string; amount: string; deadline: string | null;
  applyLink: string | null; applyInstructions: string | null; documents: string[]; sourceUrl: string | null;
  reason: string;
};

const fmtDate = (d: string | null) =>
  d ? new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "Not stated";

/** All facts (deadline, amount, link) come from database fields. Only `reason` is model-written. */
export function composeMatchEmail(student: { name: string; rollNo: string }, rawItems: EmailItem[], reminder = false) {
  const items = rawItems.map((i) => ({ ...i, applyLink: safeHttpUrl(i.applyLink), sourceUrl: safeHttpUrl(i.sourceUrl) }));
  const a = items.filter((i) => i.track === "A");
  const b = items.filter((i) => i.track === "B");
  const subject = reminder
    ? `Reminder: ${items.length} scholarship deadline${items.length > 1 ? "s" : ""} coming up`
    : `Scholarships you may be eligible for: ${items.length} open now`;
  const t: string[] = [];
  const h: string[] = [];
  const push = (text: string, html?: string) => { t.push(text); h.push(html ?? `<p>${esc(text)}</p>`); };

  push(`Dear ${student.name},`);
  push(reminder
    ? "This is a reminder about scholarships with deadlines coming up that you have not yet applied for."
    : "The scholarship cell has found scholarships that you may be eligible for, based on the details held by the college.");

  if (a.length) {
    push("COLLEGE SCHOLARSHIPS (management approval required)", "<h3>College scholarships (management approval required)</h3>");
    for (const i of a) {
      push(
        `- ${i.name}\n  Amount: ${i.amount || "See details"}\n  Last date: ${fmtDate(i.deadline)}\n  How to apply: ${i.applyInstructions || "Submit your application at the college scholarship office."}${i.applyLink ? `\n  Link: ${i.applyLink}` : ""}\n  Why: ${i.reason}`,
        `<p><b>${esc(i.name)}</b><br>Amount: ${esc(i.amount || "See details")}<br>Last date: <b>${esc(fmtDate(i.deadline))}</b><br>How to apply: ${esc(i.applyInstructions || "Submit your application at the college scholarship office.")}${i.applyLink ? `<br>Link: <a href="${esc(i.applyLink)}">${esc(i.applyLink)}</a>` : ""}<br><i>${esc(i.reason)}</i></p>`,
      );
    }
  }
  if (b.length) {
    push("EXTERNAL SCHOLARSHIPS (apply directly on the provider's site)", "<h3>External scholarships (apply directly on the provider's site)</h3>");
    for (const i of b) {
      const docs = i.documents.length ? i.documents.join(", ") : "See the official notice";
      push(
        `- ${i.name}${i.provider ? ` (${i.provider})` : ""}\n  Amount: ${i.amount || "See details"}\n  Last date: ${fmtDate(i.deadline)}\n  Apply at: ${i.applyLink ?? "see source"}\n  Documents: ${docs}${i.sourceUrl ? `\n  Source: ${i.sourceUrl}` : ""}\n  Why: ${i.reason}`,
        `<p><b>${esc(i.name)}</b>${i.provider ? ` (${esc(i.provider)})` : ""}<br>Amount: ${esc(i.amount || "See details")}<br>Last date: <b>${esc(fmtDate(i.deadline))}</b><br>Apply at: ${i.applyLink ? `<a href="${esc(i.applyLink)}">${esc(i.applyLink)}</a>` : "see source"}<br>Documents: ${esc(docs)}${i.sourceUrl ? `<br>Source: <a href="${esc(i.sourceUrl)}">${esc(i.sourceUrl)}</a>` : ""}<br><i>${esc(i.reason)}</i></p>`,
      );
    }
  }
  push("Please verify all details on the official site or notice before applying. This email does not guarantee any award.");
  push("For help, reply to this email or visit the scholarship cell.");
  const link = optOutUrl(student.rollNo);
  push(`To stop receiving these emails: ${link}`, `<p style="font-size:12px;color:#666">To stop receiving these emails, <a href="${esc(link)}">unsubscribe here</a>.</p>`);
  return { subject, text: t.join("\n\n"), html: `<div style="font-family:Arial,sans-serif;max-width:640px">${h.join("")}</div>` };
}

export function composeStatusEmail(student: { name: string; rollNo: string }, scholarship: string, status: string, remarks: string | null) {
  const label = status.replace(/_/g, " ");
  const text = `Dear ${student.name},\n\nThe status of your application for "${scholarship}" is now: ${label}.${remarks ? `\n\nRemarks from management: ${remarks}` : ""}\n\nTo stop receiving these emails: ${optOutUrl(student.rollNo)}`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:640px"><p>Dear ${esc(student.name)},</p><p>The status of your application for <b>${esc(scholarship)}</b> is now: <b>${esc(label)}</b>.</p>${remarks ? `<p>Remarks from management: ${esc(remarks)}</p>` : ""}<p style="font-size:12px;color:#666"><a href="${esc(optOutUrl(student.rollNo))}">Unsubscribe</a></p></div>`;
  return { subject: `Application update: ${scholarship} is ${label}`, text, html };
}

export type EmailProvider = "smtp" | "resend" | null;
/** SMTP (for example Gmail with an app password) wins if configured, then Resend, else nothing is sent. */
export function emailProvider(): EmailProvider {
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) return "smtp";
  if (process.env.RESEND_API_KEY) return "resend";
  return null;
}

/** Sends via SMTP or Resend when configured; otherwise records a dev message (nothing leaves the machine). */
export async function sendEmail(to: string, subject: string, text: string, html: string, idempotencyKey: string, unsubscribeUrl?: string) {
  const p = emailProvider();
  if (!p) {
    console.log(`[dev-email] to=${to} subject="${subject}"`);
    return { id: `dev-${idempotencyKey}` };
  }
  if (p === "smtp") {
    const port = Number(process.env.SMTP_PORT ?? 465);
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port, secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: (process.env.SMTP_PASS ?? "").replace(/\s+/g, "") },
    });
    const info = await transport.sendMail({
      from: process.env.EMAIL_FROM ?? process.env.SMTP_USER, to, subject, text, html,
      replyTo: process.env.EMAIL_REPLY_TO || undefined,
      headers: unsubscribeUrl ? { "List-Unsubscribe": `<${unsubscribeUrl}>` } : undefined,
    });
    return { id: info.messageId ?? idempotencyKey };
  }
  const resend = new Resend(process.env.RESEND_API_KEY);
  const { data, error } = await resend.emails.send(
    { from: process.env.EMAIL_FROM ?? "onboarding@resend.dev", to, subject, text, html,
      replyTo: process.env.EMAIL_REPLY_TO || undefined,
      headers: unsubscribeUrl ? { "List-Unsubscribe": `<${unsubscribeUrl}>` } : undefined },
    { idempotencyKey },
  );
  if (error) throw new Error(error.message);
  return { id: data?.id ?? idempotencyKey };
}

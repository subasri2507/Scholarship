import { test } from "node:test";
import assert from "node:assert/strict";
import { emailProvider, sendEmail } from "../lib/email";

const KEYS = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "RESEND_API_KEY"];
const clear = () => KEYS.forEach((k) => delete process.env[k]);

test("email provider: none, resend, smtp (smtp wins)", async () => {
  clear();
  assert.equal(emailProvider(), null);
  assert.deepEqual(await sendEmail("a@x.test", "s", "t", "<p>t</p>", "k1"), { id: "dev-k1" }); // logged only
  process.env.RESEND_API_KEY = "re_test";
  assert.equal(emailProvider(), "resend");
  process.env.SMTP_HOST = "smtp.gmail.com";
  assert.equal(emailProvider(), "resend", "SMTP needs host, user and pass");
  process.env.SMTP_USER = "me@gmail.test"; process.env.SMTP_PASS = "abcd efgh ijkl mnop";
  assert.equal(emailProvider(), "smtp");
  clear();
});

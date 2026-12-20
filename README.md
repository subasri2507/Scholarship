# Scholarship Agent

Next.js (App Router, TypeScript) implementation of `spec.md` / `plan.md`: staff look up a roll number, the app finds eligible
college (Track A) and external (Track B) scholarships with hard SQL/JS rules, drafts an email, and sends it after staff approval.

## Run locally
```
npm install
npm run seed      # embedded Postgres (PGlite) in .data/, demo users + students + scholarships
npm run dev       # http://localhost:3000
npm test          # unit and database tests
```
Seed logins (set `SEED_PASSWORD`, otherwise a random password is saved to `.data/seed-credentials.txt`): `admin@college.test`, `management@college.test`, `staff@college.test`.
Demo roll numbers: `21CS001`, `21CS002`, `21EC001`, `21ME001` (no consent).

LLM: set `GROQ_API_KEY` (free tier) or `ANTHROPIC_API_KEY`; Groq is used if both are set (override with `LLM_PROVIDER`). Search: `TAVILY_API_KEY`, with `BRAVE_API_KEY` as backup.
Alerts for failed cron steps, crawler errors, failed sends and unusual bulk lookups go to `ALERT_EMAIL` (needs Resend) and/or `ALERT_WEBHOOK_URL`, and the cron route returns HTTP 500 so Vercel shows the failure.
Data residency and the open encryption decision: `docs/data-protection.md`. Extraction accuracy check: `npm run eval:extraction`.

With no API keys the app still works: ranking is rules-only, emails are logged to the console (not sent), the crawler is skipped.

## Deploy on Vercel
Set env vars (see `.env.example`): `DATABASE_URL` (Neon/Supabase Postgres; tables are created on first request), `AUTH_SECRET`, `APP_BASE_URL`,
`CRON_SECRET`, `ANTHROPIC_API_KEY`, `TAVILY_API_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET`.
Do not run the demo seed against production (it refuses unless `--force` and `SEED_PASSWORD` are given); create real users with `PASSWORD=... npm run create-user -- you@college.edu admin`. Use separate databases for Preview.
`vercel.json` runs `/api/cron/daily` once a day (student sync, close expired, crawl, reminders). Resend webhook: `/api/webhooks/resend`.

## Where things are
- `lib/matching.ts` eligibility rules, `lib/service.ts` lookup/draft/send/reminders/bulk, `lib/email.ts` templates (facts come from DB fields only),
  `lib/llm.ts` Claude ranking and extraction (Zod-validated), `lib/crawl.ts` Track B crawler, `lib/student-source.ts` student sync.
- Roles: staff (lookup, queue, Track B review), management (Track A, applications), admin (everything, dashboard, audit, settings).
- Bulk runs are resumable steps driven by `/api/bulk/[id]`, so each call stays within serverless time limits.

## Loading real students
Sign in as admin, open **Import students**, and upload a CSV, or a Word `.docx` whose first table is the student list (header row first).
Common headings are recognised (Roll No, Student Name, Email ID, Programme, Department, Year of Study, Percentage, Community, Sex, Family Income, Consent ...).
Students without a consent value are imported as **no consent** and are never emailed until consent is recorded.

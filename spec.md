# Scholarship Agent: Technical Spec (Next.js on Vercel)

Status: specification only, no code written
Date: 2026-12-20
Builds on: plan.md (two tracks: college scholarships with management approval, and external scholarships students apply for themselves)

---

## 1. Purpose

A web app, deployed on Vercel, where college staff enter a student roll number and the system:
1. Reads the student's details from the college database.
2. Finds open scholarships the student is eligible for, from college scholarships (Track A) and external scholarships (Track B).
3. Drafts an email and, after staff approval, sends it to the student.
4. Tracks applications for college scholarships through management approval.

---

## 2. Users and roles

| Role | Can do |
|---|---|
| Admin | Everything: users, settings, sources, all data |
| Management | Create and publish college scholarships, approve or reject student applications |
| Staff (scholarship cell) | Look up roll numbers, review and approve emails, verify external scholarships |
| Student (v2, optional) | View own matches, mark "applied" or "not interested", opt out of emails |

Access is department-scoped where required. Every lookup and send is logged against the user.

---

## 3. Functional requirements

### 3.1 Roll number lookup
- FR-1: Staff enter one roll number, or upload a CSV for a bulk run.
- FR-2: The system validates the format and checks the student exists and has email consent.
- FR-3: Result page shows the student summary (limited fields), matched scholarships split into Track A and Track B, and a draft email.
- FR-4: Bulk runs execute in the background and show progress and per-student status.

### 3.2 Scholarship catalogue
- FR-5: Track A: management creates a scholarship with name, amount, seats, deadline, how to apply, documents, and eligibility rules. Status: draft, published, closed.
- FR-6: Track B: a daily job collects external scholarships. Each new item lands as "needs review". Staff verify it, edit if needed, then publish. Only published items can appear in emails.
- FR-7: Each scholarship stores source link and the date it was fetched.
- FR-8: Expired scholarships are closed automatically after the deadline.

### 3.3 Matching
- FR-9: Hard rules decide eligibility in the database query: deadline open, income limit, minimum marks, category, course, year, state, gender, and any other structured rule.
- FR-10: The LLM only ranks the eligible list and writes a short reason per match, using supplied fields only.
- FR-11: Scholarships already emailed or applied for are excluded (reminders are the exception).

### 3.4 Email
- FR-12: Email has two sections: college scholarships (management approval required, apply via college) and external scholarships (apply directly, link and documents listed).
- FR-13: All deadlines, amounts and links are filled from database fields, never from LLM free text.
- FR-14: Drafts go to a review queue. Staff approve, edit or reject. Automatic sending is a setting that is off by default.
- FR-15: Every email has an unsubscribe/opt-out link. Opted-out students are never emailed.
- FR-16: Reminders go out 7 days and 2 days before a deadline for scholarships the student has not applied for.

### 3.5 Application tracking (Track A)
- FR-17: Student application statuses: applied, under_review, more_info_needed, approved, rejected.
- FR-18: Management reviews applications in a queue, adds remarks and changes status. The student receives a status email.

### 3.6 Admin and reporting
- FR-19: Dashboard: emails sent, opens/bounces, applications by status, upcoming deadlines, crawler health.
- FR-20: Audit log viewer (who looked up which roll number, who approved which email).

---

## 4. Non-functional requirements

- Privacy: follow the DPDP Act. Collect and show only needed fields. Sensitive fields (income, category, disability) are never written in email bodies or sent to the LLM unless required for ranking, and then only as coarse values (for example "income band").
- Security: login required for every page and API; role-based access; secrets only in environment variables; rate limits on lookups; no direct student-database access from the browser.
- Reliability: a failed email, crawl or LLM call must retry and must not send duplicates (idempotency keys).
- Performance: single roll-number lookup shows matches in a few seconds; draft email generation may take longer and shows a loading state.
- Accessibility and devices: works on mobile and desktop browsers.
- Data residency: choose database and hosting regions in India if the college requires it.
- Observability: structured logs, error tracking, and alerts on crawler or email failure.

---

## 5. Architecture on Vercel

```
Browser (staff/management)
   |
Next.js app (App Router) on Vercel
   |-- Pages and Server Actions (UI)
   |-- Route handlers (API, webhooks)
   |-- Cron routes (scheduled jobs)
   |-- Background workflow for bulk runs
   |
   +-- Postgres (scholarships, applications, logs, student cache)
   +-- Student source adapter (college DB or API)
   +-- Search API (Tavily, Brave as backup)
   +-- LLM provider (Claude via AI SDK)
   +-- Email provider (webhooks for delivery events)
   +-- Object storage (CSV uploads, documents)
```

### 5.1 Key choices

| Concern | Choice | Notes |
|---|---|---|
| Framework | Next.js (App Router, TypeScript) | Deployed on Vercel |
| UI | Tailwind CSS with a component library (shadcn/ui) | Fast admin screens |
| Auth | Auth.js (or Clerk) with role claims | College Google/Microsoft sign-in if available |
| Database | Managed Postgres through the Vercel Marketplace (Neon or Supabase) | Choose an India or nearest region |
| ORM and migrations | Drizzle or Prisma | One tool only |
| LLM access | Vercel AI SDK calling Claude (directly or through Vercel AI Gateway) | Structured output validated with Zod |
| Search | Tavily primary, Brave backup | Google Custom Search is closed to new customers; Bing API is retired |
| Email | Resend or Amazon SES, React Email templates | Delivery webhooks update the email log |
| Scheduling | Vercel Cron Jobs | Calls protected route handlers |
| Long jobs | Vercel's durable workflow/queue feature, or a queue service | See 5.3 |
| Files | Vercel Blob (or S3) | CSV uploads |
| Errors and monitoring | Vercel observability plus an error tracker | |

### 5.2 Student data access
The student database location is unknown (open question). The app defines one "student source" interface with two possible implementations:
- Direct read-only connection or view to the college database (requires network access from Vercel; the college must allow it, usually by IP allow-list or a secure tunnel, which may be hard on fixed-IP rules since Vercel functions do not have a fixed IP by default).
- A college-hosted read-only API, or a scheduled sync of needed fields into our own Postgres.

Recommendation: sync only the needed fields into our Postgres on a schedule (or via API), so the app never depends on a live connection to the college network, and student data is limited to what the app needs.

### 5.3 Serverless constraints and how the design handles them
- Functions have time limits, and no process stays running between requests. Therefore:
  - No long-running worker like Celery. Bulk runs and crawls are split into small steps run by a durable workflow or queue, with each step finishing within the function time limit.
  - No headless browser (Playwright) inside Vercel functions by default. Page reading uses Tavily extract. Pages that cannot be read this way are added manually or handled by a separate small service later.
  - Cron jobs only trigger work. They enqueue steps and return quickly.
- All jobs are idempotent and resumable (safe to retry).
- Exact limits, plan features (cron frequency, function duration, queue availability) must be checked against the chosen Vercel plan before build. This is a decision gate in Phase 0.

---

## 6. Data model

| Table | Key fields |
|---|---|
| users | id, email, role, department, active |
| students | roll_no, name, email, course, branch, year, marks, category, gender, state, income_band, disability, minority, email_consent, opted_out, synced_at |
| scholarships | id, track (A/B), name, provider, amount, deadline, apply_mode, apply_link, documents, source_url, fetched_at, status (draft, needs_review, published, closed), verified_by, verified_at |
| eligibility_rules | scholarship_id, min_marks, max_income, categories[], courses[], years[], states[], gender, notes |
| applications | id, student_id, scholarship_id, status, submitted_at, reviewed_by, remarks |
| email_drafts | id, student_id, scholarship_ids[], body_snapshot, status (pending, approved, rejected, sent, failed), approved_by |
| email_log | id, draft_id, provider_message_id, sent_at, delivery_status |
| reminders | id, student_id, scholarship_id, due_at, sent_at |
| crawl_runs | id, started_at, source, items_found, items_new, errors |
| audit_log | id, user_id, action, subject, timestamp, metadata |

Uniqueness rules: one (student, scholarship) pair is emailed once; one reminder per (student, scholarship, offset).

---

## 7. Main flows

### 7.1 Lookup and email
1. Staff submit a roll number.
2. App checks role and rate limit, loads the student, checks consent.
3. Database query returns eligible, open, not-yet-sent scholarships.
4. LLM (Sonnet) ranks them and writes reasons from supplied fields.
5. Template builds the email; the draft is saved as pending.
6. Staff approve; the email provider sends; the log is written; reminders are scheduled.

### 7.2 Daily external scholarship collection
1. Cron triggers the crawl at a quiet hour.
2. For each saved query and trusted domain, search via Tavily.
3. Each result's page text goes to the LLM (Haiku) with a strict schema (name, provider, amount, deadline, apply link, income limit, categories, courses, states, documents).
4. Results that fail validation, lack a deadline or link, or are expired are dropped. Duplicates are matched by URL and normalized name.
5. New items are saved as "needs review"; staff are notified.

### 7.3 College scholarship application
1. Management publishes a scholarship.
2. Matched students are emailed (after approval).
3. Student applies by the college's method (see open questions).
4. Management updates the status; the student gets a status email.

### 7.4 Reminders
Daily cron finds reminders that are due, re-checks the student has not applied or opted out, and sends them.

---

## 8. LLM usage

| Task | Model | Input | Output |
|---|---|---|---|
| Extract scholarship fields from a page | Claude Haiku 5.5 | Page text | Validated JSON |
| Rank matches and write reasons | Claude Sonnet 5.5 | Coarse student profile and candidate list | Ordered list with short reasons |
| Hard or low-confidence cases | Claude Opus 5.5 | Same as above | Same |

Rules
- Structured outputs are validated; invalid output is retried once, then flagged for human review.
- The model never changes deadlines, amounts or links.
- Prompts and model versions are stored with each run for audit.
- A test set (50-100 scholarship pages, 30-50 student profiles) is run before launch and after any prompt or model change.

---

## 9. Pages (UI)

| Page | Purpose |
|---|---|
| Login | Sign in |
| Lookup | Roll number input and bulk CSV upload |
| Student result | Summary, matches by track, draft email, approve/edit/reject |
| Email queue | All pending drafts |
| Scholarships | List, filter, create, verify, close |
| Review (Track B) | New crawled items awaiting verification |
| Applications | Management queue for Track A |
| Dashboard | Counts, deadlines, crawler status |
| Audit log | Searchable history |
| Settings | Sources, search queries, email templates, auto-send toggle |
| Opt-out page | Public page reached from the email link |

---

## 10. Integrations and configuration

Environment variables (names only, set in Vercel per environment): database URL, auth secret, LLM API key, search API key, email API key and webhook secret, cron secret, app base URL.

Environments: Development, Preview (test data only, never real student data), Production. Preview deployments must not have access to the production student data or send real emails.

Cron routes verify a secret, so nobody can trigger them from outside.

---

## 11. Security and privacy checklist

- Role checks on every server action and route, not just in the UI.
- Student fields returned to the browser are limited to what the page needs.
- No sensitive values in URLs, logs or email bodies.
- Webhook signatures verified for the email provider.
- Rate limit lookups per user; alert on bulk or unusual lookups.
- Sources are checked for scraping permission; unknown domains stay "needs review".
- Data retention: define how long email drafts, logs and student cache are kept; delete on request where required.
- Sender domain set up with SPF, DKIM and DMARC.
- Consent record kept for each student.

---

## 12. Delivery plan

| Phase | Work | Done when |
|---|---|---|
| 0 | Answer open questions; confirm Vercel plan limits; confirm student data access method; set up sender domain | Decisions signed off |
| 1 | Project setup, auth and roles, database, student source adapter | Staff can sign in and look up a roll number |
| 2 | Track A: scholarship entry, rules, matching | Correct matches for the test profiles |
| 3 | Email drafts, review queue, sending, logs, opt-out | Test emails delivered and logged |
| 4 | Application tracking and management approval | Full college scholarship flow works |
| 5 | Daily crawl, LLM extraction, review screen | Verified external scholarships appear |
| 6 | LLM ranking, reminders, dashboard, audit log | Pilot-ready |
| 7 | Pilot with one department, fix issues, then roll out | Pilot success criteria met |

---

## 13. Acceptance criteria for the pilot

- Matching on the hand-checked test profiles: no wrongly included or missed scholarships.
- Extraction on the test pages: deadlines and apply links correct in all published items.
- No email sent to a student without consent, to an opted-out student, or twice for the same scholarship.
- Every email and lookup appears in the audit log.
- Bulk run of the pilot batch completes without manual retries.

---

## 14. Risks specific to this deployment

| Risk | Mitigation |
|---|---|
| Function time limits break long jobs | Small resumable steps through a durable workflow/queue |
| College database not reachable from Vercel | Sync needed fields into our Postgres, or use a college API |
| Playwright not practical on serverless | Use search/extract API; manual entry fallback |
| Cron too infrequent on a lower plan | Check plan; use one daily trigger that fans out work |
| Preview deployments leak real data | Separate databases and keys per environment |
| LLM cost or latency grows | Haiku for bulk, cache results, crawl once a day |
| Wrong facts in emails | Facts from the database only, human review during pilot |

---

## 15. Open questions

1. What is the student database system, and can Vercel reach it, or will we sync a copy?
2. Which Vercel plan will be used (affects cron, function duration and queue features)?
3. Which login should staff use (college Google or Microsoft account, or email and password)?
4. How do students apply for college scholarships today (paper, portal, email)? Should the app collect applications, or only track them?
5. Who approves what: the email, the student's application, or both?
6. Expected size: number of students, and emails per day or week?
7. Have students given consent to be emailed, and which address will be used?
8. Should students get a login in v2, or stay email-only?
9. Languages needed for the emails and the UI?
10. Database region and data-residency requirement?
11. Budget for LLM, search API, email, and database per month?
12. Which external scholarship sources and states are in focus?

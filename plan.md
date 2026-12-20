# Scholarship Fetching Agent: Project Plan

Status: planning only (nothing is built yet)
Date: 2026-12-20

---

## 1. Goal

Give the agent a student's roll number. It will:

1. Look up the student's details in the college database.
2. Find scholarships the student can apply for, from two tracks:
   - Track A, college scholarships: scholarships that run through the college and need college management approval.
   - Track B, external scholarships: scholarships the student applies for on their own (government, corporate/CSR, NGOs, foundations).
3. Match the student to the scholarships they are eligible for.
4. Send the student an email with their matches, saying clearly how to apply for each one.

---

## 2. Scope

In scope
- Roll number input: single, or a bulk list/CSV
- Student lookup, eligibility matching, email drafting and sending
- Daily collection of external scholarships
- Admin or management screen to add college scholarships and approve applications and emails
- Sent-email log, plus deadline reminders

Out of scope for v1
- Filling in external applications for the student
- Payment or disbursement of money
- Mobile app
- Student chat (can come in v2)

---

## 3. The two tracks

| | Track A: college scholarships | Track B: external scholarships |
|---|---|---|
| Who applies | Student applies through the college | Student applies on the provider's own site |
| Approval | College management approves | None from the college (optionally, a verification letter or bonafide certificate) |
| Source of data | Added by admin or management | Found by the daily crawler |
| Trust level | Fully trusted | Needs a verification check before it goes into an email |
| Email says | "Submit your application at the college office or portal by (date). Management approval is required." | "Apply directly at (link) by (date). Documents needed: ..." |

Track A approval flow
1. Management or admin creates the scholarship, with its criteria, seats, amount and deadline.
2. The agent matches students and emails the shortlist.
3. The student submits an application (form, portal or office).
4. Management reviews it: approve, reject or ask for more documents. Status is saved in the database.
5. The student gets a status email.

Statuses: `draft` -> `published` -> `applied` -> `under_review` -> `approved` / `rejected` / `more_info_needed`

---

## 4. Architecture

```
Roll no -> Agent orchestrator -> Student DB (read only)
                  |
                  +-> Scholarship store <- Daily crawler (search API + LLM extraction)
                  |        ^
                  |        +-- Admin portal (Track A entries, Track B review)
                  v
          Eligibility matcher (SQL rules, then LLM ranking)
                  v
          Email composer (template + LLM-written reasons)
                  v
          Review queue (v1) -> Email service -> Sent log + reminders
```

Main design decision: the agent never searches the web live for each student. A daily crawler fills our own scholarship store. A lookup only reads from our own data, so it is fast, cheap, repeatable and auditable.

---

## 5. Recommended technology

| Layer | Choice | Reason |
|---|---|---|
| Backend | Python + FastAPI | Best agent and scraping ecosystem |
| Agent flow | Plain tool calling with the Claude SDK. LangGraph only if branching grows | The flow is fixed, so it does not need a fully autonomous agent |
| Database | PostgreSQL | Students (or a read-only view of the existing DB), scholarships, applications, email log |
| Jobs | Celery + Redis (or a simple cron to start) | Daily crawl, bulk runs, reminders |
| Web search | Tavily (primary), Brave Search API (backup) | Google Custom Search is closed to new customers and ends 1 Jan 2027. Bing's API is retired |
| Page reading | Tavily extract, Playwright for JavaScript-heavy pages | |
| Email | Amazon SES or SendGrid, Jinja2 templates | Delivery tracking and good deliverability. Gmail API for a small pilot only |
| Admin UI | Streamlit for the MVP, React later | Fast to build |
| Hosting | Single cloud VM or container service in an Indian region | Keeps student data in India |

---

## 6. Which LLM

Recommendation: Claude, in a tiered setup.

| Job | Model | Why |
|---|---|---|
| Reading scholarship pages and extracting criteria into JSON (bulk, daily) | Claude Haiku 5.5 | Cheap and fast for high volume. Output is checked against a strict schema |
| Ranking matches and writing the reason for each | Claude Sonnet 5.5 (default) | Strong reasoning and clear writing at a sensible cost |
| Hard cases: unclear or contradictory eligibility rules, or anything flagged low confidence | Claude Opus 5.5 | Used only on the few items that need it |

Why Claude for this project
- It follows strict JSON schemas well, which matters for turning messy scholarship text into clean fields.
- It writes plain, polite emails and is less likely to invent details when told to use only the supplied data.
- Tool use is solid, so a simple agent loop is reliable.

Safeguards, because no model is perfect
- The LLM never decides eligibility alone. SQL rules decide who is eligible. The LLM only ranks and explains.
- Every fact in an email (deadline, amount, link) is copied from the database, never from LLM-written text.
- Extracted deadlines are checked for sanity (future date, valid format).
- Quick comparison test before launch (see section 11) on 50 to 100 real scholarships: Haiku vs Sonnet for extraction. If Haiku is accurate enough, keep it. If not, use Sonnet for extraction too.

Price and rate limits change, so check current pricing before final budgeting.

---

## 7. Data model (outline)

- `students`: roll_no, name, email, course, branch, year, cgpa/percentage, category, gender, state, family_income, disability, minority, consent_to_email
- `scholarships`: id, name, provider, track (A/B), amount, deadline, apply_link, apply_mode (college/external), documents_required, status, source_url, fetched_at, verified_by, verified_at
- `eligibility_rules`: scholarship_id, min_marks, max_income, categories, courses, years, states, gender, other_notes
- `applications` (Track A, and optionally self-reported Track B): student_id, scholarship_id, status, submitted_at, reviewed_by, remarks
- `email_log`: student_id, scholarship_ids, sent_at, status, message_id, approved_by
- `audit_log`: who or what did what, when, with which inputs

Rule: one scholarship is never emailed twice to the same student, except for reminders.

---

## 8. Agent steps for one roll number

1. Validate the roll number and check the student has given consent to email.
2. Fetch the student profile (only the fields needed).
3. Query scholarships that are open (deadline not passed) and pass the hard rules (income, marks, category, course, year, state, gender).
4. Remove scholarships already sent or already applied for.
5. Rank the rest (LLM) and write a one-line reason for each, using only database fields.
6. Build the email in two sections: college scholarships first (management approval needed), external ones second (apply yourself).
7. Put the email in the review queue (v1), or send it directly (later, once trusted).
8. Log everything. Schedule reminders at 7 days and 2 days before each deadline.

---

## 9. Email design

Subject: "Scholarships you may be eligible for: 3 open now"

Body sections
1. Short greeting and why they received this
2. College scholarships: name, amount, deadline, how to apply at the college, and note that management approval is required
3. External scholarships: name, amount, deadline, apply link, documents needed, and the source link
4. Reminder to verify details on the official site before applying
5. Contact for help, and unsubscribe/opt-out

Rules: plain language, no promises ("you may be eligible", never "you will get"), no sensitive data (income, category) written in the email body.

---

## 10. Security, privacy and compliance

- Student data is personal and sensitive (income, caste category, disability). Follow India's DPDP Act: get consent, collect only what is needed, allow opt-out.
- Read-only database access for the agent; encrypt sensitive fields; role-based access for admins.
- Do not send the roll number or sensitive fields to outside services. Send the LLM only the fields it needs.
- Check each source site's terms and robots.txt before scraping. Where scraping is not allowed, add those scholarships by hand.
- Mark unknown domains as "needs review". Fake scholarship sites are common, so only verified sources go into emails.
- Keep an audit log of every lookup and email. Rate-limit lookups so one user cannot scan the whole student base.

---

## 11. Phased plan

| Phase | What | Output |
|---|---|---|
| 0 | Answer the open questions below, get the DB schema and sample data, confirm email consent | Signed-off requirements |
| 1 | Student lookup and rule-based matcher (no LLM yet) | Correct matches for test roll numbers |
| 2 | Track A: admin entry, application statuses and management approval | End-to-end college scholarship flow |
| 3 | Email composer, review queue and sending | Emails delivered to test students |
| 4 | Crawler and LLM extraction for Track B, with human review of new items | Daily fresh external scholarships |
| 5 | LLM ranking and explanations, model comparison test | Better ordering and clearer emails |
| 6 | Reminders, dashboard, logging and monitoring | Pilot-ready system |
| 7 | Pilot with one department, then roll out | Feedback and fixes |

Rough effort for a small team of 1 to 2 developers: 6 to 10 weeks to pilot, depending on DB access and how much of Track A already has a digital process.

Testing
- Matching: 30 to 50 hand-checked student profiles with known expected results
- Extraction: 50 to 100 real scholarship pages compared with human-entered fields
- Email: reviewed by staff before any automatic sending
- Target before turning off human review: no wrong deadlines or links in a full pilot batch

---

## 12. Risks

| Risk | Mitigation |
|---|---|
| Wrong deadline or eligibility in an email | Facts only from the database, extraction schema checks, human review in v1 |
| Fake or expired scholarships | Trusted domains, "needs review" status, expiry checks |
| Student data leak | Read-only access, minimal fields to LLM, encryption, audit log |
| Scraping blocked or site layout changes | Search API first, manual entry fallback, alerts on crawler failures |
| Emails land in spam | Verified sending domain (SPF, DKIM, DMARC), low volume at the start |
| Students ignore emails | Short emails, clear deadlines, reminders |
| Model cost grows | Cheap model for bulk extraction, cache results, crawl once a day |

---

## 13. Open questions for you

Please answer these so the plan can be tightened. The first five matter most.

1. Student database: what system is it (MySQL, PostgreSQL, SQL Server, Excel, ERP)? Can we get read-only access or a view? Does it already hold income, category, marks and email?
2. Track A: which college scholarships exist today, who in management approves them, and how do students apply now (paper, portal, email)?
3. Approval: should management approve the email before it goes to students, the student's application, or both?
4. Size: how many students, and how many emails a day or week are expected?
5. Consent: have students agreed to receive emails from the college? Which email address do you have for them (college or personal)?
6. External scholarships: any focus, such as only government (NSP, state portals), or also corporate and foundation ones? Which states and courses?
7. Should students be able to tell the system "I applied" or "not interested" (reply link or button)?
8. Who is the admin or user of the tool: one staff member, a department, or students themselves?
9. Languages: English only, or also Hindi, Tamil or another local language?
10. Hosting and budget: cloud, or inside the college network? Any monthly budget for the LLM, search API and email?
11. Do you need reports, such as how many students applied or got approved?
12. Any rules on who can search which roll number (for example, department-wise access)?

---

## 14. Decisions I recommend (unless you say otherwise)

- Two tracks (college and external), with different email wording.
- Daily crawler into our own database, no live web search per student.
- Claude Haiku 5.5 for extraction, Sonnet 5.5 for ranking and emails, Opus 5.5 only for hard cases.
- Tavily for search, with Brave as backup.
- Human review of all emails during the pilot.
- SQL rules decide eligibility; the LLM only ranks and explains.

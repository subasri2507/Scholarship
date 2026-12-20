# Data residency and sensitive fields (KAN-30)

**Region.** `vercel.json` pins functions to `bom1` (Mumbai). Create the Postgres database in an Indian region too
(Neon: AWS `ap-south-1` Mumbai; Supabase: `ap-south-1`). Student data then stays in India at rest and in processing.
Note: emails go through Resend and, when an LLM key is set, only coarse profile fields (course, year, branch) and scholarship text
are sent to the LLM provider. Income, category, marks, disability and gender are never sent.

**Sensitive columns** (`income_band`, `category`, `gender`, `disability`, `minority`) are stored as plain text and rely on the managed
database's encryption at rest plus: login required, department scoping, audit logging, and no sensitive data in email bodies.

**Decision needed from the college (not made by the developer).** Either accept this risk (managed encryption at rest is considered
sufficient for the pilot) and record the acceptance here with name and date, or ask for field-level encryption, which would make
SQL eligibility filtering on those columns impossible without decrypting first. Until the college decides, this is **not** treated as closed.

Risk accepted by: ____________  Date: ____________

// Idempotent schema creation, kept in step with lib/schema.ts.
export const DDL = `
CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY, email text NOT NULL UNIQUE, name text NOT NULL DEFAULT '',
  password_hash text NOT NULL, role text NOT NULL, department text, active boolean NOT NULL DEFAULT true);
CREATE TABLE IF NOT EXISTS students (
  roll_no text PRIMARY KEY, name text NOT NULL, email text NOT NULL, course text NOT NULL, branch text NOT NULL,
  year integer NOT NULL, marks real, category text, gender text, state text, income_band text,
  disability boolean NOT NULL DEFAULT false, minority boolean NOT NULL DEFAULT false,
  email_consent boolean NOT NULL DEFAULT false, consent_at timestamp, opted_out boolean NOT NULL DEFAULT false,
  synced_at timestamp NOT NULL DEFAULT now());
ALTER TABLE students ADD COLUMN IF NOT EXISTS consent_source text;
CREATE TABLE IF NOT EXISTS scholarships (
  id serial PRIMARY KEY, track text NOT NULL, name text NOT NULL, provider text NOT NULL DEFAULT '',
  amount text NOT NULL DEFAULT '', seats integer, deadline date, apply_mode text NOT NULL DEFAULT 'college',
  apply_link text, apply_instructions text, documents text[] NOT NULL DEFAULT '{}', source_url text, fetched_at timestamp,
  status text NOT NULL DEFAULT 'draft', created_by integer, verified_by integer, verified_at timestamp,
  created_at timestamp NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS eligibility_rules (
  scholarship_id integer PRIMARY KEY, min_marks real, max_income integer,
  categories text[] NOT NULL DEFAULT '{}', courses text[] NOT NULL DEFAULT '{}', years integer[] NOT NULL DEFAULT '{}',
  states text[] NOT NULL DEFAULT '{}', gender text, minority_only boolean NOT NULL DEFAULT false,
  disability_only boolean NOT NULL DEFAULT false, notes text);
CREATE TABLE IF NOT EXISTS applications (
  id serial PRIMARY KEY, roll_no text NOT NULL, scholarship_id integer NOT NULL, status text NOT NULL DEFAULT 'applied',
  submitted_at timestamp NOT NULL DEFAULT now(), reviewed_by integer, remarks text, UNIQUE (roll_no, scholarship_id));
CREATE TABLE IF NOT EXISTS email_drafts (
  id serial PRIMARY KEY, roll_no text NOT NULL, kind text NOT NULL DEFAULT 'matches',
  scholarship_ids integer[] NOT NULL DEFAULT '{}', subject text NOT NULL, body_text text NOT NULL, body_html text NOT NULL,
  status text NOT NULL DEFAULT 'pending', error text, llm_meta jsonb, created_by integer, approved_by integer,
  created_at timestamp NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS email_items (
  id serial PRIMARY KEY, draft_id integer NOT NULL, roll_no text NOT NULL, scholarship_id integer NOT NULL,
  UNIQUE (roll_no, scholarship_id));
CREATE TABLE IF NOT EXISTS email_log (
  id serial PRIMARY KEY, draft_id integer NOT NULL, provider_message_id text, sent_at timestamp NOT NULL DEFAULT now(),
  delivery_status text NOT NULL DEFAULT 'sent');
CREATE TABLE IF NOT EXISTS reminders (
  id serial PRIMARY KEY, roll_no text NOT NULL, scholarship_id integer NOT NULL, offset_days integer NOT NULL,
  due_at date NOT NULL, sent_at timestamp, UNIQUE (roll_no, scholarship_id, offset_days));
CREATE TABLE IF NOT EXISTS crawl_runs (
  id serial PRIMARY KEY, started_at timestamp NOT NULL DEFAULT now(), source text NOT NULL,
  items_found integer NOT NULL DEFAULT 0, items_new integer NOT NULL DEFAULT 0, errors jsonb);
CREATE TABLE IF NOT EXISTS audit_log (
  id serial PRIMARY KEY, user_id integer, action text NOT NULL, subject text,
  timestamp timestamp NOT NULL DEFAULT now(), metadata jsonb);
CREATE TABLE IF NOT EXISTS settings (key text PRIMARY KEY, value jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS bulk_runs (
  id serial PRIMARY KEY, created_by integer NOT NULL, created_at timestamp NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'running');
CREATE TABLE IF NOT EXISTS bulk_items (
  id serial PRIMARY KEY, run_id integer NOT NULL, roll_no text NOT NULL, status text NOT NULL DEFAULT 'pending',
  message text, draft_id integer, claimed_at timestamp);
ALTER TABLE bulk_items ADD COLUMN IF NOT EXISTS claimed_at timestamp;
CREATE TABLE IF NOT EXISTS login_attempts (
  id serial PRIMARY KEY, ip text NOT NULL, email text NOT NULL, at timestamp NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS login_attempts_ip_at ON login_attempts (ip, at);
ALTER TABLE scholarships ADD COLUMN IF NOT EXISTS review_note text;
`;

import {
  pgTable, serial, text, integer, boolean, timestamp, date, jsonb, real, unique,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull().default(""),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull(), // admin | management | staff
  department: text("department"), // null = all departments
  active: boolean("active").notNull().default(true),
});

export const students = pgTable("students", {
  rollNo: text("roll_no").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  course: text("course").notNull(),
  branch: text("branch").notNull(),
  year: integer("year").notNull(),
  marks: real("marks"), // percentage
  category: text("category"),
  gender: text("gender"),
  state: text("state"),
  incomeBand: text("income_band"), // lt1 | 1to2.5 | 2.5to5 | 5to8 | gt8
  disability: boolean("disability").notNull().default(false),
  minority: boolean("minority").notNull().default(false),
  emailConsent: boolean("email_consent").notNull().default(false),
  consentAt: timestamp("consent_at"),
  consentSource: text("consent_source"),
  optedOut: boolean("opted_out").notNull().default(false),
  syncedAt: timestamp("synced_at").notNull().defaultNow(),
});

export const scholarships = pgTable("scholarships", {
  id: serial("id").primaryKey(),
  track: text("track").notNull(), // A | B
  name: text("name").notNull(),
  provider: text("provider").notNull().default(""),
  amount: text("amount").notNull().default(""),
  seats: integer("seats"),
  deadline: date("deadline"),
  applyMode: text("apply_mode").notNull().default("college"), // college | external
  applyLink: text("apply_link"),
  applyInstructions: text("apply_instructions"),
  documents: text("documents").array().notNull().default([]),
  sourceUrl: text("source_url"),
  fetchedAt: timestamp("fetched_at"),
  status: text("status").notNull().default("draft"), // draft | needs_review | published | closed
  createdBy: integer("created_by"),
  verifiedBy: integer("verified_by"),
  verifiedAt: timestamp("verified_at"),
  reviewNote: text("review_note"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const eligibilityRules = pgTable("eligibility_rules", {
  scholarshipId: integer("scholarship_id").primaryKey(),
  minMarks: real("min_marks"),
  maxIncome: integer("max_income"), // rupees per year
  categories: text("categories").array().notNull().default([]),
  courses: text("courses").array().notNull().default([]),
  years: integer("years").array().notNull().default([]),
  states: text("states").array().notNull().default([]),
  gender: text("gender"),
  minorityOnly: boolean("minority_only").notNull().default(false),
  disabilityOnly: boolean("disability_only").notNull().default(false),
  notes: text("notes"),
});

export const applications = pgTable("applications", {
  id: serial("id").primaryKey(),
  rollNo: text("roll_no").notNull(),
  scholarshipId: integer("scholarship_id").notNull(),
  status: text("status").notNull().default("applied"),
  submittedAt: timestamp("submitted_at").notNull().defaultNow(),
  reviewedBy: integer("reviewed_by"),
  remarks: text("remarks"),
}, (t) => [unique().on(t.rollNo, t.scholarshipId)]);

export const emailDrafts = pgTable("email_drafts", {
  id: serial("id").primaryKey(),
  rollNo: text("roll_no").notNull(),
  kind: text("kind").notNull().default("matches"), // matches | reminder | status
  scholarshipIds: integer("scholarship_ids").array().notNull().default([]),
  subject: text("subject").notNull(),
  bodyText: text("body_text").notNull(),
  bodyHtml: text("body_html").notNull(),
  status: text("status").notNull().default("pending"), // pending | approved | rejected | sent | failed
  error: text("error"),
  llmMeta: jsonb("llm_meta"),
  createdBy: integer("created_by"),
  approvedBy: integer("approved_by"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// One (student, scholarship) pair is emailed once.
export const emailItems = pgTable("email_items", {
  id: serial("id").primaryKey(),
  draftId: integer("draft_id").notNull(),
  rollNo: text("roll_no").notNull(),
  scholarshipId: integer("scholarship_id").notNull(),
}, (t) => [unique().on(t.rollNo, t.scholarshipId)]);

export const emailLog = pgTable("email_log", {
  id: serial("id").primaryKey(),
  draftId: integer("draft_id").notNull(),
  providerMessageId: text("provider_message_id"),
  sentAt: timestamp("sent_at").notNull().defaultNow(),
  deliveryStatus: text("delivery_status").notNull().default("sent"),
});

export const reminders = pgTable("reminders", {
  id: serial("id").primaryKey(),
  rollNo: text("roll_no").notNull(),
  scholarshipId: integer("scholarship_id").notNull(),
  offsetDays: integer("offset_days").notNull(),
  dueAt: date("due_at").notNull(),
  sentAt: timestamp("sent_at"),
}, (t) => [unique().on(t.rollNo, t.scholarshipId, t.offsetDays)]);

export const crawlRuns = pgTable("crawl_runs", {
  id: serial("id").primaryKey(),
  startedAt: timestamp("started_at").notNull().defaultNow(),
  source: text("source").notNull(),
  itemsFound: integer("items_found").notNull().default(0),
  itemsNew: integer("items_new").notNull().default(0),
  errors: jsonb("errors"),
});

export const auditLog = pgTable("audit_log", {
  id: serial("id").primaryKey(),
  userId: integer("user_id"),
  action: text("action").notNull(),
  subject: text("subject"),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
  metadata: jsonb("metadata"),
});

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
});

export const bulkRuns = pgTable("bulk_runs", {
  id: serial("id").primaryKey(),
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  status: text("status").notNull().default("running"), // running | done
});

export const bulkItems = pgTable("bulk_items", {
  id: serial("id").primaryKey(),
  runId: integer("run_id").notNull(),
  rollNo: text("roll_no").notNull(),
  status: text("status").notNull().default("pending"), // pending | drafted | no_matches | skipped | error
  message: text("message"),
  draftId: integer("draft_id"),
  claimedAt: timestamp("claimed_at"),
});

export const loginAttempts = pgTable("login_attempts", {
  id: serial("id").primaryKey(),
  ip: text("ip").notNull(),
  email: text("email").notNull(),
  at: timestamp("at").notNull().defaultNow(),
});

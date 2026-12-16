-- ==============================================================================
-- Shadowroot OS — Migration 0011: Website Enquiry Follow-Up & Triage Workflow
-- Additive operator follow-up columns mapped onto existing website_enquiries.
-- Keeps the frozen shadowroot.website-intake.v1 public receiver contract intact.
-- ==============================================================================

ALTER TABLE "public"."website_enquiries"
  ADD COLUMN IF NOT EXISTS "assignee_user_id" uuid REFERENCES "public"."users"("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "is_verification_test" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "next_action" text,
  ADD COLUMN IF NOT EXISTS "next_action_due_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "triage_notes" text,
  ADD COLUMN IF NOT EXISTS "closure_reason" text,
  ADD COLUMN IF NOT EXISTS "last_contacted_at" timestamp with time zone;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "website_enquiries_assignee_idx"
  ON "public"."website_enquiries" USING btree ("assignee_user_id");
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "website_enquiries_followup_idx"
  ON "public"."website_enquiries" USING btree ("tenant_id", "status", "next_action_due_at");

ALTER TABLE "automation_runs" DROP CONSTRAINT "automation_runs_exit_reason";--> statement-breakpoint
ALTER TABLE "automation_runs" DROP CONSTRAINT "automation_runs_waiting_has_wake";--> statement-breakpoint
ALTER TABLE "automation_runs" ADD COLUMN "held_for_review_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "automation_runs" ADD COLUMN "review_approved_step_key" text;--> statement-breakpoint
CREATE INDEX "automation_runs_held_idx" ON "automation_runs" USING btree ("store_id","automation_id","held_for_review_at") WHERE "automation_runs"."held_for_review_at" is not null;--> statement-breakpoint
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_exit_reason" CHECK ("automation_runs"."exit_reason" in ('version_stopped', 'archived', 'goal', 'exit_condition', 'workflow_filter', 'not_reachable', 'order_not_awaiting_confirmation', 'staff_replied', 'review_cancelled'));--> statement-breakpoint
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_waiting_has_wake" CHECK ("automation_runs"."status" <> 'waiting' or "automation_runs"."wake_at" is not null or "automation_runs"."held_for_review_at" is not null);
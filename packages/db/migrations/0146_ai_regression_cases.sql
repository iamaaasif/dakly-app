CREATE TABLE "ai_regression_cases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"store_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"question" text NOT NULL,
	"language" text NOT NULL,
	"expected_handover" text,
	"allowed_amounts_taka" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"rating_reason" text NOT NULL,
	"decided_by_user_id" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_regression_cases_status" CHECK ("ai_regression_cases"."status" in ('pending', 'approved', 'rejected')),
	CONSTRAINT "ai_regression_cases_language" CHECK ("ai_regression_cases"."language" in ('bangla', 'banglish', 'mixed', 'english')),
	CONSTRAINT "ai_regression_cases_decided" CHECK (("ai_regression_cases"."status" = 'pending') = ("ai_regression_cases"."decided_at" is null))
);
--> statement-breakpoint
ALTER TABLE "ai_regression_cases" ADD CONSTRAINT "ai_regression_cases_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_regression_cases" ADD CONSTRAINT "ai_regression_cases_decided_by_user_id_users_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_regression_cases_store_message_key" ON "ai_regression_cases" USING btree ("store_id","message_id");--> statement-breakpoint
CREATE INDEX "ai_regression_cases_store_status_idx" ON "ai_regression_cases" USING btree ("store_id","status","created_at");--> statement-breakpoint
CREATE INDEX "ai_regression_cases_decided_by_idx" ON "ai_regression_cases" USING btree ("decided_by_user_id");--> statement-breakpoint
ALTER TABLE "ai_regression_cases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_regression_cases_isolation" ON "ai_regression_cases"
  USING ("store_id" = NULLIF(current_setting('app.store_id', true), '')::uuid)
  WITH CHECK ("store_id" = NULLIF(current_setting('app.store_id', true), '')::uuid);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "ai_regression_cases" TO dakly_app;

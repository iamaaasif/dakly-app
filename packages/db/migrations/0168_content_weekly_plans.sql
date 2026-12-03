CREATE TABLE "content_weekly_plans" (
	"id" uuid PRIMARY KEY NOT NULL,
	"store_id" uuid NOT NULL,
	"created_by_user_id" uuid,
	"ai_run_id" uuid NOT NULL,
	"items" jsonb NOT NULL,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "content_weekly_plans" ADD CONSTRAINT "content_weekly_plans_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_weekly_plans" ADD CONSTRAINT "content_weekly_plans_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "content_weekly_plans_shared_idx" ON "content_weekly_plans" USING btree ("store_id","approved_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "content_weekly_plans"."approved_at" is not null;--> statement-breakpoint
CREATE INDEX "content_weekly_plans_creator_idx" ON "content_weekly_plans" USING btree ("created_by_user_id");
--> statement-breakpoint
-- Written by hand below this line (docs/rules/database.md, Migrations step 2).
ALTER TABLE "content_weekly_plans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "content_weekly_plans_isolation" ON "content_weekly_plans"
  USING ("store_id" = NULLIF(current_setting('app.store_id', true), '')::uuid)
  WITH CHECK ("store_id" = NULLIF(current_setting('app.store_id', true), '')::uuid);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "content_weekly_plans" TO dakly_app;

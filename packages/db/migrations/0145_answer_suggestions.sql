CREATE TABLE "answer_suggestions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"store_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"staff_message_id" uuid,
	"question" text,
	"answer" text,
	"keywords" text[] DEFAULT '{}'::text[] NOT NULL,
	"knowledge_item_id" uuid,
	"decided_by_user_id" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "answer_suggestions_status" CHECK ("answer_suggestions"."status" in ('waiting', 'pending', 'approved', 'dismissed', 'skipped'))
);
--> statement-breakpoint
ALTER TABLE "answer_suggestions" ADD CONSTRAINT "answer_suggestions_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "answer_suggestions" ADD CONSTRAINT "answer_suggestions_decided_by_user_id_users_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "answer_suggestions" ADD CONSTRAINT "answer_suggestions_conversation_id_store_fk" FOREIGN KEY ("store_id","conversation_id") REFERENCES "public"."conversations"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "answer_suggestions" ADD CONSTRAINT "answer_suggestions_knowledge_item_id_store_fk" FOREIGN KEY ("store_id","knowledge_item_id") REFERENCES "public"."knowledge_items"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "answer_suggestions_waiting_key" ON "answer_suggestions" USING btree ("store_id","conversation_id") WHERE "answer_suggestions"."status" = 'waiting';--> statement-breakpoint
CREATE UNIQUE INDEX "answer_suggestions_staff_message_id_key" ON "answer_suggestions" USING btree ("staff_message_id");--> statement-breakpoint
CREATE INDEX "answer_suggestions_store_id_status_idx" ON "answer_suggestions" USING btree ("store_id","status");--> statement-breakpoint
CREATE INDEX "answer_suggestions_conversation_id_idx" ON "answer_suggestions" USING btree ("store_id","conversation_id");--> statement-breakpoint
CREATE INDEX "answer_suggestions_decided_by_user_id_idx" ON "answer_suggestions" USING btree ("decided_by_user_id");--> statement-breakpoint

-- Written by hand below this line (docs/rules/database.md, Migrations step 2).
ALTER TABLE "answer_suggestions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "answer_suggestions_isolation" ON "answer_suggestions"
  USING ("store_id" = NULLIF(current_setting('app.store_id', true), '')::uuid)
  WITH CHECK ("store_id" = NULLIF(current_setting('app.store_id', true), '')::uuid);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "answer_suggestions" TO dakly_app;

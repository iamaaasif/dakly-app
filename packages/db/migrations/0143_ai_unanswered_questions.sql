CREATE TABLE "ai_unanswered_questions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"store_id" uuid NOT NULL,
	"question" text NOT NULL,
	"embedding" vector(512) NOT NULL,
	"embedding_model" text NOT NULL,
	"cause" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"times_asked" integer DEFAULT 1 NOT NULL,
	"first_asked_at" timestamp with time zone NOT NULL,
	"last_asked_at" timestamp with time zone NOT NULL,
	"knowledge_item_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_unanswered_questions_cause" CHECK ("ai_unanswered_questions"."cause" in ('no_match', 'weak_match')),
	CONSTRAINT "ai_unanswered_questions_status" CHECK ("ai_unanswered_questions"."status" in ('open', 'answered', 'dismissed'))
);
--> statement-breakpoint
ALTER TABLE "ai_runs" DROP CONSTRAINT "ai_runs_purpose";--> statement-breakpoint
ALTER TABLE "ai_unanswered_questions" ADD CONSTRAINT "ai_unanswered_questions_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_unanswered_questions" ADD CONSTRAINT "ai_unanswered_questions_knowledge_item_id_knowledge_items_id_fk" FOREIGN KEY ("knowledge_item_id") REFERENCES "public"."knowledge_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_unanswered_questions_store_id_id_key" ON "ai_unanswered_questions" USING btree ("store_id","id");--> statement-breakpoint
CREATE INDEX "ai_unanswered_questions_knowledge_item_id_idx" ON "ai_unanswered_questions" USING btree ("knowledge_item_id");--> statement-breakpoint
CREATE INDEX "ai_unanswered_questions_store_id_status_idx" ON "ai_unanswered_questions" USING btree ("store_id","status","last_asked_at");--> statement-breakpoint
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_purpose" CHECK ("ai_runs"."purpose" in ('chat_reply', 'suggest_reply', 'rewrite_reply', 'classify', 'comment_reply', 'summary', 'transcribe', 'describe_image', 'content', 'ask', 'segment_rules', 'voice_add', 'teach', 'embedding', 'contact_memory', 'grade_test', 'tag_product_photo', 'suggest_product_options', 'khata_scan', 'order_fill'));
--> statement-breakpoint
ALTER TABLE "ai_unanswered_questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_unanswered_questions_isolation" ON "ai_unanswered_questions"
  USING ("store_id" = NULLIF(current_setting('app.store_id', true), '')::uuid)
  WITH CHECK ("store_id" = NULLIF(current_setting('app.store_id', true), '')::uuid);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "ai_unanswered_questions" TO dakly_app;

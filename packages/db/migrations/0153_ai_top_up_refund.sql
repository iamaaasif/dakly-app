ALTER TABLE "ai_credit_purchases" ADD COLUMN "refunded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ai_credit_purchases" ADD COLUMN "credit_note_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_credit_purchases" ADD CONSTRAINT "ai_credit_purchases_credit_note_id_store_fk" FOREIGN KEY ("store_id","credit_note_id") REFERENCES "public"."invoices"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_credit_purchases_credit_note_id_idx" ON "ai_credit_purchases" USING btree ("credit_note_id");
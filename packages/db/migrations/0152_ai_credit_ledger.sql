CREATE TABLE "ai_credit_ledger" (
	"id" uuid PRIMARY KEY NOT NULL,
	"store_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"kind" text NOT NULL,
	"quantity_delta" bigint NOT NULL,
	"balance_after" bigint NOT NULL,
	"purchase_id" uuid,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_credit_ledger_kind" CHECK ("ai_credit_ledger"."kind" in ('grant', 'spend', 'refund_reversal')),
	CONSTRAINT "ai_credit_ledger_quantity" CHECK ("ai_credit_ledger"."quantity_delta" <> 0),
	CONSTRAINT "ai_credit_ledger_balance" CHECK ("ai_credit_ledger"."balance_after" >= 0),
	CONSTRAINT "ai_credit_ledger_revision" CHECK ("ai_credit_ledger"."revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "ai_credit_ledger" ADD CONSTRAINT "ai_credit_ledger_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_credit_ledger" ADD CONSTRAINT "ai_credit_ledger_purchase_id_store_fk" FOREIGN KEY ("store_id","purchase_id") REFERENCES "public"."ai_credit_purchases"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_credit_ledger_store_id_idempotency_key_key" ON "ai_credit_ledger" USING btree ("store_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_credit_ledger_store_id_revision_key" ON "ai_credit_ledger" USING btree ("store_id","revision");--> statement-breakpoint
CREATE INDEX "ai_credit_ledger_purchase_id_idx" ON "ai_credit_ledger" USING btree ("purchase_id");
--> statement-breakpoint
-- Written by hand below this line (docs/rules/database.md, Migrations step 2).
ALTER TABLE "ai_credit_ledger" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_credit_ledger_isolation" ON "ai_credit_ledger"
  USING ("store_id" = NULLIF(current_setting('app.store_id', true), '')::uuid)
  WITH CHECK ("store_id" = NULLIF(current_setting('app.store_id', true), '')::uuid);--> statement-breakpoint
-- Append-only: a correction is a new row.
GRANT SELECT, INSERT ON "ai_credit_ledger" TO dakly_app;

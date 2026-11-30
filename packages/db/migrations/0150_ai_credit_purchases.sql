CREATE TABLE "ai_credit_purchases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"store_id" uuid NOT NULL,
	"quote_id" uuid NOT NULL,
	"payment_intent_id" uuid NOT NULL,
	"gateway" text NOT NULL,
	"credits" integer NOT NULL,
	"total_poisha" bigint NOT NULL,
	"redirect_url" text,
	"invoice_id" uuid,
	"granted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_credit_purchases_gateway" CHECK ("ai_credit_purchases"."gateway" in ('bkash', 'nagad', 'city_bank', 'manual')),
	CONSTRAINT "ai_credit_purchases_amounts" CHECK ("ai_credit_purchases"."credits" > 0 and "ai_credit_purchases"."total_poisha" > 0)
);
--> statement-breakpoint
CREATE TABLE "ai_credit_quotes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"store_id" uuid NOT NULL,
	"pack_code" text,
	"credits" integer NOT NULL,
	"subtotal_poisha" bigint NOT NULL,
	"vat_rate_basis_points" integer NOT NULL,
	"vat_poisha" bigint NOT NULL,
	"total_poisha" bigint NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_credit_quotes_amounts" CHECK ("ai_credit_quotes"."credits" > 0 and "ai_credit_quotes"."subtotal_poisha" > 0 and "ai_credit_quotes"."vat_poisha" >= 0 and "ai_credit_quotes"."total_poisha" = "ai_credit_quotes"."subtotal_poisha" + "ai_credit_quotes"."vat_poisha")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "ai_credit_quotes_store_id_id_key" ON "ai_credit_quotes" USING btree ("store_id","id");--> statement-breakpoint
ALTER TABLE "ai_credit_purchases" ADD CONSTRAINT "ai_credit_purchases_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_credit_purchases" ADD CONSTRAINT "ai_credit_purchases_payment_intent_id_payment_intents_id_fk" FOREIGN KEY ("payment_intent_id") REFERENCES "public"."payment_intents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_credit_purchases" ADD CONSTRAINT "ai_credit_purchases_quote_id_store_fk" FOREIGN KEY ("store_id","quote_id") REFERENCES "public"."ai_credit_quotes"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_credit_purchases" ADD CONSTRAINT "ai_credit_purchases_invoice_id_store_fk" FOREIGN KEY ("store_id","invoice_id") REFERENCES "public"."invoices"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_credit_quotes" ADD CONSTRAINT "ai_credit_quotes_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_credit_purchases_store_id_id_key" ON "ai_credit_purchases" USING btree ("store_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_credit_purchases_payment_intent_id_key" ON "ai_credit_purchases" USING btree ("payment_intent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_credit_purchases_quote_id_key" ON "ai_credit_purchases" USING btree ("quote_id");--> statement-breakpoint
CREATE INDEX "ai_credit_purchases_store_id_created_at_idx" ON "ai_credit_purchases" USING btree ("store_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_credit_purchases_invoice_id_idx" ON "ai_credit_purchases" USING btree ("invoice_id");
--> statement-breakpoint
-- Written by hand below this line (docs/rules/database.md, Migrations step 2).
ALTER TABLE "ai_credit_quotes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_credit_quotes_isolation" ON "ai_credit_quotes"
  USING ("store_id" = NULLIF(current_setting('app.store_id', true), '')::uuid)
  WITH CHECK ("store_id" = NULLIF(current_setting('app.store_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "ai_credit_purchases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_credit_purchases_isolation" ON "ai_credit_purchases"
  USING ("store_id" = NULLIF(current_setting('app.store_id', true), '')::uuid)
  WITH CHECK ("store_id" = NULLIF(current_setting('app.store_id', true), '')::uuid);--> statement-breakpoint
-- A quote is never edited or removed.
GRANT SELECT, INSERT ON "ai_credit_quotes" TO dakly_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "ai_credit_purchases" TO dakly_app;

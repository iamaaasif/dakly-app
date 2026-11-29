CREATE TABLE "contact_addresses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"store_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"label" text NOT NULL,
	"address_line" text NOT NULL,
	"district" text,
	"bd_area_id" integer,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contact_addresses_label_length" CHECK (char_length("contact_addresses"."label") between 1 and 40),
	CONSTRAINT "contact_addresses_line_length" CHECK (char_length("contact_addresses"."address_line") between 1 and 500)
);
--> statement-breakpoint
ALTER TABLE "contact_addresses" ADD CONSTRAINT "contact_addresses_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_addresses" ADD CONSTRAINT "contact_addresses_bd_area_id_bd_areas_id_fk" FOREIGN KEY ("bd_area_id") REFERENCES "public"."bd_areas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_addresses" ADD CONSTRAINT "contact_addresses_contact_id_store_fk" FOREIGN KEY ("store_id","contact_id") REFERENCES "public"."contacts"("store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contact_addresses_contact_idx" ON "contact_addresses" USING btree ("store_id","contact_id","created_at");--> statement-breakpoint
CREATE INDEX "contact_addresses_bd_area_id_idx" ON "contact_addresses" USING btree ("bd_area_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contact_addresses_one_default_key" ON "contact_addresses" USING btree ("store_id","contact_id") WHERE "contact_addresses"."is_default";--> statement-breakpoint
ALTER TABLE "contact_addresses" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "contact_addresses_isolation" ON "contact_addresses"
  USING ("store_id" = NULLIF(current_setting('app.store_id', true), '')::uuid)
  WITH CHECK ("store_id" = NULLIF(current_setting('app.store_id', true), '')::uuid);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "contact_addresses" TO dakly_app;

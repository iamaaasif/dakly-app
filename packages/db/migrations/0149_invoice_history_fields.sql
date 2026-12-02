ALTER TABLE "invoices" ADD COLUMN "period_start" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "period_end" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "payment_method" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "payment_reference" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "purchase_kind" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_payment_method" CHECK ("invoices"."payment_method" in ('bkash', 'nagad', 'bangla_qr'));--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_purchase_kind" CHECK ("invoices"."purchase_kind" in ('subscription', 'ai_top_up', 'sms_pack'));
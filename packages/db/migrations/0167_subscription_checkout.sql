ALTER TABLE "payment_intents" ADD COLUMN "redirect_url" text;--> statement-breakpoint
ALTER TABLE "payment_intents" ADD COLUMN "subscription_terms" jsonb;
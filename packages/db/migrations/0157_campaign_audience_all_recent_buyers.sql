ALTER TABLE "campaigns" ADD COLUMN "audience_all" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "skip_recent_buyer_days" integer;
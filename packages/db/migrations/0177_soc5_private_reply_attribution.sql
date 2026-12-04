ALTER TABLE "social_comments" ADD COLUMN "private_reply_external_id" text;--> statement-breakpoint
ALTER TABLE "social_comments" ADD COLUMN "private_reply_recipient_external_id" text;--> statement-breakpoint
ALTER TABLE "social_comments" ADD COLUMN "private_reply_responded_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "social_comments_private_reply_receipt_idx" ON "social_comments" USING btree ("store_id","channel_connection_id","private_reply_external_id") WHERE "social_comments"."private_reply_external_id" is not null;--> statement-breakpoint
CREATE INDEX "social_comments_contact_response_idx" ON "social_comments" USING btree ("store_id","contact_id","private_reply_responded_at") WHERE "social_comments"."private_reply_responded_at" is not null;
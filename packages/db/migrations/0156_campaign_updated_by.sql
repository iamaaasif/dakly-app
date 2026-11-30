ALTER TABLE "campaigns" ADD COLUMN "updated_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaigns_updated_by_user_id_idx" ON "campaigns" USING btree ("updated_by_user_id");
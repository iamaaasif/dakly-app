ALTER TABLE "channel_connections" DROP CONSTRAINT "channel_connections_kind";--> statement-breakpoint
ALTER TABLE "conversations" DROP CONSTRAINT "conversations_channel";--> statement-breakpoint
ALTER TABLE "contact_identities" DROP CONSTRAINT "contact_identities_channel";--> statement-breakpoint
ALTER TABLE "contacts" DROP CONSTRAINT "contacts_source";--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_source";--> statement-breakpoint
CREATE UNIQUE INDEX "channel_connections_website_store_key" ON "channel_connections" USING btree ("store_id") WHERE "channel_connections"."kind" = 'website' and "channel_connections"."status" <> 'disconnected';--> statement-breakpoint
ALTER TABLE "channel_connections" ADD CONSTRAINT "channel_connections_kind" CHECK ("channel_connections"."kind" in ('facebook_page', 'instagram', 'whatsapp', 'website'));--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_channel" CHECK ("conversations"."channel" in ('messenger', 'instagram', 'whatsapp', 'website'));--> statement-breakpoint
ALTER TABLE "contact_identities" ADD CONSTRAINT "contact_identities_channel" CHECK ("contact_identities"."channel" in ('messenger', 'instagram', 'whatsapp', 'website'));--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_source" CHECK ("contacts"."source" in ('messenger', 'instagram', 'whatsapp', 'website', 'comment', 'order_link', 'manual', 'voice', 'import', 'shopify', 'woocommerce', 'pos', 'khata_import'));--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_source" CHECK ("orders"."source" in ('messenger', 'instagram', 'whatsapp', 'website', 'comment', 'order_link', 'manual', 'pos_csv', 'shopify', 'woocommerce', 'khata_import'));
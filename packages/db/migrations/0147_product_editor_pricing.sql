ALTER TABLE "products" DROP CONSTRAINT "products_short_description_length";--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "barcode" text;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "sale_price_poisha" bigint;--> statement-breakpoint
ALTER TABLE "products" DROP COLUMN "short_description";--> statement-breakpoint
ALTER TABLE "products" DROP COLUMN "is_visible_in_chats";--> statement-breakpoint
ALTER TABLE "products" DROP COLUMN "is_visible_in_order_link";--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_sale_price" CHECK ("product_variants"."sale_price_poisha" is null or ("product_variants"."price_override_poisha" is not null and "product_variants"."sale_price_poisha" > 0 and "product_variants"."sale_price_poisha" < "product_variants"."price_override_poisha"));
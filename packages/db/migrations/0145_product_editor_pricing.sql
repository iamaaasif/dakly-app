ALTER TABLE "products" DROP CONSTRAINT "products_short_description_length";--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "barcode" text;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "sale_price_poisha" bigint;--> statement-breakpoint
ALTER TABLE "products" DROP COLUMN "short_description";--> statement-breakpoint
UPDATE "products"
SET "status" = 'hidden'
WHERE "status" = 'active'
  AND (NOT "is_visible_in_chats" OR NOT "is_visible_in_order_link");
--> statement-breakpoint
ALTER TABLE "products" DROP COLUMN "is_visible_in_chats";--> statement-breakpoint
ALTER TABLE "products" DROP COLUMN "is_visible_in_order_link";--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_sale_price" CHECK ("product_variants"."sale_price_poisha" is null or ("product_variants"."price_override_poisha" is not null and "product_variants"."sale_price_poisha" > 0 and "product_variants"."sale_price_poisha" < "product_variants"."price_override_poisha"));
--> statement-breakpoint
UPDATE "product_variants" AS v
SET "price_override_poisha" = CASE
      WHEN p."compare_at_price_poisha" > p."price_poisha" THEN p."compare_at_price_poisha"
      ELSE p."price_poisha"
    END,
    "sale_price_poisha" = CASE
      WHEN p."compare_at_price_poisha" > p."price_poisha" THEN p."price_poisha"
      ELSE NULL
    END
FROM "products" AS p
WHERE p."id" = v."product_id"
  AND p."store_id" = v."store_id"
  AND NOT v."is_default"
  AND NOT p."negotiation_enabled"
  AND p."price_poisha" > 0
  AND v."price_override_poisha" IS NULL;

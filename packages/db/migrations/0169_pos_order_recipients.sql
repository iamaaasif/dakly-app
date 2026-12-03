-- The previous rule already guarantees this looser one for existing rows. Enforce it on writes
-- without scanning orders while the migration holds its lock.
ALTER TABLE "orders" DROP CONSTRAINT "orders_recipient_required";--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_recipient_required" CHECK ("orders"."source" in ('khata_import', 'pos_csv') or ("orders"."recipient_phone" is not null and "orders"."recipient_address" is not null and "orders"."recipient_district" is not null)) NOT VALID;

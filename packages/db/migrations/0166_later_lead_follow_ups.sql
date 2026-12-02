ALTER TABLE "conversations" DROP CONSTRAINT "conversations_intent_tag";--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "later_lead" jsonb;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "later_lead_due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "later_lead_finished_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "conversations_due_later_lead_idx" ON "conversations" USING btree ("later_lead_due_at","id") WHERE "conversations"."later_lead_due_at" is not null and "conversations"."later_lead_finished_at" is null;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_later_lead_schedule" CHECK (("conversations"."later_lead" is null) = ("conversations"."later_lead_due_at" is null));--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_intent_tag" CHECK ("conversations"."intent_tag" in ('greeting', 'price', 'size_or_stock', 'delivery', 'payment', 'order', 'confirm', 'buy_later', 'consider_later', 'order_status', 'exchange', 'complaint', 'photo', 'special_request', 'other'));--> statement-breakpoint
CREATE FUNCTION due_later_lead_follow_ups(p_as_of timestamptz) RETURNS TABLE(store_id uuid, conversation_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT c.store_id, c.id
  FROM public.conversations c
  WHERE c.later_lead_finished_at IS NULL AND c.later_lead_due_at <= p_as_of
  ORDER BY c.later_lead_due_at, c.id
  LIMIT 100
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION due_later_lead_follow_ups(timestamptz) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION due_later_lead_follow_ups(timestamptz) TO dakly_app;

CREATE INDEX "notifications_unopened_fix_now_idx" ON "notifications" USING btree ("created_at") WHERE "notifications"."category" = 'fix_now' and "notifications"."status" = 'new' and "notifications"."escalated_at" is null;--> statement-breakpoint
-- Names the stores with a Fix now card still waiting for its first alert; the alert itself runs
-- per store as dakly_app, so RLS stays on.
CREATE FUNCTION stores_with_unopened_fix_now(p_from timestamptz, p_to timestamptz) RETURNS TABLE(store_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT DISTINCT n.store_id FROM public.notifications n
  WHERE n.category = 'fix_now' AND n.status = 'new' AND n.escalated_at IS NULL
    AND n.created_at >= p_from AND n.created_at <= p_to
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION stores_with_unopened_fix_now(timestamptz, timestamptz) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION stores_with_unopened_fix_now(timestamptz, timestamptz) TO dakly_app;

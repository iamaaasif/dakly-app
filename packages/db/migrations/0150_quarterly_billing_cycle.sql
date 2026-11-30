ALTER TABLE "subscriptions" DROP CONSTRAINT "subscriptions_billing_cycle";--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "pending_billing_cycle" text;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_pending_billing_cycle" CHECK ("subscriptions"."pending_billing_cycle" in ('monthly', 'quarterly', 'yearly'));--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_billing_cycle" CHECK ("subscriptions"."billing_cycle" in ('monthly', 'quarterly', 'yearly'));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION admin_shop_list(p_search text, p_status text, p_plan_code text, p_cursor_created_at timestamptz, p_cursor_id uuid, p_limit integer)
  RETURNS TABLE(store_id uuid, name text, slug text, owner_name text, owner_phone_masked text, plan_code text, plan_name text, status text, mrr_poisha bigint, created_at timestamptz, last_active_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  -- Shop metadata only: phones are masked here and no message, customer or secret column is read.
  WITH shops AS (
    SELECT s.id, s.name, s.slug, s.created_at, p.code AS plan_code, p.name AS plan_name,
      CASE WHEN s.status <> 'active' THEN s.status ELSE coalesce(sub.status, 'active') END AS status,
      CASE WHEN sub.status IN ('active', 'past_due') THEN
        sub.current_period_price_poisha / CASE sub.billing_cycle WHEN 'yearly' THEN 12 WHEN 'quarterly' THEN 3 ELSE 1 END
        ELSE 0 END AS mrr_poisha,
      o.name AS owner_name, o.phone AS owner_phone,
      (SELECT max(m.last_active_at) FROM memberships m WHERE m.store_id = s.id) AS last_active_at
    FROM stores s
    LEFT JOIN subscriptions sub ON sub.store_id = s.id
    LEFT JOIN plans p ON p.id = sub.plan_id
    LEFT JOIN LATERAL (
      SELECT u.name, u.phone FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.store_id = s.id AND m.built_in_role = 'owner' AND m.status = 'active'
      ORDER BY m.joined_at NULLS LAST LIMIT 1
    ) o ON true
  )
  SELECT sh.id, sh.name, sh.slug, sh.owner_name, admin_mask_phone(sh.owner_phone), sh.plan_code, sh.plan_name, sh.status, sh.mrr_poisha::bigint, sh.created_at, sh.last_active_at
  FROM shops sh
  WHERE (p_status IS NULL OR sh.status = p_status)
    AND (p_plan_code IS NULL OR sh.plan_code = p_plan_code)
    AND (p_cursor_id IS NULL OR (sh.created_at, sh.id) < (p_cursor_created_at, p_cursor_id))
    AND (p_search IS NULL
      OR sh.name ILIKE '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
      OR sh.slug = lower(p_search)
      OR sh.id::text = lower(p_search)
      OR sh.owner_phone = p_search
      OR EXISTS (SELECT 1 FROM channel_connections c WHERE c.store_id = sh.id AND c.external_account_id = p_search))
  ORDER BY sh.created_at DESC, sh.id DESC
  LIMIT p_limit
$$;

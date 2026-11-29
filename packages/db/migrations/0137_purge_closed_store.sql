-- ACC-12: stores that closed 30 days ago and have not been purged yet.
CREATE FUNCTION public.due_store_purges(p_limit integer)
RETURNS TABLE(store_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT s.id FROM public.stores s
  WHERE s.status = 'closing' AND s.purged_at IS NULL AND s.delete_after <= now()
  ORDER BY s.delete_after
  LIMIT greatest(1, least(coalesce(p_limit, 10), 100))
$$;
--> statement-breakpoint
-- Deletes a due store's shop data and blanks the store row. The money records and the audit logs
-- stay (decision of 29 Nov 2026, D39): invoices, subscriptions, payments, refunds, the wallet
-- ledger, usage events, data requests, the shop audit log and the staff audit log. Tables with a
-- store_id are deleted in whatever order their foreign keys allow, by retrying the ones that
-- still have rows pointing at them.
CREATE FUNCTION public.purge_closed_store(p_store_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_retained constant text[] := ARRAY[
    'stores', 'audit_log', 'invoices', 'invoice_counters', 'subscriptions', 'subscription_items',
    'wallet_ledger', 'usage_events', 'payment_intents', 'payment_events', 'refunds',
    'gateway_settlement_lines', 'data_requests'
  ];
  v_pending text[];
  v_next text[];
  v_table text;
BEGIN
  PERFORM 1 FROM public.stores
    WHERE id = p_store_id AND status = 'closing' AND purged_at IS NULL AND delete_after <= now()
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store % is not due for purge', p_store_id USING ERRCODE = 'P0001';
  END IF;

  -- Retained rows must not keep shop data alive through a foreign key.
  UPDATE public.payment_intents SET order_id = NULL, credential_id = NULL WHERE store_id = p_store_id;
  UPDATE public.data_requests SET file_id = NULL, contact_id = NULL WHERE store_id = p_store_id;

  SELECT coalesce(array_agg(c.relname::text ORDER BY c.relname), '{}') INTO v_pending
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'store_id' AND NOT a.attisdropped
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
    AND c.relname <> ALL (v_retained);

  WHILE cardinality(v_pending) > 0 LOOP
    v_next := '{}';
    FOREACH v_table IN ARRAY v_pending LOOP
      BEGIN
        EXECUTE format('DELETE FROM public.%I WHERE store_id = $1', v_table) USING p_store_id;
      EXCEPTION WHEN foreign_key_violation THEN
        v_next := v_next || v_table;
      END;
    END LOOP;
    IF cardinality(v_next) = cardinality(v_pending) THEN
      RAISE EXCEPTION 'Store % purge is blocked by foreign keys on: %', p_store_id, v_next;
    END IF;
    v_pending := v_next;
  END LOOP;

  UPDATE public.stores SET
    name = 'Closed store', slug = NULL, legal_name = NULL, business_type = NULL, phone = NULL,
    email = NULL, website_url = NULL, address = NULL, district = NULL, vat_bin = NULL,
    trade_licence_number = NULL, logo_object_key = NULL, settings = '{}'::jsonb,
    suspended_reason = NULL, purged_at = now(), updated_at = now()
  WHERE id = p_store_id;
END
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.due_store_purges(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.due_store_purges(integer) TO dakly_app;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.purge_closed_store(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.purge_closed_store(uuid) TO dakly_app;

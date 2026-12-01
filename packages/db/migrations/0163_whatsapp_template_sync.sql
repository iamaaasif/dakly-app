CREATE FUNCTION whatsapp_template_stores(p_after uuid)
RETURNS TABLE(store_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT DISTINCT connection.store_id
  FROM public.channel_connections AS connection
  WHERE connection.status = 'active'
    AND connection.kind = 'whatsapp'
    AND connection.access_token_ciphertext IS NOT NULL
    AND (p_after IS NULL OR connection.store_id > p_after)
  ORDER BY connection.store_id
  LIMIT 100
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION whatsapp_template_stores(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION whatsapp_template_stores(uuid) TO dakly_app;--> statement-breakpoint
-- Template webhooks name the business account, not a number.
CREATE FUNCTION store_id_for_whatsapp_account(p_account_id text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT connection.store_id
  FROM public.channel_connections AS connection
  WHERE connection.kind = 'whatsapp'
    AND connection.status <> 'disconnected'
    AND connection.settings->>'whatsappBusinessAccountId' = p_account_id
  ORDER BY connection.connected_at
  LIMIT 1
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION store_id_for_whatsapp_account(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION store_id_for_whatsapp_account(text) TO dakly_app;

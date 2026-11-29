ALTER TABLE "channel_connections" ADD COLUMN "follower_count" integer;--> statement-breakpoint
ALTER TABLE "channel_connections" ADD COLUMN "follower_count_at" timestamp with time zone;--> statement-breakpoint
CREATE FUNCTION meta_posting_stores(p_after uuid)
RETURNS TABLE(store_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT DISTINCT connection.store_id
  FROM public.channel_connections AS connection
  WHERE connection.status = 'active'
    AND connection.kind IN ('facebook_page', 'instagram')
    AND connection.access_token_ciphertext IS NOT NULL
    AND connection.key_version IS NOT NULL
    AND (p_after IS NULL OR connection.store_id > p_after)
  ORDER BY connection.store_id
  LIMIT 100
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION meta_posting_stores(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION meta_posting_stores(uuid) TO dakly_app;

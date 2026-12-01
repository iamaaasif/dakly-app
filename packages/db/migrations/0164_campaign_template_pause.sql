-- Only IDs cross RLS. The worker reads and locks each campaign in its store.
CREATE OR REPLACE FUNCTION campaign_send_work_stores(as_of timestamptz, after_store uuid, store_limit integer)
  RETURNS TABLE(store_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  WITH RECURSIVE page(store_id, position) AS (
    SELECT after_store, 0
    UNION ALL
    SELECT next_store.store_id, page.position + 1
    FROM page
    CROSS JOIN LATERAL (
      SELECT CASE WHEN page.store_id IS NULL THEN '00000000-0000-0000-0000-000000000000'::uuid
        ELSE (SELECT s.id FROM public.stores s WHERE s.id > page.store_id ORDER BY s.id LIMIT 1)
      END AS store_id
    ) AS floor
    CROSS JOIN LATERAL (
      SELECT candidate.store_id
      FROM (
        (SELECT c.store_id FROM public.campaigns c
          WHERE c.status = 'scheduled' AND c.scheduled_for <= as_of
            AND c.store_id >= floor.store_id
          ORDER BY c.store_id LIMIT 1)
        UNION ALL
        (SELECT c.store_id FROM public.campaigns c
          WHERE (c.status = 'sending'
            OR (c.status = 'cancelled' AND c.settlement_pending_at IS NOT NULL))
            AND c.store_id >= floor.store_id
          ORDER BY c.store_id LIMIT 1)
        UNION ALL
        (SELECT c.store_id FROM public.campaigns c
          WHERE c.counts_at IS NULL AND c.approved_at IS NOT NULL
            AND c.status IN ('paused', 'sent', 'cancelled', 'failed')
            AND c.store_id >= floor.store_id
          ORDER BY c.store_id LIMIT 1)
        UNION ALL
        -- A campaign paused for its WhatsApp template resumes once Meta approves it again.
        (SELECT c.store_id FROM public.campaigns c
          WHERE c.status = 'paused' AND c.pause_reason IN ('template_rejected', 'whatsapp_quality')
            AND c.store_id >= floor.store_id
          ORDER BY c.store_id LIMIT 1)
      ) AS candidate
      ORDER BY candidate.store_id LIMIT 1
    ) AS next_store
    WHERE page.position < greatest(0, least(coalesce(store_limit, 0), 100))
  )
  SELECT page.store_id FROM page WHERE page.position > 0 ORDER BY page.position
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION campaign_send_work_stores(timestamptz, uuid, integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION campaign_send_work_stores(timestamptz, uuid, integer) TO dakly_app;

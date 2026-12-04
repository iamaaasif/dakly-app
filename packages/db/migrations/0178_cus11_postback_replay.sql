CREATE FUNCTION public.retire_erased_postbacks(p_contact_id uuid, p_conversation_ids uuid[])
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  UPDATE public.outbox_events e
  SET payload = '{"postbackQueueCleanup":true}'::jsonb,
      published_at = COALESCE(e.published_at, now())
  WHERE e.store_id = NULLIF(current_setting('app.store_id', true), '')::uuid
    AND e.type = 'message.postback_received'
    AND e.payload->>'conversationId' IN (SELECT id::text FROM unnest(p_conversation_ids) ids(id))
    AND e.payload ? 'postback'
    AND NOT EXISTS (
      SELECT 1 FROM public.contacts c WHERE c.store_id = e.store_id AND c.id = p_contact_id
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.conversations v
      WHERE v.store_id = e.store_id AND v.id::text = e.payload->>'conversationId'
    )
$$;
--> statement-breakpoint
-- Repair earlier erasures only where the exact shop, contact and chat are still evidenced.
CREATE FUNCTION public.prepare_outbox_postback_queue_cleanup()
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  UPDATE public.outbox_events e
  SET payload = '{"postbackQueueCleanup":true}'::jsonb,
      published_at = COALESCE(e.published_at, now())
  WHERE e.type = 'message.postback_received'
    AND e.payload ? 'postback'
    AND EXISTS (
      SELECT 1 FROM public.outbox_events erased
      WHERE erased.store_id = e.store_id
        AND erased.type = 'contact.erased'
        AND (erased.payload->'conversationIds') ? (e.payload->>'conversationId')
        AND NOT EXISTS (
          SELECT 1 FROM public.contacts c
          WHERE c.store_id = erased.store_id AND c.id::text = erased.payload->>'contactId'
        )
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.conversations v
      WHERE v.store_id = e.store_id AND v.id::text = e.payload->>'conversationId'
    )
$$;
--> statement-breakpoint
CREATE FUNCTION public.read_outbox_postback(p_event_id uuid)
RETURNS TABLE (payload jsonb, occurred_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT e.payload, e.occurred_at
  FROM public.outbox_events e
  JOIN public.conversations v ON v.store_id = e.store_id AND v.id::text = e.payload->>'conversationId'
  JOIN public.contacts c ON c.store_id = v.store_id AND c.id = v.contact_id
  WHERE e.id = p_event_id
    AND e.store_id = NULLIF(current_setting('app.store_id', true), '')::uuid
    AND e.type = 'message.postback_received'
    AND e.payload ? 'postback'
    AND e.payload->>'contactId' = c.id::text
    AND c.deleted_at IS NULL
    AND (e.published_at IS NULL OR e.published_at >= now() - interval '7 days')
$$;
--> statement-breakpoint
CREATE FUNCTION public.outbox_postback_queue_cleanup(p_limit integer)
RETURNS TABLE (id uuid, store_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT e.id, e.store_id
  FROM public.outbox_events e
  WHERE e.type = 'message.postback_received' AND e.payload ? 'postbackQueueCleanup'
  ORDER BY e.id
  LIMIT LEAST(GREATEST(p_limit, 0), 100)
$$;
--> statement-breakpoint
CREATE FUNCTION public.finish_outbox_postback_queue_cleanup(p_event_id uuid, p_store_id uuid)
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  UPDATE public.outbox_events
  SET payload = payload - 'postbackQueueCleanup'
  WHERE id = p_event_id AND store_id = p_store_id
    AND type = 'message.postback_received' AND payload ? 'postbackQueueCleanup'
$$;
--> statement-breakpoint
-- Keep exact cleanup identities across worker downtime and the reference rollout.
CREATE OR REPLACE FUNCTION public.purge_published_outbox_batch(p_limit integer)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE processed_count integer;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 5000 THEN
    RAISE EXCEPTION 'p_limit must be between 1 and 5000' USING ERRCODE = '22023';
  END IF;
  WITH expired AS MATERIALIZED (
    SELECT id, type = 'message.postback_received' AND payload ? 'postback' AS needs_cleanup
    FROM public.outbox_events
    WHERE published_at < now() - interval '7 days'
      AND NOT (type = 'message.postback_received' AND payload ? 'postbackQueueCleanup')
    LIMIT p_limit FOR UPDATE SKIP LOCKED
  ), marked AS (
    -- Remove replay content now even if the legacy queue is unavailable. Keep just the exact
    -- shop and event identity in the row until its existing jobs can be scrubbed.
    UPDATE public.outbox_events e
    SET payload = '{"postbackQueueCleanup":true}'::jsonb
    FROM expired x WHERE e.id = x.id AND x.needs_cleanup
    RETURNING e.id
  ), deleted AS (
    DELETE FROM public.outbox_events e USING expired x
    WHERE e.id = x.id AND NOT x.needs_cleanup
    RETURNING e.id
  )
  SELECT (SELECT count(*) FROM marked) + (SELECT count(*) FROM deleted) INTO processed_count;
  RETURN processed_count;
END
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.retire_erased_postbacks(uuid, uuid[]) FROM PUBLIC;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.read_outbox_postback(uuid) FROM PUBLIC;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.prepare_outbox_postback_queue_cleanup() FROM PUBLIC;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.outbox_postback_queue_cleanup(integer) FROM PUBLIC;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.finish_outbox_postback_queue_cleanup(uuid, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.retire_erased_postbacks(uuid, uuid[]) TO dakly_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.read_outbox_postback(uuid) TO dakly_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.prepare_outbox_postback_queue_cleanup() TO dakly_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.outbox_postback_queue_cleanup(integer) TO dakly_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.finish_outbox_postback_queue_cleanup(uuid, uuid) TO dakly_app;

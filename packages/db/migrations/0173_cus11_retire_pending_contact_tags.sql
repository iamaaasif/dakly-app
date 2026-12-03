-- Keep the existing erasure hook callable during rollout. Retire pending rows with the same
-- timestamp the relay and purge already use, while preserving existing publication timestamps.
CREATE OR REPLACE FUNCTION public.redact_published_contact_tags(p_contact_ids uuid[])
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  UPDATE public.outbox_events e
  SET payload = e.payload - 'tag',
      published_at = COALESCE(e.published_at, now())
  FROM unnest(p_contact_ids) AS erased(contact_id)
  WHERE e.store_id = NULLIF(current_setting('app.store_id', true), '')::uuid
    AND e.type = 'contact.tag_added'
    AND e.payload->>'contactId' = erased.contact_id::text
    AND e.payload ? 'tag'
    AND NOT EXISTS (
      SELECT 1 FROM public.contacts c
      WHERE c.store_id = e.store_id AND c.id = erased.contact_id
    )
$$;
--> statement-breakpoint
CREATE FUNCTION public.read_outbox_contact_tag(p_event_id uuid)
RETURNS TABLE (payload jsonb, occurred_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT e.payload, e.occurred_at
  FROM public.outbox_events e
  WHERE e.id = p_event_id
    AND e.store_id = NULLIF(current_setting('app.store_id', true), '')::uuid
    AND e.type = 'contact.tag_added'
    AND e.payload ? 'tag'
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.read_outbox_contact_tag(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.read_outbox_contact_tag(uuid) TO dakly_app;

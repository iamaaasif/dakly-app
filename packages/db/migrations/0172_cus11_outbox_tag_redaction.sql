-- The global outbox grants the app only INSERT. Keep this update scoped to the current shop
-- and to already-published tag events, which the relay can no longer claim.
CREATE FUNCTION public.redact_published_contact_tags(p_contact_ids uuid[])
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  UPDATE public.outbox_events e
  SET payload = e.payload - 'tag'
  FROM unnest(p_contact_ids) AS erased(contact_id)
  WHERE e.store_id = NULLIF(current_setting('app.store_id', true), '')::uuid
    AND e.type = 'contact.tag_added'
    AND e.published_at IS NOT NULL
    AND e.payload->>'contactId' = erased.contact_id::text
    AND e.payload ? 'tag'
    AND NOT EXISTS (
      SELECT 1 FROM public.contacts c
      WHERE c.store_id = e.store_id AND c.id = erased.contact_id
    )
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.redact_published_contact_tags(uuid[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.redact_published_contact_tags(uuid[]) TO dakly_app;

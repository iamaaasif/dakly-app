ALTER TABLE "data_requests" ADD COLUMN "identity_evidence" text;--> statement-breakpoint
ALTER TABLE "data_requests" ADD COLUMN "retention_exception" text;--> statement-breakpoint
ALTER TABLE "data_requests" ADD COLUMN "completion_proof" text;--> statement-breakpoint
-- ADM-9: staff see data requests from every shop. Request metadata and the notes staff wrote are
-- returned; no customer, message or order content is read.
CREATE FUNCTION public.admin_data_request_queue(p_status text, p_limit integer)
RETURNS TABLE(
  id uuid, store_id uuid, store_name text, kind text, status text, contact_id uuid,
  due_at timestamptz, created_at timestamptz, completed_at timestamptz,
  handled_by_staff_id uuid, note text, identity_evidence text, retention_exception text,
  completion_proof text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT d.id, d.store_id, s.name, d.kind, d.status, d.contact_id, d.due_at, d.created_at,
    d.completed_at, d.handled_by_staff_id, d.note, d.identity_evidence, d.retention_exception,
    d.completion_proof
  FROM public.data_requests d
  JOIN public.stores s ON s.id = d.store_id
  WHERE CASE WHEN p_status IS NULL THEN d.status IN ('open', 'in_progress') ELSE d.status = p_status END
  ORDER BY d.due_at, d.id
  LIMIT greatest(1, least(coalesce(p_limit, 100), 200))
$$;
--> statement-breakpoint
CREATE FUNCTION public.admin_data_request_store(p_id uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT store_id FROM public.data_requests WHERE id = p_id
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.admin_data_request_queue(text, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.admin_data_request_queue(text, integer) TO dakly_app;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.admin_data_request_store(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.admin_data_request_store(uuid) TO dakly_app;

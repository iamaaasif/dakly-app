CREATE FUNCTION pending_refunds_before(p_before timestamptz, p_limit integer)
RETURNS TABLE(store_id uuid, refund_id uuid, payment_intent_id uuid, amount_poisha bigint, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 500 THEN
    RAISE EXCEPTION 'p_limit must be between 1 and 500';
  END IF;
  RETURN QUERY
  SELECT refund.store_id, refund.id, refund.payment_intent_id, refund.amount_poisha, refund.created_at
  FROM public.refunds AS refund
  WHERE refund.status = 'pending'
    AND refund.created_at <= p_before
  ORDER BY refund.created_at, refund.id
  LIMIT p_limit;
END
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION pending_refunds_before(timestamptz, integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION pending_refunds_before(timestamptz, integer) TO dakly_app;

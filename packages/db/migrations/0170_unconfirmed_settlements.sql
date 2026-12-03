CREATE INDEX "payment_intents_unconfirmed_settlement_idx" ON "payment_intents" USING btree ("id") WHERE "payment_intents"."flow" = 'billing' and not "payment_intents"."is_sandbox"
        and "payment_intents"."settled_at" is null and "payment_intents"."succeeded_at" is not null and "payment_intents"."verified_amount_poisha" > 0;--> statement-breakpoint
CREATE FUNCTION live_billing_payment_store(p_payment_id uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT payment.store_id
  FROM public.payment_intents AS payment
  WHERE payment.id = p_payment_id
    AND payment.flow = 'billing' AND NOT payment.is_sandbox
    AND payment.succeeded_at IS NOT NULL AND payment.verified_amount_poisha > 0;
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION live_billing_payment_store(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION live_billing_payment_store(uuid) TO dakly_app;--> statement-breakpoint
CREATE FUNCTION unconfirmed_settlement_payments(p_before timestamptz, p_after uuid, p_limit integer)
RETURNS TABLE(
  id uuid, store_id uuid, gateway text, gateway_transaction_id text, amount_poisha bigint, succeeded_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 500 THEN
    RAISE EXCEPTION 'p_limit must be between 1 and 500';
  END IF;
  RETURN QUERY
  SELECT payment.id, payment.store_id, payment.gateway, payment.gateway_transaction_id,
    payment.verified_amount_poisha, payment.succeeded_at
  FROM public.payment_intents AS payment
  WHERE payment.flow = 'billing' AND NOT payment.is_sandbox
    AND payment.settled_at IS NULL AND payment.succeeded_at IS NOT NULL
    AND payment.verified_amount_poisha > 0 AND payment.succeeded_at <= p_before
    AND (p_after IS NULL OR payment.id > p_after)
  ORDER BY payment.id
  LIMIT p_limit;
END
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION unconfirmed_settlement_payments(timestamptz, uuid, integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION unconfirmed_settlement_payments(timestamptz, uuid, integer) TO dakly_app;
--> statement-breakpoint
CREATE FUNCTION settlement_reference_conflicts(p_line_id uuid, p_payment_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.gateway_settlement_lines AS line
    JOIN public.payment_intents AS payment
      ON payment.gateway = line.gateway AND payment.gateway_transaction_id = line.gateway_transaction_id
    WHERE line.id = p_line_id AND payment.id <> p_payment_id
      AND payment.flow = 'billing' AND NOT payment.is_sandbox
  ) OR EXISTS (
    SELECT 1
    FROM public.payment_intents AS payment
    JOIN public.gateway_settlement_lines AS line
      ON line.gateway = payment.gateway AND line.gateway_transaction_id = payment.gateway_transaction_id
      AND line.amount_poisha = payment.verified_amount_poisha
    WHERE payment.id = p_payment_id AND line.id <> p_line_id
      AND payment.flow = 'billing' AND NOT payment.is_sandbox
      AND line.status IN ('unmatched', 'escalated')
  );
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION settlement_reference_conflicts(uuid, uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION settlement_reference_conflicts(uuid, uuid) TO dakly_app;

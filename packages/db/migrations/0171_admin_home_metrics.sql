-- Older subscription receipts stored the UTC period dates in their single line description.
CREATE FUNCTION public.admin_paid_subscription_periods(p_as_of timestamptz, p_store_id uuid DEFAULT NULL)
RETURNS TABLE(store_id uuid, period_start timestamptz, period_end timestamptz, subtotal_poisha bigint)
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp
AS $$
  WITH receipt_dates AS (
    SELECT invoice.store_id, invoice.period_start, invoice.period_end, invoice.subtotal_poisha, invoice.paid_at,
      CASE WHEN invoice.purchase_kind IS NULL AND jsonb_array_length(invoice.lines) = 1 THEN
        regexp_match(invoice.lines->0->>'name',
          ' plan, (?:monthly|quarterly|yearly) \(([0-9]{4}-[0-9]{2}-[0-9]{2}) to ([0-9]{4}-[0-9]{2}-[0-9]{2})\)$')
      END AS legacy_dates
    FROM public.invoices AS invoice
    WHERE invoice.kind = 'invoice' AND invoice.status = 'paid'
      AND (invoice.purchase_kind = 'subscription' OR invoice.purchase_kind IS NULL)
      AND invoice.paid_at <= p_as_of AND invoice.subtotal_poisha > 0
      AND (p_store_id IS NULL OR invoice.store_id = p_store_id)
      -- Subscription receipts issued before payment linking already required a verified live payment.
      AND NOT EXISTS (
        SELECT 1 FROM public.payment_intents AS payment
        WHERE payment.invoice_id = invoice.id AND payment.store_id = invoice.store_id
          AND (payment.is_sandbox OR payment.flow <> 'billing' OR payment.purpose <> 'subscription'
               OR payment.succeeded_at IS NULL OR coalesce(payment.verified_amount_poisha, 0) <= 0)
      )
  ),
  paid_periods AS (
    SELECT receipt.store_id, receipt.subtotal_poisha,
      coalesce(receipt.period_start, CASE WHEN pg_input_is_valid(legacy_dates[1], 'date')
        THEN greatest(receipt.paid_at, legacy_dates[1]::date::timestamp AT TIME ZONE 'UTC') END) AS started_at,
      coalesce(receipt.period_end, CASE WHEN pg_input_is_valid(legacy_dates[2], 'date')
        THEN legacy_dates[2]::date::timestamp AT TIME ZONE 'UTC' END) AS ends_at
    FROM receipt_dates AS receipt
  )
  SELECT period.store_id, period.started_at, period.ends_at, period.subtotal_poisha
  FROM paid_periods AS period
  WHERE period.started_at <= p_as_of AND period.ends_at > period.started_at;
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.admin_paid_subscription_periods(timestamptz, uuid) FROM PUBLIC;--> statement-breakpoint
CREATE FUNCTION public.admin_company_metrics(p_from timestamptz, p_as_of timestamptz, p_billing boolean)
RETURNS TABLE(sign_ups bigint, new_paying_shops bigint, mrr_poisha bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  WITH paid_periods AS (
    SELECT * FROM public.admin_paid_subscription_periods(p_as_of) WHERE p_billing
  ),
  first_periods AS (
    SELECT min(period_start) AS started_at FROM paid_periods GROUP BY store_id
  ),
  current_periods AS (
    -- Invoices preserve the charged price and period even when an early renewal advances the subscription.
    SELECT DISTINCT ON (period.store_id) period.subtotal_poisha,
      CASE
        WHEN period.period_end - period.period_start <= interval '31 days' THEN 1
        WHEN period.period_end - period.period_start <= interval '93 days' THEN 3
        ELSE 12
      END AS months
    FROM paid_periods AS period
    JOIN public.subscriptions AS subscription ON subscription.store_id = period.store_id
    WHERE subscription.status = 'active' AND period.period_end > p_as_of
    ORDER BY period.store_id, period.period_start DESC
  )
  SELECT
    (SELECT count(*) FROM public.stores AS shop WHERE shop.created_at >= p_from AND shop.created_at <= p_as_of),
    (SELECT count(*) FROM first_periods WHERE started_at >= p_from),
    (SELECT coalesce(round(sum(subtotal_poisha::numeric / months)), 0)::bigint FROM current_periods);
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.admin_company_metrics(timestamptz, timestamptz, boolean) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.admin_company_metrics(timestamptz, timestamptz, boolean) TO dakly_app;--> statement-breakpoint
CREATE FUNCTION public.admin_home_operations(
  p_from timestamptz, p_as_of timestamptz, p_unconfirmed_before timestamptz,
  p_renewals boolean, p_reconciliation boolean, p_abuse boolean, p_ai_cost boolean
)
RETURNS TABLE(failed_renewals bigint, open_reconciliation_items bigint, open_abuse_reports bigint, ai_cost_micro_usd bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT
    CASE WHEN p_renewals THEN (
      SELECT count(DISTINCT event.store_id) FROM public.outbox_events AS event
      WHERE event.type = 'subscription.past_due' AND event.payload->>'attempt' = '0'
        AND event.occurred_at >= p_from AND event.occurred_at <= p_as_of
        AND EXISTS (
          SELECT 1 FROM public.admin_paid_subscription_periods(event.occurred_at, event.store_id)
        )
    ) END,
    CASE WHEN p_reconciliation THEN (
      (SELECT count(*) FROM public.gateway_settlement_lines AS line WHERE line.status IN ('unmatched', 'escalated'))
      + (SELECT count(*) FROM public.payment_intents AS payment
         WHERE payment.flow = 'billing' AND NOT payment.is_sandbox AND payment.settled_at IS NULL
           AND payment.succeeded_at <= p_unconfirmed_before AND payment.verified_amount_poisha > 0)
    ) END,
    CASE WHEN p_abuse THEN (
      SELECT count(*) FROM public.abuse_reports AS report WHERE report.status = 'open'
    ) END,
    CASE WHEN p_ai_cost THEN (
      SELECT coalesce(sum(run.cost_micro_usd), 0)::bigint FROM public.ai_runs AS run
      WHERE run.created_at >= p_from AND run.created_at <= p_as_of
    ) END;
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.admin_home_operations(timestamptz, timestamptz, timestamptz, boolean, boolean, boolean, boolean) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.admin_home_operations(timestamptz, timestamptz, timestamptz, boolean, boolean, boolean, boolean) TO dakly_app;--> statement-breakpoint
CREATE FUNCTION public.admin_home_assigned_requests(p_staff_id uuid)
RETURNS TABLE(id uuid, kind text, due_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT request.id, request.kind, request.due_at
  FROM public.data_requests AS request
  WHERE request.handled_by_staff_id = p_staff_id AND request.status = 'in_progress'
  ORDER BY request.due_at, request.id
  LIMIT 10;
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.admin_home_assigned_requests(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.admin_home_assigned_requests(uuid) TO dakly_app;

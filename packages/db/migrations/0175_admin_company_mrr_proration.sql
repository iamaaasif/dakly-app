-- Older subscription receipts stored the UTC period dates in their single line description.
CREATE FUNCTION public.admin_subscription_reporting_periods(p_as_of timestamptz, p_store_id uuid DEFAULT NULL)
RETURNS TABLE(
  store_id uuid, period_start timestamptz, period_end timestamptz, subtotal_poisha bigint,
  invoice_id uuid, upgrade_terms jsonb
)
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp
AS $$
  WITH receipt_dates AS (
    SELECT invoice.store_id, invoice.period_start, invoice.period_end, invoice.subtotal_poisha, invoice.paid_at, invoice.id, upgrade.terms,
      CASE WHEN invoice.purchase_kind IS NULL AND jsonb_array_length(invoice.lines) = 1 THEN
        regexp_match(invoice.lines->0->>'name',
          ' plan, (?:monthly|quarterly|yearly) \(([0-9]{4}-[0-9]{2}-[0-9]{2}) to ([0-9]{4}-[0-9]{2}-[0-9]{2})\)$')
      END AS legacy_dates
    FROM public.invoices AS invoice
    LEFT JOIN LATERAL (
      SELECT payment.subscription_terms AS terms
      FROM public.payment_intents AS payment
      WHERE payment.store_id = invoice.store_id AND payment.invoice_id = invoice.id
        AND payment.succeeded_at <= p_as_of AND payment.subscription_terms ? 'upgrade'
      ORDER BY payment.succeeded_at DESC, payment.id DESC
      LIMIT 1
    ) AS upgrade ON true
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
    SELECT receipt.store_id, receipt.subtotal_poisha, receipt.id, receipt.terms,
      coalesce(receipt.period_start, CASE WHEN pg_input_is_valid(legacy_dates[1], 'date')
        THEN greatest(receipt.paid_at, legacy_dates[1]::date::timestamp AT TIME ZONE 'UTC') END) AS started_at,
      coalesce(receipt.period_end, CASE WHEN pg_input_is_valid(legacy_dates[2], 'date')
        THEN legacy_dates[2]::date::timestamp AT TIME ZONE 'UTC' END) AS ends_at
    FROM receipt_dates AS receipt
  )
  SELECT period.store_id, period.started_at, period.ends_at, period.subtotal_poisha, period.id, period.terms
  FROM paid_periods AS period
  WHERE period.started_at <= p_as_of AND period.ends_at > period.started_at;
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.admin_subscription_reporting_periods(timestamptz, uuid) FROM PUBLIC;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.admin_paid_subscription_periods(p_as_of timestamptz, p_store_id uuid DEFAULT NULL)
RETURNS TABLE(store_id uuid, period_start timestamptz, period_end timestamptz, subtotal_poisha bigint)
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT period.store_id, period.period_start, period.period_end, period.subtotal_poisha
  FROM public.admin_subscription_reporting_periods(p_as_of, p_store_id) AS period;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.admin_company_metrics(p_from timestamptz, p_as_of timestamptz, p_billing boolean)
RETURNS TABLE(sign_ups bigint, new_paying_shops bigint, mrr_poisha bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  WITH paid_periods AS (
    SELECT period.*, min(period.period_start) FILTER (WHERE period.upgrade_terms IS NULL)
      OVER (PARTITION BY period.store_id, period.period_end) AS full_receipt_start
    FROM public.admin_subscription_reporting_periods(p_as_of) AS period WHERE p_billing
  ),
  first_periods AS (
    SELECT min(period_start) AS started_at FROM paid_periods GROUP BY store_id
  ),
  current_periods AS (
    SELECT DISTINCT ON (period.store_id) period.*,
      subscription.coupon_id, subscription.coupon_ends_at,
      CASE WHEN subscription.current_period_end = period.period_end
        THEN subscription.current_period_start END AS subscription_start
    FROM paid_periods AS period
    JOIN public.subscriptions AS subscription ON subscription.store_id = period.store_id
    WHERE subscription.status = 'active' AND period.period_end > p_as_of
    ORDER BY period.store_id, period.period_start DESC, (period.upgrade_terms IS NOT NULL) DESC, period.invoice_id DESC
  ),
  current_prices AS (
    SELECT period.*, coupon.kind, coupon.discount_percent, coupon.discount_amount_poisha,
      CASE WHEN pg_input_is_valid(period.upgrade_terms #>> '{upgrade,pricePoisha}', 'bigint')
        THEN (period.upgrade_terms #>> '{upgrade,pricePoisha}')::bigint END AS upgrade_price,
      -- An early renewal can advance the current subscription before this paid period ends.
      coalesce(period.subscription_start, period.full_receipt_start) AS full_period_start
    FROM current_periods AS period
    LEFT JOIN public.coupons AS coupon ON coupon.id = period.coupon_id
  ),
  normalized_prices AS (
    SELECT
      CASE
        WHEN upgrade_terms IS NULL THEN subtotal_poisha
        WHEN upgrade_price IS NULL OR upgrade_price <= 0 THEN NULL
        WHEN kind IS NULL THEN upgrade_price
        WHEN coupon_ends_at IS NOT NULL AND coupon_ends_at <= full_period_start THEN upgrade_price
        -- An upgrade receipt did not record its original period start. If neither the base receipt
        -- nor the current subscription supplies it, a coupon that already expired is ambiguous.
        WHEN full_period_start IS NULL AND coupon_ends_at <= period_start THEN NULL
        WHEN kind = 'percent' THEN greatest(0, upgrade_price - floor(upgrade_price::numeric * discount_percent / 100))
        WHEN kind = 'amount' THEN greatest(0, upgrade_price - discount_amount_poisha)
      END AS recurring_price,
      CASE WHEN upgrade_terms IS NOT NULL THEN
        CASE upgrade_terms->>'billingCycle' WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 3 WHEN 'yearly' THEN 12 END
      ELSE
        CASE
          WHEN period_end - period_start <= interval '31 days' THEN 1
          WHEN period_end - period_start <= interval '93 days' THEN 3
          ELSE 12
        END
      END AS months
    FROM current_prices
  )
  SELECT
    (SELECT count(*) FROM public.stores AS shop WHERE shop.created_at >= p_from AND shop.created_at <= p_as_of),
    (SELECT count(*) FROM first_periods WHERE started_at >= p_from),
    (SELECT CASE WHEN count(*) FILTER (WHERE recurring_price IS NULL OR months IS NULL) = 0
      THEN coalesce(round(sum(recurring_price::numeric / months)), 0)::bigint END FROM normalized_prices);
$$;

-- Both reports use the same eligible paid periods for subscription counts and revenue.
CREATE FUNCTION public.admin_company_report(p_from timestamptz, p_as_of timestamptz, p_billing boolean)
RETURNS TABLE(
  sign_ups bigint, new_paying_shops bigint, mrr_poisha bigint,
  paying_shops bigint, active_trials bigint
)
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
      THEN coalesce(round(sum(recurring_price::numeric / months)), 0)::bigint END FROM normalized_prices),
    (SELECT count(*) FROM current_periods),
    (SELECT count(*) FROM public.subscriptions AS trial
      WHERE p_billing AND trial.status = 'trialing'
        AND trial.current_period_start <= p_as_of AND trial.trial_ends_at > p_as_of);
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.admin_company_report(timestamptz, timestamptz, boolean) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.admin_company_report(timestamptz, timestamptz, boolean) TO dakly_app;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.admin_company_metrics(p_from timestamptz, p_as_of timestamptz, p_billing boolean)
RETURNS TABLE(sign_ups bigint, new_paying_shops bigint, mrr_poisha bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT report.sign_ups, report.new_paying_shops, report.mrr_poisha
  FROM public.admin_company_report(p_from, p_as_of, p_billing) AS report;
$$;

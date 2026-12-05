CREATE FUNCTION public.admin_company_report_history(p_from timestamptz, p_until timestamptz, p_billing boolean)
RETURNS TABLE(sign_ups bigint, new_paying_shops bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT
    (SELECT count(*) FROM public.stores AS shop
      WHERE shop.created_at >= p_from AND shop.created_at < p_until),
    CASE WHEN p_billing THEN (
      SELECT count(*) FROM (
        -- The receipt reader takes an inclusive cutoff. Close the month before the next starts.
        SELECT min(period.period_start) AS started_at
        FROM public.admin_subscription_reporting_periods(p_until - interval '1 microsecond') AS period
        GROUP BY period.store_id
      ) AS first_periods WHERE first_periods.started_at >= p_from
    ) ELSE 0 END;
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.admin_company_report_history(timestamptz, timestamptz, boolean) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.admin_company_report_history(timestamptz, timestamptz, boolean) TO dakly_app;

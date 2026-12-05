CREATE TABLE "company_shop_activation" (
	"store_id" uuid PRIMARY KEY NOT NULL,
	"first_connected_at" timestamp with time zone,
	"first_chat_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "company_subscription_history" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "company_subscription_history_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"status" text,
	"billing_cycle" text,
	"period_start" timestamp with time zone,
	"period_end" timestamp with time zone,
	"period_price_poisha" bigint,
	"trial_ends_at" timestamp with time zone,
	"coupon_kind" text,
	"coupon_discount_percent" integer,
	"coupon_discount_poisha" bigint,
	"coupon_ends_at" timestamp with time zone,
	CONSTRAINT "company_subscription_history_status" CHECK ("company_subscription_history"."status" in ('trialing', 'active', 'past_due', 'read_only', 'cancelled')),
	CONSTRAINT "company_subscription_history_cycle" CHECK ("company_subscription_history"."billing_cycle" in ('monthly', 'quarterly', 'yearly')),
	CONSTRAINT "company_subscription_history_coupon_kind" CHECK ("company_subscription_history"."coupon_kind" in ('percent', 'amount'))
);
--> statement-breakpoint
ALTER TABLE "company_shop_activation" ADD CONSTRAINT "company_shop_activation_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_subscription_history" ADD CONSTRAINT "company_subscription_history_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "company_subscription_history_store_date_idx" ON "company_subscription_history" USING btree ("store_id","recorded_at","id");--> statement-breakpoint
ALTER TABLE public.company_subscription_history ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY company_subscription_history_isolation ON public.company_subscription_history
  USING (store_id = NULLIF(current_setting('app.store_id', true), '')::uuid)
  WITH CHECK (store_id = NULLIF(current_setting('app.store_id', true), '')::uuid);--> statement-breakpoint
GRANT SELECT ON public.company_subscription_history TO dakly_app;--> statement-breakpoint
ALTER TABLE public.company_shop_activation ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY company_shop_activation_isolation ON public.company_shop_activation
  USING (store_id = NULLIF(current_setting('app.store_id', true), '')::uuid)
  WITH CHECK (store_id = NULLIF(current_setting('app.store_id', true), '')::uuid);--> statement-breakpoint
GRANT SELECT ON public.company_shop_activation TO dakly_app;--> statement-breakpoint
CREATE FUNCTION public.record_company_subscription_state()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  coupon public.coupons%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    INSERT INTO public.company_subscription_history(store_id, recorded_at)
      VALUES (OLD.store_id, clock_timestamp());
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND
    ROW(NEW.status, NEW.billing_cycle, NEW.current_period_start, NEW.current_period_end,
        NEW.current_period_price_poisha, NEW.trial_ends_at, NEW.coupon_id, NEW.coupon_ends_at)
    IS NOT DISTINCT FROM
    ROW(OLD.status, OLD.billing_cycle, OLD.current_period_start, OLD.current_period_end,
        OLD.current_period_price_poisha, OLD.trial_ends_at, OLD.coupon_id, OLD.coupon_ends_at)
  THEN
    RETURN NEW;
  END IF;
  SELECT * INTO coupon FROM public.coupons WHERE id = NEW.coupon_id;
  INSERT INTO public.company_subscription_history(
    store_id, recorded_at, status, billing_cycle, period_start, period_end, period_price_poisha,
    trial_ends_at, coupon_kind, coupon_discount_percent, coupon_discount_poisha, coupon_ends_at
  ) VALUES (
    NEW.store_id, clock_timestamp(), NEW.status, NEW.billing_cycle, NEW.current_period_start,
    NEW.current_period_end, NEW.current_period_price_poisha, NEW.trial_ends_at,
    coupon.kind, coupon.discount_percent, coupon.discount_amount_poisha, NEW.coupon_ends_at
  );
  RETURN NEW;
END;
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.record_company_subscription_state() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER company_subscription_state_changes
AFTER INSERT OR UPDATE OR DELETE ON public.subscriptions
FOR EACH ROW EXECUTE FUNCTION public.record_company_subscription_state();--> statement-breakpoint
CREATE FUNCTION public.company_metrics_coverage_start()
RETURNS timestamptz LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT min(updated_at) FROM public.platform_daily_metrics
  WHERE metric = 'company_metrics_coverage' AND dimension = '';
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.company_metrics_coverage_start() FROM PUBLIC;--> statement-breakpoint
CREATE FUNCTION public.record_company_activation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  connected_at timestamptz;
  chat_at timestamptz;
  event_at timestamptz;
BEGIN
  IF TG_TABLE_NAME = 'channel_connections' THEN
    connected_at := NEW.connected_at;
  ELSIF NEW.direction = 'in' THEN
    chat_at := NEW.created_at;
  ELSE
    chat_at := NEW.sent_at;
  END IF;
  event_at := coalesce(connected_at, chat_at);
  IF event_at IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.stores AS shop WHERE shop.id = NEW.store_id
      AND shop.created_at >= public.company_metrics_coverage_start()
      AND event_at >= shop.created_at AND event_at <= shop.created_at + interval '14 days'
  ) THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.company_shop_activation AS activation(store_id, first_connected_at, first_chat_at)
  SELECT NEW.store_id, connected_at, chat_at
  WHERE NOT EXISTS (
    SELECT 1 FROM public.company_shop_activation AS seen WHERE seen.store_id = NEW.store_id
      AND ((connected_at IS NOT NULL AND seen.first_connected_at <= connected_at)
        OR (chat_at IS NOT NULL AND seen.first_chat_at <= chat_at))
  )
  ON CONFLICT (store_id) DO UPDATE SET
    first_connected_at = least(activation.first_connected_at, EXCLUDED.first_connected_at),
    first_chat_at = least(activation.first_chat_at, EXCLUDED.first_chat_at);
  RETURN NEW;
END;
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.record_company_activation() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER company_first_channel_connection
AFTER INSERT OR UPDATE OF status, connected_at ON public.channel_connections
FOR EACH ROW WHEN (NEW.status = 'active' AND NEW.kind IN ('facebook_page', 'instagram', 'whatsapp', 'website'))
EXECUTE FUNCTION public.record_company_activation();--> statement-breakpoint
CREATE TRIGGER company_first_chat_message
AFTER INSERT OR UPDATE OF status, sent_at ON public.messages
FOR EACH ROW WHEN (NEW.kind NOT IN ('note', 'system') AND (
    (NEW.direction = 'in' AND NEW.status = 'received')
    OR (NEW.direction = 'out' AND NEW.status IN ('sent', 'delivered', 'read'))))
EXECUTE FUNCTION public.record_company_activation();

--> statement-breakpoint
-- Seed the present state once. A legacy subscription's previous periods and trial dates are unknown.
WITH started AS (
  SELECT clock_timestamp() AS recorded_at
), coverage AS (
  INSERT INTO public.platform_daily_metrics(day, metric, dimension, value, updated_at)
  SELECT (recorded_at AT TIME ZONE 'UTC')::date, 'company_metrics_coverage', '', 1, recorded_at
  FROM started RETURNING updated_at
)
INSERT INTO public.company_subscription_history(
  store_id, recorded_at, status, billing_cycle, period_start, period_end, period_price_poisha,
  trial_ends_at, coupon_kind, coupon_discount_percent, coupon_discount_poisha, coupon_ends_at
)
SELECT subscription.store_id, coverage.updated_at, subscription.status, subscription.billing_cycle,
  subscription.current_period_start, subscription.current_period_end,
  subscription.current_period_price_poisha, subscription.trial_ends_at, coupon.kind,
  coupon.discount_percent, coupon.discount_amount_poisha, subscription.coupon_ends_at
FROM public.subscriptions AS subscription CROSS JOIN coverage
LEFT JOIN public.coupons AS coupon ON coupon.id = subscription.coupon_id;--> statement-breakpoint
-- Keep only shop-level metric facts alongside retained billing rows and the blanked store.
CREATE OR REPLACE FUNCTION public.purge_closed_store(p_store_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_retained constant text[] := ARRAY[
    'stores', 'audit_log', 'invoices', 'invoice_counters', 'subscriptions', 'subscription_items',
    'wallet_ledger', 'usage_events', 'payment_intents', 'payment_events', 'refunds',
    'gateway_settlement_lines', 'data_requests', 'company_subscription_history', 'company_shop_activation'
  ];
  v_pending text[];
  v_next text[];
  v_table text;
BEGIN
  PERFORM 1 FROM public.stores
    WHERE id = p_store_id AND status = 'closing' AND purged_at IS NULL AND delete_after <= now()
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store % is not due for purge', p_store_id USING ERRCODE = 'P0001';
  END IF;

  -- Retained rows must not keep shop data alive through a foreign key.
  UPDATE public.payment_intents SET order_id = NULL, credential_id = NULL WHERE store_id = p_store_id;
  UPDATE public.data_requests SET file_id = NULL, contact_id = NULL WHERE store_id = p_store_id;

  SELECT coalesce(array_agg(c.relname::text ORDER BY c.relname), '{}') INTO v_pending
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'store_id' AND NOT a.attisdropped
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
    AND c.relname <> ALL (v_retained);

  WHILE cardinality(v_pending) > 0 LOOP
    v_next := '{}';
    FOREACH v_table IN ARRAY v_pending LOOP
      BEGIN
        EXECUTE format('DELETE FROM public.%I WHERE store_id = $1', v_table) USING p_store_id;
      EXCEPTION WHEN foreign_key_violation THEN
        v_next := v_next || v_table;
      END;
    END LOOP;
    IF cardinality(v_next) = cardinality(v_pending) THEN
      RAISE EXCEPTION 'Store % purge is blocked by foreign keys on: %', p_store_id, v_next;
    END IF;
    v_pending := v_next;
  END LOOP;

  UPDATE public.stores SET
    name = 'Closed store', slug = NULL, legal_name = NULL, business_type = NULL, phone = NULL,
    email = NULL, website_url = NULL, address = NULL, district = NULL, vat_bin = NULL,
    trade_licence_number = NULL, logo_object_key = NULL, settings = '{}'::jsonb,
    suspended_reason = NULL, purged_at = now(), updated_at = now()
  WHERE id = p_store_id;
END
$$;
--> statement-breakpoint
CREATE FUNCTION public.company_subscription_state_at(p_at timestamptz)
RETURNS SETOF public.company_subscription_history
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT DISTINCT ON (store_id) history.*
  FROM public.company_subscription_history AS history
  WHERE recorded_at <= p_at
  ORDER BY store_id, recorded_at DESC, id DESC;
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.company_subscription_state_at(timestamptz) FROM PUBLIC;--> statement-breakpoint
CREATE FUNCTION public.company_paid_shops_at(p_at timestamptz)
RETURNS TABLE(store_id uuid, monthly_price numeric)
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp
AS $$
  WITH valid_periods AS (
    SELECT period.*, min(period.period_start) FILTER (WHERE period.upgrade_terms IS NULL)
      OVER (PARTITION BY period.store_id, period.period_end) AS full_receipt_start
    FROM public.admin_subscription_reporting_periods(p_at) AS period
    WHERE period.period_end > p_at
  ), current_periods AS (
    SELECT DISTINCT ON (period.store_id) period.*,
      saved.coupon_kind, saved.coupon_discount_percent, saved.coupon_discount_poisha, saved.coupon_ends_at,
      coalesce(CASE WHEN saved.period_end = period.period_end THEN saved.period_start END,
        period.full_receipt_start) AS full_period_start,
      CASE WHEN pg_input_is_valid(period.upgrade_terms #>> '{upgrade,pricePoisha}', 'bigint')
        THEN (period.upgrade_terms #>> '{upgrade,pricePoisha}')::bigint END AS upgrade_price
    FROM valid_periods AS period
    JOIN public.company_subscription_state_at(p_at) AS saved ON saved.store_id = period.store_id
    WHERE saved.status = 'active'
    ORDER BY period.store_id, period.period_start DESC, (period.upgrade_terms IS NOT NULL) DESC, period.invoice_id DESC
  ), prices AS (
    SELECT period.store_id,
      CASE
        WHEN upgrade_terms IS NULL THEN subtotal_poisha
        WHEN upgrade_price IS NULL OR upgrade_price <= 0 THEN NULL
        WHEN coupon_kind IS NULL THEN upgrade_price
        WHEN coupon_ends_at IS NOT NULL AND coupon_ends_at <= full_period_start THEN upgrade_price
        WHEN full_period_start IS NULL AND coupon_ends_at <= period_start THEN NULL
        WHEN coupon_kind = 'percent' THEN greatest(0, upgrade_price - floor(upgrade_price::numeric * coupon_discount_percent / 100))
        WHEN coupon_kind = 'amount' THEN greatest(0, upgrade_price - coupon_discount_poisha)
      END AS period_price,
      CASE WHEN upgrade_terms IS NOT NULL THEN
        CASE upgrade_terms->>'billingCycle' WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 3 WHEN 'yearly' THEN 12 END
      ELSE
        CASE WHEN period_end - period_start <= interval '31 days' THEN 1
          WHEN period_end - period_start <= interval '93 days' THEN 3 ELSE 12 END
      END AS months
    FROM current_periods AS period
  )
  SELECT prices.store_id, period_price::numeric / months FROM prices;
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.company_paid_shops_at(timestamptz) FROM PUBLIC;--> statement-breakpoint
CREATE FUNCTION public.admin_measured_company_month(
  p_from timestamptz, p_until timestamptz, p_now timestamptz, p_billing boolean
)
RETURNS TABLE(coverage_start timestamptz, paying_shops bigint, active_trials bigint,
  mrr_poisha bigint, churned_shops bigint, starting_paying_shops bigint, trial_ends bigint,
  trial_conversions bigint, activation_sign_ups bigint, activated_shops bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  WITH cutoffs AS (
    SELECT public.company_metrics_coverage_start() AS recorded_from,
      p_until - interval '1 microsecond' AS close_at,
      p_until + interval '7 days' - interval '1 microsecond' AS grace_at
  ), eligibility AS (
    SELECT *, p_billing AND recorded_from <= close_at AND p_until <= p_now AS measured_end,
      p_billing AND recorded_from <= p_from AND p_until + interval '7 days' <= p_now AS measured_grace,
      p_billing AND recorded_from <= p_from AND p_until + interval '14 days' <= p_now AS measured_activation
    FROM cutoffs
  ), end_paying AS MATERIALIZED (
    SELECT paid.* FROM eligibility AS bounds
    CROSS JOIN LATERAL public.company_paid_shops_at(bounds.close_at) AS paid WHERE bounds.measured_end
  ), start_paying AS MATERIALIZED (
    SELECT paid.* FROM eligibility AS bounds
    CROSS JOIN LATERAL public.company_paid_shops_at(p_from) AS paid WHERE bounds.measured_grace
  ), grace_receipts AS MATERIALIZED (
    SELECT period.* FROM eligibility AS bounds
    CROSS JOIN LATERAL public.admin_subscription_reporting_periods(bounds.grace_at) AS period
    WHERE bounds.measured_grace
  ), churn AS (
    SELECT count(*) AS starting,
      count(*) FILTER (WHERE ending.store_id IS NULL AND NOT EXISTS (
        SELECT 1 FROM grace_receipts AS receipt WHERE receipt.store_id = starting.store_id
          AND receipt.period_start >= p_until
      ) AND NOT EXISTS (
        -- The worker can apply a Free downgrade after midnight with no paid receipt.
        SELECT 1 FROM public.company_subscription_history AS saved
        WHERE saved.store_id = starting.store_id AND saved.status = 'active'
          AND saved.recorded_at BETWEEN p_from AND bounds.grace_at
          AND saved.period_start BETWEEN p_from AND bounds.grace_at
          AND saved.period_price_poisha = 0
      )) AS lost
    FROM start_paying AS starting CROSS JOIN eligibility AS bounds
    LEFT JOIN end_paying AS ending ON ending.store_id = starting.store_id
  ), last_trials AS (
    SELECT DISTINCT ON (history.store_id) history.store_id, history.trial_ends_at, history.recorded_at
    FROM public.company_subscription_history AS history CROSS JOIN eligibility AS bounds
    WHERE bounds.measured_grace AND history.status = 'trialing'
      AND history.trial_ends_at IS NOT NULL AND history.recorded_at <= bounds.grace_at
    ORDER BY history.store_id, history.recorded_at DESC, history.id DESC
  ), trial_outcomes AS (
    SELECT trial.trial_ends_at, min(receipt.period_start) AS first_paid_at
    FROM last_trials AS trial LEFT JOIN grace_receipts AS receipt ON receipt.store_id = trial.store_id
    WHERE trial.trial_ends_at >= p_from AND trial.trial_ends_at < p_until
      AND NOT EXISTS (
        SELECT 1 FROM public.company_subscription_history AS state WHERE state.store_id = trial.store_id
          AND state.recorded_at > trial.recorded_at AND state.recorded_at < trial.trial_ends_at
          AND (state.status IS NULL OR state.status IN ('cancelled', 'read_only'))
      )
    GROUP BY trial.store_id, trial.trial_ends_at
  ), activation AS (
    SELECT count(*) AS sign_ups, count(*) FILTER (
      WHERE fact.first_connected_at IS NOT NULL AND fact.first_chat_at IS NOT NULL
    ) AS activated
    FROM eligibility AS bounds CROSS JOIN public.stores AS shop
    LEFT JOIN public.company_shop_activation AS fact ON fact.store_id = shop.id
    WHERE bounds.measured_activation AND shop.created_at >= p_from AND shop.created_at < p_until
  )
  SELECT CASE WHEN p_billing THEN recorded_from END,
    CASE WHEN measured_end THEN (SELECT count(*) FROM end_paying) END,
    CASE WHEN measured_end THEN (
      SELECT count(*) FROM public.company_subscription_state_at(close_at) AS state
      WHERE state.status = 'trialing' AND state.period_start <= close_at AND state.trial_ends_at > close_at
    ) END,
    CASE WHEN measured_end THEN (
      SELECT CASE WHEN count(*) FILTER (WHERE monthly_price IS NULL) = 0
        THEN coalesce(round(sum(monthly_price)), 0)::bigint END FROM end_paying
    ) END,
    CASE WHEN measured_grace AND churn.starting >= 20 THEN churn.lost END,
    CASE WHEN measured_grace AND churn.starting >= 20 THEN churn.starting END,
    CASE WHEN measured_grace THEN (SELECT count(*) FROM trial_outcomes) END,
    CASE WHEN measured_grace THEN (SELECT count(*) FROM trial_outcomes
      WHERE first_paid_at >= trial_ends_at AND first_paid_at <= trial_ends_at + interval '7 days') END,
    CASE WHEN measured_activation THEN activation.sign_ups END,
    CASE WHEN measured_activation THEN activation.activated END
  FROM eligibility CROSS JOIN churn CROSS JOIN activation;
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.admin_measured_company_month(timestamptz, timestamptz, timestamptz, boolean) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.admin_measured_company_month(timestamptz, timestamptz, timestamptz, boolean) TO dakly_app;

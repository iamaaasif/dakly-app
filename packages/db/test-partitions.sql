-- Integration fixtures use fixed dates in October and November 2026, and a database migrated
-- later has no partitions for those months. The function only creates months from now on.
DO $$
DECLARE
  parent text;
  month_start timestamptz;
  partition_name text;
BEGIN
  FOREACH parent IN ARRAY ARRAY['audit_log', 'ai_runs', 'tracked_link_visits'] LOOP
    FOREACH month_start IN ARRAY ARRAY['2026-10-01 00:00+00', '2026-11-01 00:00+00']::timestamptz[] LOOP
      partition_name := parent || to_char(month_start AT TIME ZONE 'UTC', '"_y"YYYY"m"MM');
      CONTINUE WHEN to_regclass('public.' || partition_name) IS NOT NULL;
      EXECUTE format('CREATE TABLE public.%I PARTITION OF public.%I FOR VALUES FROM (%L) TO (%L)',
        partition_name, parent, month_start, month_start + interval '1 month');
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', partition_name);
      EXECUTE format('REVOKE ALL ON public.%I FROM dakly_app', partition_name);
    END LOOP;
  END LOOP;
END
$$;
select ensure_monthly_partitions(3);

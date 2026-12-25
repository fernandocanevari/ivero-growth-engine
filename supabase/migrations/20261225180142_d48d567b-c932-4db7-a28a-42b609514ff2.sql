-- lovable-cron-fallback-reviewed: P189-b explicitly requires a two-minute time-based scheduler; all checks passed, 720 daily checks and recurring idle database cost were explained, and NULL caps keep provider work disabled.
DO $collection_schedule$
DECLARE
  v_monitor_url text;
  v_scheduler_url text;
  v_command text;
BEGIN
  SELECT substring(command from 'https://[^''"[:space:]]+/functions/v1/monitor-llms-txt')
    INTO v_monitor_url
    FROM cron.job WHERE jobname = 'monitor-llms-txt-daily';
  IF v_monitor_url IS NULL THEN
    RAISE EXCEPTION 'collection_existing_http_url_missing';
  END IF;
  v_scheduler_url := regexp_replace(v_monitor_url, '/monitor-llms-txt$', '/collection-scheduler');
  v_command := format($callback$
    SELECT net.http_post(
      url := %L,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-collection-cron-secret', (
          SELECT decrypted_secret FROM vault.decrypted_secrets
          WHERE name = 'collection_cron_secret'
        )
      ),
      body := '{}'::jsonb
    );
  $callback$, v_scheduler_url);
  PERFORM cron.schedule('collection-scheduler-every-2-minutes', '*/2 * * * *', v_command);
END;
$collection_schedule$;
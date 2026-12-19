CREATE OR REPLACE FUNCTION public.get_simulation_quota(p_brand_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_plano text;
  v_limit integer;
  v_engines text[];
  v_engines_count integer;
  v_used integer;
  v_reserved integer;
  v_window_start timestamptz;
  v_oldest_counted timestamptz;
  v_resets_at timestamptz;
  v_next_release_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  v_plano := public.resolve_simulation_plan(v_uid, p_brand_id);
  IF v_plano IS NULL THEN RETURN NULL; END IF;

  v_window_start := now() - interval '30 days';
  SELECT count(*) INTO v_used FROM public.simulation_usage
    WHERE user_id = v_uid AND mode = 'simulator' AND counted = true
      AND created_at > v_window_start;

  SELECT min(created_at) INTO v_oldest_counted FROM public.simulation_usage
    WHERE user_id = v_uid AND mode = 'simulator' AND counted = true
      AND created_at > v_window_start;
  -- resets_at is when the oldest counted simulations leave the rolling window.
  v_resets_at := v_oldest_counted + interval '30 days';
  IF v_oldest_counted IS NOT NULL THEN
    SELECT count(*) INTO v_next_release_count FROM public.simulation_usage
      WHERE user_id = v_uid AND mode = 'simulator' AND counted = true
        AND created_at > v_window_start
        AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date
          = (v_oldest_counted AT TIME ZONE 'America/Sao_Paulo')::date;
  END IF;

  IF v_plano = 'admin' THEN
    SELECT count(DISTINCT engine) INTO v_engines_count
      FROM public.plan_limits, unnest(allowed_engines) AS engine;
    RETURN jsonb_build_object(
      'limit', NULL, 'used', v_used, 'remaining', NULL,
      'resets_at', v_resets_at, 'next_release_count', v_next_release_count,
      'engines_count', v_engines_count, 'plano', v_plano
    );
  END IF;

  SELECT simulations_per_month, allowed_engines INTO v_limit, v_engines
    FROM public.plan_limits WHERE plano = v_plano;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT count(*) INTO v_reserved FROM public.simulation_usage
    WHERE user_id = v_uid AND mode = 'simulator' AND counted = false
      AND error_message = '__reserved__' AND created_at > now() - interval '15 minutes'
      AND created_at > v_window_start;

  RETURN jsonb_build_object(
    'limit', v_limit,
    'used', v_used,
    'remaining', greatest(v_limit - v_used - v_reserved, 0),
    'resets_at', v_resets_at,
    'next_release_count', v_next_release_count,
    'engines_count', array_length(v_engines, 1),
    'plano', v_plano
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_simulation_quota(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_simulation_quota(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.reserve_simulation_quota(
  p_user_id uuid,
  p_brand_id uuid,
  p_engines text[]
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plano text;
  v_account_type text;
  v_limit integer;
  v_allowed text[];
  v_engines text[];
  v_needed integer;
  v_used integer;
  v_reserved integer;
  v_remaining integer;
  v_shortfall integer;
  v_window_start timestamptz;
  v_oldest_counted timestamptz;
  v_fit_counted timestamptz;
  v_resets_at timestamptz;
  v_reservations jsonb;
BEGIN
  v_plano := public.resolve_simulation_plan(p_user_id, p_brand_id);
  IF v_plano IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'error', 'plan_required');
  END IF;
  IF v_plano = 'admin' THEN
    RETURN jsonb_build_object('allowed', true, 'admin', true, 'reservations', '[]'::jsonb);
  END IF;

  SELECT simulations_per_month, allowed_engines INTO v_limit, v_allowed
    FROM public.plan_limits WHERE plano = v_plano;
  SELECT array_agg(engine) INTO v_engines
    FROM unnest(coalesce(p_engines, ARRAY[]::text[])) AS engine
    WHERE engine = ANY(v_allowed);
  v_needed := coalesce(array_length(v_engines, 1), 0);
  IF v_needed = 0 THEN
    RETURN jsonb_build_object('allowed', false, 'error', 'no_engines');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('simulation_quota:' || p_user_id::text, 0));
  v_window_start := now() - interval '30 days';
  SELECT count(*) INTO v_used FROM public.simulation_usage
    WHERE user_id = p_user_id AND mode = 'simulator' AND counted = true
      AND created_at > v_window_start;
  SELECT count(*) INTO v_reserved FROM public.simulation_usage
    WHERE user_id = p_user_id AND mode = 'simulator' AND counted = false
      AND error_message = '__reserved__' AND created_at > now() - interval '15 minutes'
      AND created_at > v_window_start;
  v_remaining := greatest(v_limit - v_used - v_reserved, 0);

  SELECT min(created_at) INTO v_oldest_counted FROM public.simulation_usage
    WHERE user_id = p_user_id AND mode = 'simulator' AND counted = true
      AND created_at > v_window_start;
  v_resets_at := v_oldest_counted + interval '30 days';

  IF v_remaining < v_needed THEN
    v_shortfall := v_needed - v_remaining;
    SELECT created_at INTO v_fit_counted FROM public.simulation_usage
      WHERE user_id = p_user_id AND mode = 'simulator' AND counted = true
        AND created_at > v_window_start
      ORDER BY created_at ASC
      OFFSET v_shortfall - 1 LIMIT 1;
    v_resets_at := CASE
      WHEN v_fit_counted IS NOT NULL THEN v_fit_counted + interval '30 days'
      ELSE now() + interval '15 minutes'
    END;
    RETURN jsonb_build_object(
      'allowed', false, 'error', 'quota_exceeded', 'needed', v_needed,
      'remaining', v_remaining, 'limit', v_limit, 'resets_at', v_resets_at
    );
  END IF;

  SELECT account_type INTO v_account_type FROM public.profiles WHERE user_id = p_user_id;
  WITH inserted AS (
    INSERT INTO public.simulation_usage (user_id, brand_id, mode, engine, counted, error_message)
    SELECT p_user_id, CASE WHEN v_account_type = 'agency' THEN p_brand_id ELSE NULL END,
      'simulator', engine, false, '__reserved__'
    FROM unnest(v_engines) AS engine
    RETURNING id, engine
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'engine', engine)), '[]'::jsonb)
    INTO v_reservations FROM inserted;

  RETURN jsonb_build_object(
    'allowed', true, 'admin', false, 'reservations', v_reservations,
    'needed', v_needed, 'remaining', v_remaining - v_needed,
    'limit', v_limit, 'resets_at', v_resets_at
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.reserve_simulation_quota(uuid, uuid, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_simulation_quota(uuid, uuid, text[]) TO service_role;
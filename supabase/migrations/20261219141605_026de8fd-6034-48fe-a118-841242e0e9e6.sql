CREATE TABLE public.plan_limits (
  plano text PRIMARY KEY,
  simulations_per_month integer NOT NULL,
  allowed_engines text[] NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.plan_limits TO authenticated;
GRANT ALL ON public.plan_limits TO service_role;
ALTER TABLE public.plan_limits ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can read plan limits" ON public.plan_limits
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins can manage plan limits" ON public.plan_limits
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER plan_limits_updated_at BEFORE UPDATE ON public.plan_limits
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.plan_limits (plano, simulations_per_month, allowed_engines) VALUES
  ('presenca', 60, ARRAY['ChatGPT', 'Gemini']),
  ('influencia', 300, ARRAY['ChatGPT', 'Gemini', 'Claude']),
  ('autoridade', 1000, ARRAY['ChatGPT', 'Gemini', 'Claude', 'Google Modo IA']);

CREATE TABLE public.simulation_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  brand_id uuid REFERENCES public.brand_settings(id) ON DELETE SET NULL,
  mode text NOT NULL,
  engine text NOT NULL,
  counted boolean NOT NULL DEFAULT false,
  error_message text,
  input_tokens integer,
  output_tokens integer,
  estimated_cost_usd numeric,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);
GRANT SELECT ON public.simulation_usage TO authenticated;
GRANT ALL ON public.simulation_usage TO service_role;
ALTER TABLE public.simulation_usage ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read their own simulation usage and admins can read all" ON public.simulation_usage
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));
CREATE INDEX simulation_usage_user_created_idx ON public.simulation_usage (user_id, created_at);
CREATE INDEX simulation_usage_brand_id_idx ON public.simulation_usage (brand_id);
CREATE TRIGGER simulation_usage_updated_at BEFORE UPDATE ON public.simulation_usage
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.resolve_simulation_plan(p_user_id uuid, p_brand_id uuid DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub public.assinaturas%ROWTYPE;
  v_account_type text;
  v_brand_plano text;
  v_brand_pretendido text;
  v_plano text;
  v_is_trial boolean := false;
  v_is_paid boolean := false;
BEGIN
  IF p_user_id IS NULL THEN RETURN NULL; END IF;
  IF public.has_role(p_user_id, 'admin') THEN RETURN 'admin'; END IF;

  SELECT * INTO v_sub FROM public.assinaturas
    WHERE user_id = p_user_id ORDER BY created_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF v_sub.status = 'ativo' THEN
    v_is_paid := true;
  ELSIF v_sub.status = 'trial' AND (v_sub.trial_ends_at IS NULL OR v_sub.trial_ends_at > now()) THEN
    v_is_trial := true;
  ELSIF v_sub.status IN ('inadimplente', 'atrasado') AND v_sub.carencia_ate > now() THEN
    v_is_paid := true;
  ELSIF v_sub.status = 'cancelado' AND v_sub.data_vencimento > now() THEN
    v_is_paid := true;
  ELSIF v_sub.status = 'pendente'
    AND v_sub.asaas_checkout_id IS NOT NULL
    AND v_sub.asaas_checkout_created_at > now() - interval '30 minutes' THEN
    v_is_trial := true;
  ELSE
    RETURN NULL;
  END IF;

  SELECT account_type INTO v_account_type FROM public.profiles WHERE user_id = p_user_id;

  IF v_account_type = 'agency' THEN
    SELECT plano, plano_pretendido INTO v_brand_plano, v_brand_pretendido
      FROM public.agency_brands
      WHERE agency_user_id = p_user_id AND brand_id = p_brand_id AND status = 'ativo'
      LIMIT 1;
    IF v_is_paid AND NOT v_is_trial THEN
      v_plano := v_brand_plano;
    ELSE
      v_plano := coalesce(v_brand_plano, v_brand_pretendido, v_sub.plano);
    END IF;
  ELSE
    v_plano := v_sub.plano;
  END IF;

  IF v_plano NOT IN ('presenca', 'influencia', 'autoridade') THEN RETURN NULL; END IF;
  RETURN v_plano;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.resolve_simulation_plan(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_simulation_plan(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.get_simulation_quota(p_brand_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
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
  v_month_start timestamptz;
  v_resets_at timestamptz;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  v_plano := public.resolve_simulation_plan(v_uid, p_brand_id);
  IF v_plano IS NULL THEN RETURN NULL; END IF;

  v_month_start := date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
  v_resets_at := (date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') + interval '1 month') AT TIME ZONE 'America/Sao_Paulo';
  SELECT count(*) INTO v_used FROM public.simulation_usage
    WHERE user_id = v_uid AND mode = 'simulator' AND counted = true AND created_at >= v_month_start;

  IF v_plano = 'admin' THEN
    SELECT count(DISTINCT engine) INTO v_engines_count
      FROM public.plan_limits, unnest(allowed_engines) AS engine;
    RETURN jsonb_build_object(
      'limit', NULL, 'used', v_used, 'remaining', NULL, 'resets_at', v_resets_at,
      'engines_count', v_engines_count, 'plano', v_plano
    );
  END IF;

  SELECT simulations_per_month, allowed_engines INTO v_limit, v_engines
    FROM public.plan_limits WHERE plano = v_plano;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT count(*) INTO v_reserved FROM public.simulation_usage
    WHERE user_id = v_uid AND mode = 'simulator' AND counted = false
      AND error_message = '__reserved__' AND created_at > now() - interval '15 minutes'
      AND created_at >= v_month_start;

  RETURN jsonb_build_object(
    'limit', v_limit,
    'used', v_used,
    'remaining', greatest(v_limit - v_used - v_reserved, 0),
    'resets_at', v_resets_at,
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
  v_month_start timestamptz;
  v_resets_at timestamptz;
  v_usage_ids jsonb;
BEGIN
  v_plano := public.resolve_simulation_plan(p_user_id, p_brand_id);
  IF v_plano IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'error', 'plan_required');
  END IF;
  IF v_plano = 'admin' THEN
    RETURN jsonb_build_object('allowed', true, 'admin', true, 'usage_ids', '[]'::jsonb);
  END IF;

  SELECT simulations_per_month, allowed_engines INTO v_limit, v_allowed
    FROM public.plan_limits WHERE plano = v_plano;
  SELECT array_agg(DISTINCT engine) INTO v_engines
    FROM unnest(coalesce(p_engines, ARRAY[]::text[])) AS engine
    WHERE engine = ANY(v_allowed);
  v_needed := coalesce(array_length(v_engines, 1), 0);
  IF v_needed = 0 THEN
    RETURN jsonb_build_object('allowed', false, 'error', 'no_engines');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('simulation_quota:' || p_user_id::text, 0));
  v_month_start := date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
  v_resets_at := (date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') + interval '1 month') AT TIME ZONE 'America/Sao_Paulo';
  SELECT count(*) INTO v_used FROM public.simulation_usage
    WHERE user_id = p_user_id AND mode = 'simulator' AND counted = true AND created_at >= v_month_start;
  SELECT count(*) INTO v_reserved FROM public.simulation_usage
    WHERE user_id = p_user_id AND mode = 'simulator' AND counted = false
      AND error_message = '__reserved__' AND created_at > now() - interval '15 minutes'
      AND created_at >= v_month_start;
  v_remaining := greatest(v_limit - v_used - v_reserved, 0);

  IF v_remaining < v_needed THEN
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
    RETURNING id
  )
  SELECT coalesce(jsonb_agg(id), '[]'::jsonb) INTO v_usage_ids FROM inserted;

  RETURN jsonb_build_object(
    'allowed', true, 'admin', false, 'usage_ids', v_usage_ids,
    'needed', v_needed, 'remaining', v_remaining - v_needed,
    'limit', v_limit, 'resets_at', v_resets_at
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.reserve_simulation_quota(uuid, uuid, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_simulation_quota(uuid, uuid, text[]) TO service_role;
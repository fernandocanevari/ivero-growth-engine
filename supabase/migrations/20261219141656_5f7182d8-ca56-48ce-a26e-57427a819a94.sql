DROP POLICY "Admins can manage plan limits" ON public.plan_limits;
DROP POLICY "Users can read their own simulation usage and admins can read all" ON public.simulation_usage;

CREATE POLICY "Admins can add plan limits" ON public.plan_limits
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role((select auth.uid()), 'admin'));
CREATE POLICY "Admins can change plan limits" ON public.plan_limits
  FOR UPDATE TO authenticated
  USING (public.has_role((select auth.uid()), 'admin'))
  WITH CHECK (public.has_role((select auth.uid()), 'admin'));
CREATE POLICY "Admins can remove plan limits" ON public.plan_limits
  FOR DELETE TO authenticated
  USING (public.has_role((select auth.uid()), 'admin'));
CREATE POLICY "Users can read their own simulation usage and admins can read all" ON public.simulation_usage
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR public.has_role((select auth.uid()), 'admin'));

CREATE OR REPLACE FUNCTION public.resolve_simulation_plan(p_user_id uuid, p_brand_id uuid DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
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
  IF coalesce(auth.role(), '') <> 'service_role' AND auth.uid() IS DISTINCT FROM p_user_id THEN RETURN NULL; END IF;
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
REVOKE EXECUTE ON FUNCTION public.resolve_simulation_plan(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_simulation_plan(uuid, uuid) TO authenticated, service_role;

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
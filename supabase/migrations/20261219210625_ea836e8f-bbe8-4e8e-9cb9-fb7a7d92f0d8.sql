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

  -- O Simulador exige uma conta paga; o diagnóstico não usa esta resolução.
  IF v_is_trial THEN RETURN NULL; END IF;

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
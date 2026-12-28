CREATE FUNCTION public.collection_owner_plan(p_user_id uuid, p_brand_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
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
REVOKE EXECUTE ON FUNCTION public.collection_owner_plan(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.collection_owner_plan(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.collection_interpretation_work_pending() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS (
 SELECT 1 FROM public.collection_answers a
 JOIN public.collection_readings r ON r.id=a.reading_id
 JOIN public.collection_answer_analysis x ON x.answer_id=a.id AND x.analysis_version=public.collection_analysis_version()
 JOIN public.brand_settings b ON b.id=a.brand_id
 CROSS JOIN LATERAL (SELECT coalesce(b.user_id,(SELECT agency_user_id FROM public.agency_brands ab WHERE ab.brand_id=b.id AND ab.status='ativo' ORDER BY ab.added_at DESC LIMIT 1)) AS owner_id) o
 JOIN public.collection_limits lim ON lim.plano=public.collection_owner_plan(o.owner_id,b.id)
 WHERE a.status='ok' AND r.status IN ('completed','partial','failed')
 AND lim.daily_cost_cap_usd IS NOT NULL AND lim.monthly_cost_cap_usd IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM public.collection_answer_interpretation i WHERE i.answer_id=a.id AND i.interpretation_version=public.collection_interpretation_version() AND (i.status='ok' OR i.attempts>=2))
 AND NOT EXISTS(SELECT 1 FROM public.collection_interpretation_leases l WHERE l.answer_id=a.id AND l.expires_at>now())
 AND coalesce((SELECT sum(CASE WHEN rr.status IN ('reserved','running') THEN rr.estimated_cost_usd ELSE rr.cost_usd END) FROM public.collection_readings rr WHERE rr.user_id=o.owner_id AND rr.reserved_at >= date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo' AND rr.reserved_at < (date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo')+interval '1 day'),0)
 + coalesce((SELECT sum(i.cost_usd) FROM public.collection_answer_interpretation i WHERE i.user_id=o.owner_id AND i.interpreted_at >= date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo' AND i.interpreted_at < (date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo')+interval '1 day'),0)
 + coalesce((SELECT sum(l.reserved_cost_usd) FROM public.collection_interpretation_leases l WHERE l.user_id=o.owner_id AND l.expires_at>now()),0)+0.05 <= lim.daily_cost_cap_usd
 AND coalesce((SELECT sum(CASE WHEN rr.status IN ('reserved','running') THEN rr.estimated_cost_usd ELSE rr.cost_usd END) FROM public.collection_readings rr WHERE rr.user_id=o.owner_id AND rr.reserved_at >= now()-interval '30 days'),0)
 + coalesce((SELECT sum(i.cost_usd) FROM public.collection_answer_interpretation i WHERE i.user_id=o.owner_id AND i.interpreted_at >= now()-interval '30 days'),0)
 + coalesce((SELECT sum(l.reserved_cost_usd) FROM public.collection_interpretation_leases l WHERE l.user_id=o.owner_id AND l.expires_at>now()),0)+0.05 <= lim.monthly_cost_cap_usd
 LIMIT 1);
$$;
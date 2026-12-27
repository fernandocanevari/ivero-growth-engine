CREATE TABLE public.collection_answer_interpretation (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 answer_id uuid NOT NULL REFERENCES public.collection_answers(id) ON DELETE CASCADE,
 reading_id uuid NOT NULL REFERENCES public.collection_readings(id) ON DELETE CASCADE,
 brand_id uuid NOT NULL REFERENCES public.brand_settings(id) ON DELETE CASCADE,
 user_id uuid NOT NULL, interpretation_version integer NOT NULL,
 status text NOT NULL CHECK(status IN ('ok','failed')), attempts integer NOT NULL DEFAULT 1,
 model text, cost_usd numeric NOT NULL DEFAULT 0,
 companies jsonb NOT NULL DEFAULT '[]'::jsonb,
 brand_reference text CHECK(brand_reference IN ('yes','no','unclear','not_asked')), brand_quote text,
 tone text CHECK(tone IN ('positive','neutral','negative','mixed')), tone_quote text,
 cited_confirmed boolean, discarded_unverified integer NOT NULL DEFAULT 0, error_code text,
 interpreted_at timestamptz NOT NULL DEFAULT now(), UNIQUE(answer_id,interpretation_version)
);
REVOKE ALL ON public.collection_answer_interpretation FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.collection_answer_interpretation TO authenticated;
GRANT ALL ON public.collection_answer_interpretation TO service_role;
ALTER TABLE public.collection_answer_interpretation ENABLE ROW LEVEL SECURITY;
CREATE POLICY collection_answer_interpretation_owner_select ON public.collection_answer_interpretation FOR SELECT TO authenticated USING ((select auth.uid())=user_id);
CREATE POLICY collection_answer_interpretation_brand_access_select ON public.collection_answer_interpretation FOR SELECT TO authenticated USING (brand_id IS NOT NULL AND public.has_brand_access(brand_id));
CREATE POLICY collection_answer_interpretation_admin_select ON public.collection_answer_interpretation FOR SELECT TO authenticated USING (public.has_role((select auth.uid()),'admin'));
CREATE INDEX collection_interpretation_brand_reading_idx ON public.collection_answer_interpretation(brand_id,reading_id);
CREATE INDEX collection_interpretation_reading_idx ON public.collection_answer_interpretation(reading_id);
CREATE INDEX collection_interpretation_user_time_idx ON public.collection_answer_interpretation(user_id,interpreted_at);
CREATE TABLE public.collection_interpretation_leases (
 answer_id uuid PRIMARY KEY REFERENCES public.collection_answers(id) ON DELETE CASCADE,
 user_id uuid NOT NULL, reserved_cost_usd numeric NOT NULL, expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.collection_interpretation_leases FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.collection_interpretation_leases TO service_role;
ALTER TABLE public.collection_interpretation_leases ENABLE ROW LEVEL SECURITY;
CREATE INDEX collection_interpretation_lease_owner_idx ON public.collection_interpretation_leases(user_id,expires_at);
CREATE FUNCTION public.collection_interpretation_version() RETURNS integer LANGUAGE sql IMMUTABLE SET search_path=public AS $$ SELECT 1 $$;
REVOKE ALL ON FUNCTION public.collection_interpretation_version() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.collection_interpretation_version() TO service_role;

CREATE OR REPLACE FUNCTION public.reserve_collection_reading(
  p_brand_id uuid,
  p_trigger text,
  p_estimated_cost_usd numeric
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner_id uuid;
  v_plano text;
  v_limits public.collection_limits%ROWTYPE;
  v_question_count integer;
  v_reading_id uuid;
  v_day_start timestamptz;
  v_daily_cost numeric;
  v_monthly_cost numeric;
BEGIN
  IF p_brand_id IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'plan_not_allowed');
  END IF;
  IF p_trigger NOT IN ('scheduled', 'manual') THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'invalid_trigger');
  END IF;
  IF p_estimated_cost_usd IS NULL OR p_estimated_cost_usd < 0 THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'invalid_cost');
  END IF;

  SELECT b.user_id INTO v_owner_id
    FROM public.brand_settings b
    WHERE b.id = p_brand_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'plan_not_allowed');
  END IF;

  IF v_owner_id IS NULL THEN
    SELECT ab.agency_user_id INTO v_owner_id
      FROM public.agency_brands ab
      WHERE ab.brand_id = p_brand_id AND ab.status = 'ativo'
      ORDER BY ab.added_at DESC
      LIMIT 1;
  END IF;
  IF v_owner_id IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'plan_not_allowed');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('collection_brand:' || p_brand_id::text, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('collection_account:' || v_owner_id::text, 0));

  v_plano := public.resolve_simulation_plan(v_owner_id, p_brand_id);
  IF v_plano IS NULL OR v_plano = 'admin' THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'plan_not_allowed');
  END IF;

  SELECT * INTO v_limits
    FROM public.collection_limits
    WHERE plano = v_plano;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'limits_not_set');
  END IF;

  IF v_limits.questions_per_brand IS NULL
    OR v_limits.repetitions IS NULL
    OR v_limits.min_days_between_readings IS NULL
    OR v_limits.question_lock_days IS NULL
    OR v_limits.allowed_engines IS NULL
    OR coalesce(array_length(v_limits.allowed_engines, 1), 0) = 0
    OR v_limits.daily_cost_cap_usd IS NULL
    OR v_limits.monthly_cost_cap_usd IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'limits_not_set');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.collection_readings r
    WHERE r.brand_id = p_brand_id
      AND (
        r.status IN ('reserved', 'running')
        OR (
          r.status IN ('completed', 'partial')
          AND r.reserved_at > now() - make_interval(days => v_limits.min_days_between_readings)
        )
      )
  ) THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'too_soon');
  END IF;

  v_day_start := date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
  SELECT coalesce(sum(
    CASE WHEN r.status IN ('reserved', 'running') THEN r.estimated_cost_usd ELSE r.cost_usd END
  ), 0) INTO v_daily_cost
    FROM public.collection_readings r
    WHERE r.user_id = v_owner_id
      AND r.reserved_at >= v_day_start
      AND r.reserved_at < v_day_start + interval '1 day';
  v_daily_cost := v_daily_cost
    + (SELECT coalesce(sum(i.cost_usd),0) FROM public.collection_answer_interpretation i WHERE i.user_id=v_owner_id AND i.interpreted_at >= v_day_start AND i.interpreted_at < v_day_start + interval '1 day')
    + (SELECT coalesce(sum(l.reserved_cost_usd),0) FROM public.collection_interpretation_leases l WHERE l.user_id=v_owner_id AND l.expires_at > now());
  IF v_daily_cost + p_estimated_cost_usd > v_limits.daily_cost_cap_usd THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'daily_cap');
  END IF;

  SELECT coalesce(sum(
    CASE WHEN r.status IN ('reserved', 'running') THEN r.estimated_cost_usd ELSE r.cost_usd END
  ), 0) INTO v_monthly_cost
    FROM public.collection_readings r
    WHERE r.user_id = v_owner_id
      AND r.reserved_at >= now() - interval '30 days';
  v_monthly_cost := v_monthly_cost
    + (SELECT coalesce(sum(i.cost_usd),0) FROM public.collection_answer_interpretation i WHERE i.user_id=v_owner_id AND i.interpreted_at >= now() - interval '30 days')
    + (SELECT coalesce(sum(l.reserved_cost_usd),0) FROM public.collection_interpretation_leases l WHERE l.user_id=v_owner_id AND l.expires_at > now());
  IF v_monthly_cost + p_estimated_cost_usd > v_limits.monthly_cost_cap_usd THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'monthly_cap');
  END IF;

  SELECT count(*) INTO v_question_count
    FROM public.collection_questions q
    WHERE q.brand_id = p_brand_id
      AND q.ativo = true
      AND q.confirmed_at IS NOT NULL;
  IF v_question_count <> v_limits.questions_per_brand THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'questions_not_ready');
  END IF;

  INSERT INTO public.collection_readings (
    brand_id, user_id, status, "trigger", engines, repetitions,
    questions_count, estimated_cost_usd
  ) VALUES (
    p_brand_id, v_owner_id, 'reserved', p_trigger, v_limits.allowed_engines,
    v_limits.repetitions, v_question_count, p_estimated_cost_usd
  )
  RETURNING id INTO v_reading_id;

  RETURN jsonb_build_object('allowed', true, 'id', v_reading_id);
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_collection_reading(uuid, text, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_collection_reading(uuid, text, numeric) TO service_role;
CREATE FUNCTION public.collection_interpretation_work_pending() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS (
 SELECT 1 FROM public.collection_answers a
 JOIN public.collection_readings r ON r.id=a.reading_id
 JOIN public.collection_answer_analysis x ON x.answer_id=a.id AND x.analysis_version=public.collection_analysis_version()
 JOIN public.brand_settings b ON b.id=a.brand_id
 CROSS JOIN LATERAL (SELECT coalesce(b.user_id,(SELECT agency_user_id FROM public.agency_brands ab WHERE ab.brand_id=b.id AND ab.status='ativo' ORDER BY ab.added_at DESC LIMIT 1)) AS owner_id) o
 JOIN public.collection_limits lim ON lim.plano=public.resolve_simulation_plan(o.owner_id,b.id)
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
REVOKE ALL ON FUNCTION public.collection_interpretation_work_pending() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.collection_interpretation_work_pending() TO service_role;
CREATE FUNCTION public.claim_collection_interpretations(p_limit integer DEFAULT 20) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v record; o uuid; p text; lim public.collection_limits%ROWTYPE; d timestamptz;
 daily numeric; monthly numeric; held numeric; result jsonb:='[]'; why text:='no_eligible'; n integer:=0;
 locked_brand uuid; claim_time timestamptz;
BEGIN
 -- A batch locks just one brand: brand first, account second, exactly like reserve_collection_reading.
 -- Restricting a batch to one brand avoids acquiring a second brand lock while holding an account lock.
 FOR v IN SELECT a.id,a.brand_id FROM public.collection_answers a
 JOIN public.collection_readings r ON r.id=a.reading_id
 JOIN public.collection_answer_analysis x ON x.answer_id=a.id AND x.analysis_version=public.collection_analysis_version()
 JOIN public.brand_settings b ON b.id=a.brand_id
 CROSS JOIN LATERAL (SELECT coalesce(b.user_id,(SELECT agency_user_id FROM public.agency_brands ab WHERE ab.brand_id=b.id AND ab.status='ativo' ORDER BY ab.added_at DESC LIMIT 1)) AS owner_id) o
 JOIN public.collection_limits budget_limits ON budget_limits.plano=public.resolve_simulation_plan(o.owner_id,b.id)
 WHERE a.status='ok' AND r.status IN ('completed','partial','failed')
 AND budget_limits.daily_cost_cap_usd IS NOT NULL AND budget_limits.monthly_cost_cap_usd IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM public.collection_answer_interpretation i WHERE i.answer_id=a.id AND i.interpretation_version=public.collection_interpretation_version() AND (i.status='ok' OR i.attempts>=2))
 AND NOT EXISTS(SELECT 1 FROM public.collection_interpretation_leases l WHERE l.answer_id=a.id AND l.expires_at>now())
 AND coalesce((SELECT sum(CASE WHEN rr.status IN ('reserved','running') THEN rr.estimated_cost_usd ELSE rr.cost_usd END) FROM public.collection_readings rr WHERE rr.user_id=o.owner_id AND rr.reserved_at >= date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo' AND rr.reserved_at < (date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo')+interval '1 day'),0)
 + coalesce((SELECT sum(i.cost_usd) FROM public.collection_answer_interpretation i WHERE i.user_id=o.owner_id AND i.interpreted_at >= date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo' AND i.interpreted_at < (date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo')+interval '1 day'),0)
 + coalesce((SELECT sum(l.reserved_cost_usd) FROM public.collection_interpretation_leases l WHERE l.user_id=o.owner_id AND l.expires_at>now()),0)+0.05 <= budget_limits.daily_cost_cap_usd
 AND coalesce((SELECT sum(CASE WHEN rr.status IN ('reserved','running') THEN rr.estimated_cost_usd ELSE rr.cost_usd END) FROM public.collection_readings rr WHERE rr.user_id=o.owner_id AND rr.reserved_at >= now()-interval '30 days'),0)
 + coalesce((SELECT sum(i.cost_usd) FROM public.collection_answer_interpretation i WHERE i.user_id=o.owner_id AND i.interpreted_at >= now()-interval '30 days'),0)
 + coalesce((SELECT sum(l.reserved_cost_usd) FROM public.collection_interpretation_leases l WHERE l.user_id=o.owner_id AND l.expires_at>now()),0)+0.05 <= budget_limits.monthly_cost_cap_usd
 ORDER BY a.executado_em,a.id LOOP
 IF locked_brand IS NOT NULL AND v.brand_id<>locked_brand THEN CONTINUE; END IF;
 IF locked_brand IS NULL THEN
 SELECT b.user_id INTO o FROM public.brand_settings b WHERE b.id=v.brand_id;
 IF o IS NULL THEN SELECT ab.agency_user_id INTO o FROM public.agency_brands ab WHERE ab.brand_id=v.brand_id AND ab.status='ativo' ORDER BY ab.added_at DESC LIMIT 1; END IF;
 IF o IS NULL THEN CONTINUE; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('collection_brand:'||v.brand_id::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('collection_account:'||o::text,0));
 locked_brand:=v.brand_id;
 p:=public.resolve_simulation_plan(o,v.brand_id);
 SELECT * INTO lim FROM public.collection_limits WHERE plano=p;
 IF NOT FOUND OR lim.daily_cost_cap_usd IS NULL OR lim.monthly_cost_cap_usd IS NULL THEN RETURN jsonb_build_object('answers','[]'::jsonb,'reason','limits_not_set'); END IF;
 d:=date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
 SELECT coalesce(sum(CASE WHEN r.status IN ('reserved','running') THEN r.estimated_cost_usd ELSE r.cost_usd END),0) INTO daily FROM public.collection_readings r WHERE r.user_id=o AND r.reserved_at>=d AND r.reserved_at<d+interval '1 day';
 SELECT coalesce(sum(CASE WHEN r.status IN ('reserved','running') THEN r.estimated_cost_usd ELSE r.cost_usd END),0) INTO monthly FROM public.collection_readings r WHERE r.user_id=o AND r.reserved_at>=now()-interval '30 days';
 daily:=daily+(SELECT coalesce(sum(i.cost_usd),0) FROM public.collection_answer_interpretation i WHERE i.user_id=o AND i.interpreted_at>=d AND i.interpreted_at<d+interval '1 day');
 monthly:=monthly+(SELECT coalesce(sum(i.cost_usd),0) FROM public.collection_answer_interpretation i WHERE i.user_id=o AND i.interpreted_at>=now()-interval '30 days');
 SELECT coalesce(sum(l.reserved_cost_usd),0) INTO held FROM public.collection_interpretation_leases l WHERE l.user_id=o AND l.expires_at>now();
 daily:=daily+held; monthly:=monthly+held;
 END IF;
 -- Recheck under the shared locks after a concurrent claimant has committed.
 IF EXISTS(SELECT 1 FROM public.collection_interpretation_leases l WHERE l.answer_id=v.id AND l.expires_at>now()) OR EXISTS(SELECT 1 FROM public.collection_answer_interpretation i WHERE i.answer_id=v.id AND i.interpretation_version=public.collection_interpretation_version() AND (i.status='ok' OR i.attempts>=2)) THEN CONTINUE; END IF;
 IF daily+0.05>lim.daily_cost_cap_usd THEN why:='daily_cap'; EXIT; END IF;
 IF monthly+0.05>lim.monthly_cost_cap_usd THEN why:='monthly_cap'; EXIT; END IF;
 claim_time:=clock_timestamp();
 INSERT INTO public.collection_interpretation_leases(answer_id,user_id,reserved_cost_usd,expires_at,created_at) VALUES(v.id,o,0.05,claim_time+interval '300 seconds',claim_time)
 ON CONFLICT(answer_id) DO UPDATE SET user_id=excluded.user_id,reserved_cost_usd=excluded.reserved_cost_usd,expires_at=excluded.expires_at,created_at=excluded.created_at;
 SELECT result||jsonb_build_array(jsonb_build_object('answer_id',a.id,'reading_id',a.reading_id,'brand_id',a.brand_id,'user_id',o,'text',a.resposta_texto,'engine',a.engine,
 'brand_name',b.brand_name,'host',public.collection_brand_host(b.website),'sector',b.sector,'coverage_type',b.coverage_type,'coverage_city',b.coverage_city,'coverage_state',b.coverage_state,'coverage_region',b.coverage_region,
 'brand_in_text',x.brand_in_text,'domain_in_text',x.domain_in_text,'domain_in_sources',x.domain_in_sources,'cited_in_text',x.cited_in_text,'name_single_word',x.matched_terms->'name_single_word',
 'interpretation_version',public.collection_interpretation_version(),'lease_created_at',claim_time,
 'competitors',coalesce((SELECT jsonb_agg(jsonb_build_object('name',c.nome,'url',c.url)) FROM public.competitors c WHERE c.brand_id=b.id AND c.aprovado_pelo_usuario),'[]'::jsonb))) INTO result
 FROM public.collection_answers a JOIN public.brand_settings b ON b.id=a.brand_id JOIN public.collection_answer_analysis x ON x.answer_id=a.id AND x.analysis_version=public.collection_analysis_version() WHERE a.id=v.id;
 daily:=daily+0.05;monthly:=monthly+0.05;n:=n+1;
 EXIT WHEN n>=least(50,greatest(1,coalesce(p_limit,20)));
 END LOOP;
 IF n=0 AND why='no_eligible' THEN
 SELECT b.id,coalesce(b.user_id,(SELECT agency_user_id FROM public.agency_brands ab WHERE ab.brand_id=b.id AND ab.status='ativo' ORDER BY ab.added_at DESC LIMIT 1)) AS owner_id INTO v
 FROM public.collection_answers a JOIN public.brand_settings b ON b.id=a.brand_id JOIN public.collection_readings r ON r.id=a.reading_id JOIN public.collection_answer_analysis x ON x.answer_id=a.id AND x.analysis_version=public.collection_analysis_version()
 WHERE a.status='ok' AND r.status IN ('completed','partial','failed') AND NOT EXISTS(SELECT 1 FROM public.collection_answer_interpretation i WHERE i.answer_id=a.id AND i.interpretation_version=public.collection_interpretation_version() AND (i.status='ok' OR i.attempts>=2)) AND NOT EXISTS(SELECT 1 FROM public.collection_interpretation_leases l WHERE l.answer_id=a.id AND l.expires_at>now()) ORDER BY a.executado_em,a.id LIMIT 1;
 IF FOUND THEN
 o:=v.owner_id;
 SELECT * INTO lim FROM public.collection_limits WHERE plano=public.resolve_simulation_plan(o,v.id);
 IF NOT FOUND OR lim.daily_cost_cap_usd IS NULL OR lim.monthly_cost_cap_usd IS NULL THEN why:='limits_not_set';
 ELSE
 d:=date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
 SELECT coalesce(sum(CASE WHEN r.status IN ('reserved','running') THEN r.estimated_cost_usd ELSE r.cost_usd END),0) INTO daily FROM public.collection_readings r WHERE r.user_id=o AND r.reserved_at>=d AND r.reserved_at<d+interval '1 day';
 SELECT coalesce(sum(CASE WHEN r.status IN ('reserved','running') THEN r.estimated_cost_usd ELSE r.cost_usd END),0) INTO monthly FROM public.collection_readings r WHERE r.user_id=o AND r.reserved_at>=now()-interval '30 days';
 daily:=daily+(SELECT coalesce(sum(i.cost_usd),0) FROM public.collection_answer_interpretation i WHERE i.user_id=o AND i.interpreted_at>=d AND i.interpreted_at<d+interval '1 day');
 monthly:=monthly+(SELECT coalesce(sum(i.cost_usd),0) FROM public.collection_answer_interpretation i WHERE i.user_id=o AND i.interpreted_at>=now()-interval '30 days');
 SELECT coalesce(sum(l.reserved_cost_usd),0) INTO held FROM public.collection_interpretation_leases l WHERE l.user_id=o AND l.expires_at>now();
 IF daily+held+0.05>lim.daily_cost_cap_usd THEN why:='daily_cap'; ELSE why:='monthly_cap'; END IF;
 END IF;
 END IF;
 END IF;
 RETURN jsonb_build_object('answers',result,'reason',CASE WHEN n>0 THEN NULL ELSE why END);
END $$;
REVOKE ALL ON FUNCTION public.claim_collection_interpretations(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_collection_interpretations(integer) TO service_role;
CREATE FUNCTION public.record_collection_interpretation(p_answer_id uuid,p_version integer,p_lease_created_at timestamptz,p_result jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a public.collection_answers%ROWTYPE; x public.collection_answer_analysis%ROWTYPE; l public.collection_interpretation_leases%ROWTYPE; ambiguous boolean; confirmed boolean; cost numeric;
BEGIN
 SELECT * INTO a FROM public.collection_answers WHERE id=p_answer_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'interpretation_answer_missing'; END IF;
 -- Same lock order as claim and measurement reservation; protects the lease-to-spend transition.
 PERFORM pg_advisory_xact_lock(hashtextextended('collection_brand:'||a.brand_id::text,0));
 SELECT * INTO l FROM public.collection_interpretation_leases WHERE answer_id=p_answer_id;
 IF NOT FOUND OR l.created_at IS DISTINCT FROM p_lease_created_at THEN RETURN jsonb_build_object('recorded',false,'reason','stale_lease'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('collection_account:'||l.user_id::text,0));
 SELECT * INTO x FROM public.collection_answer_analysis WHERE answer_id=p_answer_id AND analysis_version=public.collection_analysis_version();
 IF NOT FOUND OR p_version<>public.collection_interpretation_version() THEN RAISE EXCEPTION 'interpretation_version_invalid'; END IF;
 IF p_result->>'status' NOT IN ('ok','failed') OR p_result->>'status' IS NULL THEN RAISE EXCEPTION 'interpretation_status_invalid'; END IF;
 cost:=coalesce((p_result->>'cost_usd')::numeric,0);
 IF cost<0 OR cost>l.reserved_cost_usd THEN RAISE EXCEPTION 'interpretation_cost_invalid'; END IF;
 ambiguous:=x.brand_in_text IS TRUE AND x.domain_in_text IS NOT TRUE AND x.domain_in_sources IS NOT TRUE;
 confirmed:=CASE WHEN ambiguous THEN coalesce(p_result->>'brand_reference'='yes',false) ELSE x.cited_in_text END;
 INSERT INTO public.collection_answer_interpretation(answer_id,reading_id,brand_id,user_id,interpretation_version,status,model,cost_usd,companies,brand_reference,brand_quote,tone,tone_quote,cited_confirmed,discarded_unverified,error_code)
 VALUES(a.id,a.reading_id,a.brand_id,l.user_id,p_version,p_result->>'status',p_result->>'model',cost,coalesce(p_result->'companies','[]'),CASE WHEN ambiguous THEN coalesce(p_result->>'brand_reference','unclear') ELSE 'not_asked' END,p_result->>'brand_quote',p_result->>'tone',p_result->>'tone_quote',confirmed,coalesce((p_result->>'discarded_unverified')::integer,0),p_result->>'error_code')
 ON CONFLICT(answer_id,interpretation_version) DO UPDATE SET status=excluded.status,attempts=collection_answer_interpretation.attempts+1,model=excluded.model,
 -- Accumulate both failed and successful calls, never discard earlier attempt spend. Moving the timestamp forward conservatively retains that spend in current caps.
 cost_usd=collection_answer_interpretation.cost_usd+excluded.cost_usd,companies=excluded.companies,brand_reference=excluded.brand_reference,brand_quote=excluded.brand_quote,tone=excluded.tone,tone_quote=excluded.tone_quote,cited_confirmed=excluded.cited_confirmed,discarded_unverified=excluded.discarded_unverified,error_code=excluded.error_code,interpreted_at=now()
 WHERE collection_answer_interpretation.status='failed';
 DELETE FROM public.collection_interpretation_leases WHERE answer_id=p_answer_id AND created_at=p_lease_created_at;
 RETURN jsonb_build_object('recorded',true);
END $$;
REVOKE ALL ON FUNCTION public.record_collection_interpretation(uuid,integer,timestamptz,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_collection_interpretation(uuid,integer,timestamptz,jsonb) TO service_role;
CREATE VIEW public.collection_answer_results WITH (security_invoker=true) AS
 SELECT a.id AS answer_id,a.reading_id,a.brand_id,a.question_id,a.engine,a.repetition,
 x.brand_in_text,x.domain_in_text,x.domain_in_sources,x.used_as_source,x.cited_in_text,
 CASE WHEN x.brand_in_text IS TRUE AND x.domain_in_text IS NOT TRUE AND x.domain_in_sources IS NOT TRUE THEN CASE WHEN i.status='ok' THEN coalesce(i.cited_confirmed,false) ELSE NULL END ELSE x.cited_in_text END AS cited,
 (x.brand_in_text IS TRUE AND x.domain_in_text IS NOT TRUE AND x.domain_in_sources IS NOT TRUE AND i.status IS DISTINCT FROM 'ok') AS cited_pending,
 i.companies,i.tone,i.status AS interpretation_status
 FROM public.collection_answers a JOIN public.collection_answer_analysis x ON x.answer_id=a.id AND x.analysis_version=(SELECT max(v.analysis_version) FROM public.collection_answer_analysis v WHERE v.answer_id=a.id)
 LEFT JOIN public.collection_answer_interpretation i ON i.answer_id=a.id AND i.interpretation_version=(SELECT max(v.interpretation_version) FROM public.collection_answer_interpretation v WHERE v.answer_id=a.id);
REVOKE ALL ON public.collection_answer_results FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.collection_answer_results TO authenticated;
GRANT ALL ON public.collection_answer_results TO service_role;
DO $schedule$
DECLARE j record; target text; command_text text;
BEGIN
 SELECT * INTO j FROM cron.job WHERE jobname='collection-analysis-every-5-minutes';
 IF NOT FOUND OR j.schedule<>'*/5 * * * *' OR (btrim(j.command)<>'select public.analyze_collection_answers(200)' AND j.command NOT LIKE 'select public.analyze_collection_answers(200);%WHERE public.collection_interpretation_work_pending();') THEN RAISE EXCEPTION 'interpretation_analysis_schedule_mismatch'; END IF;
 SELECT regexp_replace(substring(command from 'https://[^''"[:space:]]+/functions/v1/collection-scheduler'),'/collection-scheduler$','/collection-interpret') INTO target FROM cron.job WHERE jobname='collection-scheduler-every-2-minutes';
 IF target IS NULL THEN RAISE EXCEPTION 'interpretation_existing_url_missing'; END IF;
 command_text:=format($callback$select public.analyze_collection_answers(200);
 select net.http_post(url := %L,
 headers := jsonb_build_object('Content-Type','application/json','x-collection-cron-secret',
 (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='collection_cron_secret')),
 body := '{}'::jsonb) WHERE public.collection_interpretation_work_pending();$callback$,target);
 EXECUTE format('GRANT EXECUTE ON FUNCTION public.collection_interpretation_work_pending() TO %I',j.username);
 PERFORM cron.alter_job(j.jobid,command:=command_text);
END $schedule$;
CREATE TABLE public.collection_question_suggestions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), brand_id uuid NOT NULL REFERENCES public.brand_settings(id) ON DELETE CASCADE,
 user_id uuid NOT NULL, status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','ready','failed','released')),
 questions text[], source text CHECK (source IN ('site','cadastro')), site_origin text, site_read_at timestamptz,
 model text, cost_usd numeric NOT NULL DEFAULT 0 CHECK (cost_usd >= 0), created_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
 CONSTRAINT collection_suggestion_ready CHECK (status <> 'ready' OR (questions IS NOT NULL AND cardinality(questions)=5 AND array_ndims(questions)=1 AND array_position(questions,NULL) IS NULL AND source IS NOT NULL AND model IS NOT NULL))
);
REVOKE ALL ON public.collection_question_suggestions FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.collection_question_suggestions TO authenticated;
GRANT ALL ON public.collection_question_suggestions TO service_role;
ALTER TABLE public.collection_question_suggestions ENABLE ROW LEVEL SECURITY;
CREATE POLICY collection_suggestions_read ON public.collection_question_suggestions FOR SELECT TO authenticated
 USING (EXISTS (SELECT 1 FROM public.brand_settings b WHERE b.id=brand_id AND b.user_id=(SELECT auth.uid())) OR public.has_brand_access(brand_id) OR public.has_role((SELECT auth.uid()),'admin'));
CREATE INDEX collection_suggestions_brand_created_idx ON public.collection_question_suggestions(brand_id,created_at DESC);
CREATE INDEX collection_suggestions_user_idx ON public.collection_question_suggestions(user_id);
-- Single source for both reservation and status: three counted attempts in 24h, ten-minute lease.
CREATE TABLE public.collection_suggestion_rules (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), max_per_24h integer NOT NULL CHECK(max_per_24h>0), lease_minutes integer NOT NULL CHECK(lease_minutes>0)
);
REVOKE ALL ON public.collection_suggestion_rules FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.collection_suggestion_rules TO service_role;
ALTER TABLE public.collection_suggestion_rules ENABLE ROW LEVEL SECURITY;
INSERT INTO public.collection_suggestion_rules(singleton,max_per_24h,lease_minutes) VALUES(true,3,10);
CREATE FUNCTION public.reserve_collection_suggestion(p_brand_id uuid,p_user_id uuid) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_rules public.collection_suggestion_rules%ROWTYPE; v_count integer; v_oldest timestamptz; v_id uuid; v_owner uuid; v_plan text; v_locked timestamptz;
BEGIN
 IF p_brand_id IS NULL OR p_user_id IS NULL THEN RETURN jsonb_build_object('ok',false,'reason','plan_not_allowed'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('collection_brand:'||p_brand_id::text,0));
 SELECT user_id INTO v_owner FROM public.brand_settings WHERE id=p_brand_id;
 IF v_owner IS NULL THEN SELECT agency_user_id INTO v_owner FROM public.agency_brands WHERE brand_id=p_brand_id AND status='ativo' ORDER BY added_at DESC LIMIT 1; END IF;
 v_plan:=public.resolve_simulation_plan(v_owner,p_brand_id);
 IF v_plan IS NULL OR NOT EXISTS(SELECT 1 FROM public.collection_limits WHERE plano=v_plan) THEN RETURN jsonb_build_object('ok',false,'reason','plan_not_allowed'); END IF;
 SELECT max(locked_until) INTO v_locked FROM public.collection_questions WHERE brand_id=p_brand_id AND ativo;
 IF v_locked>now() THEN RETURN jsonb_build_object('ok',false,'reason','locked','locked_until',v_locked); END IF;
 IF EXISTS(SELECT 1 FROM public.collection_readings WHERE brand_id=p_brand_id AND status IN ('reserved','running')) THEN RETURN jsonb_build_object('ok',false,'reason','reading_in_progress'); END IF;
 SELECT * INTO STRICT v_rules FROM public.collection_suggestion_rules WHERE singleton;
 IF EXISTS(SELECT 1 FROM public.collection_question_suggestions WHERE brand_id=p_brand_id AND status='reserved' AND created_at>now()-make_interval(mins=>v_rules.lease_minutes)) THEN RETURN jsonb_build_object('ok',false,'reason','suggestion_in_progress'); END IF;
 UPDATE public.collection_question_suggestions SET status='failed',finished_at=now() WHERE brand_id=p_brand_id AND status='reserved' AND created_at<=now()-make_interval(mins=>v_rules.lease_minutes);
 SELECT count(*),min(created_at) INTO v_count,v_oldest FROM public.collection_question_suggestions WHERE brand_id=p_brand_id AND created_at>now()-interval '24 hours' AND status IN ('reserved','ready','failed');
 IF v_count>=v_rules.max_per_24h THEN RETURN jsonb_build_object('ok',false,'reason','rate_limited','retry_after',v_oldest+interval '24 hours'); END IF;
 INSERT INTO public.collection_question_suggestions(brand_id,user_id) VALUES(p_brand_id,p_user_id) RETURNING id INTO v_id;
 RETURN jsonb_build_object('ok',true,'id',v_id);
END; $$;
REVOKE ALL ON FUNCTION public.reserve_collection_suggestion(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_collection_suggestion(uuid,uuid) TO service_role;
CREATE FUNCTION public.finish_collection_suggestion(p_id uuid,p_status text,p_questions text[],p_source text,p_site_origin text,p_site_read_at timestamptz,p_model text,p_cost_usd numeric) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF p_status IS NULL OR p_status NOT IN ('ready','failed','released') THEN RAISE EXCEPTION 'invalid_suggestion_transition'; END IF;
 IF p_status='ready' AND (p_questions IS NULL OR cardinality(p_questions)<>5 OR array_ndims(p_questions)<>1 OR array_position(p_questions,NULL) IS NOT NULL OR p_source IS NULL OR p_source NOT IN ('site','cadastro') OR p_model IS NULL OR btrim(p_model)='') THEN RAISE EXCEPTION 'invalid_ready_suggestion'; END IF;
 IF p_cost_usd IS NULL OR p_cost_usd<0 THEN RAISE EXCEPTION 'invalid_suggestion_cost'; END IF;
 UPDATE public.collection_question_suggestions SET status=p_status,questions=p_questions,source=p_source,site_origin=p_site_origin,site_read_at=p_site_read_at,model=p_model,cost_usd=p_cost_usd,finished_at=now() WHERE id=p_id AND status='reserved';
 IF NOT FOUND THEN RAISE EXCEPTION 'invalid_suggestion_transition'; END IF;
END; $$;
REVOKE ALL ON FUNCTION public.finish_collection_suggestion(uuid,text,text[],text,text,timestamptz,text,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finish_collection_suggestion(uuid,text,text[],text,text,timestamptz,text,numeric) TO service_role;
CREATE FUNCTION public.confirm_collection_questions(p_brand_id uuid,p_user_id uuid,p_texts text[],p_origins text[]) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_owner uuid; v_plan text; v_limits public.collection_limits%ROWTYPE; v_locked timestamptz; v_replaced integer; v_count integer;
BEGIN
 IF p_brand_id IS NULL OR p_user_id IS NULL THEN RETURN jsonb_build_object('ok',false,'reason','plan_not_allowed'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('collection_brand:'||p_brand_id::text,0));
 SELECT user_id INTO v_owner FROM public.brand_settings WHERE id=p_brand_id;
 IF v_owner IS NULL THEN SELECT agency_user_id INTO v_owner FROM public.agency_brands WHERE brand_id=p_brand_id AND status='ativo' ORDER BY added_at DESC LIMIT 1; END IF;
 v_plan:=public.resolve_simulation_plan(v_owner,p_brand_id);
 SELECT * INTO v_limits FROM public.collection_limits WHERE plano=v_plan;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','plan_not_allowed'); END IF;
 IF p_texts IS NULL OR cardinality(p_texts)<>v_limits.questions_per_brand OR array_ndims(p_texts)<>1 OR EXISTS(SELECT 1 FROM unnest(p_texts) t WHERE t IS NULL OR char_length(btrim(t)) NOT BETWEEN 8 AND 300) OR (SELECT count(DISTINCT lower(btrim(t))) FROM unnest(p_texts) t)<>v_limits.questions_per_brand OR p_origins IS NULL OR cardinality(p_origins)<>cardinality(p_texts) OR array_ndims(p_origins)<>1 OR EXISTS(SELECT 1 FROM unnest(p_origins) o WHERE o IS NULL OR o NOT IN ('ivero','cliente')) THEN RETURN jsonb_build_object('ok',false,'reason','invalid_questions'); END IF;
 SELECT max(locked_until) INTO v_locked FROM public.collection_questions WHERE brand_id=p_brand_id AND ativo;
 IF v_locked>now() THEN RETURN jsonb_build_object('ok',false,'reason','locked','locked_until',v_locked); END IF;
 IF EXISTS(SELECT 1 FROM public.collection_readings WHERE brand_id=p_brand_id AND status IN ('reserved','running')) THEN RETURN jsonb_build_object('ok',false,'reason','reading_in_progress'); END IF;
 -- No trigger bypass: text stays identical on deactivation; inactive rows leave the active-limit count before insertion.
 UPDATE public.collection_questions SET ativo=false WHERE brand_id=p_brand_id AND ativo;
 GET DIAGNOSTICS v_replaced=ROW_COUNT;
 v_locked:=now()+make_interval(days=>v_limits.question_lock_days);
 INSERT INTO public.collection_questions(brand_id,user_id,texto,origem,ativo,confirmed_at,locked_until)
 SELECT p_brand_id,v_owner,btrim(t.texto),o.origem,true,now(),v_locked FROM unnest(p_texts) WITH ORDINALITY t(texto,n) JOIN unnest(p_origins) WITH ORDINALITY o(origem,n) USING(n);
 SELECT count(*) INTO v_count FROM public.collection_questions WHERE brand_id=p_brand_id AND ativo AND confirmed_at IS NOT NULL;
 IF v_count<>v_limits.questions_per_brand THEN RAISE EXCEPTION 'collection_questions_not_atomic'; END IF;
 RETURN jsonb_build_object('ok',true,'locked_until',v_locked,'replaced',v_replaced);
END; $$;
REVOKE ALL ON FUNCTION public.confirm_collection_questions(uuid,uuid,text[],text[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_collection_questions(uuid,uuid,text[],text[]) TO service_role;
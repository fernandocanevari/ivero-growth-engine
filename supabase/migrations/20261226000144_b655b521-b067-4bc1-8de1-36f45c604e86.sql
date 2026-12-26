CREATE OR REPLACE FUNCTION public.reserve_collection_suggestion(p_brand_id uuid,p_user_id uuid) RETURNS jsonb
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
 IF v_locked>now() AND EXISTS(SELECT 1 FROM public.collection_readings WHERE brand_id=p_brand_id) THEN RETURN jsonb_build_object('ok',false,'reason','locked','locked_until',v_locked); END IF;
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
CREATE OR REPLACE FUNCTION public.confirm_collection_questions(p_brand_id uuid,p_user_id uuid,p_texts text[],p_origins text[]) RETURNS jsonb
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
 IF v_locked>now() AND EXISTS(SELECT 1 FROM public.collection_readings WHERE brand_id=p_brand_id) THEN RETURN jsonb_build_object('ok',false,'reason','locked','locked_until',v_locked); END IF;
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
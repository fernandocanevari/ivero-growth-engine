ALTER TABLE public.collection_answer_interpretation ADD COLUMN IF NOT EXISTS brand_position integer;
DO $constraint$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.collection_answer_interpretation'::regclass AND conname='collection_answer_interpretation_brand_position_check') THEN
  ALTER TABLE public.collection_answer_interpretation ADD CONSTRAINT collection_answer_interpretation_brand_position_check CHECK (brand_position IS NULL OR brand_position >= 1);
 END IF;
END $constraint$;
CREATE OR REPLACE FUNCTION public.record_collection_interpretation(p_answer_id uuid,p_version integer,p_lease_created_at timestamptz,p_result jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a public.collection_answers%ROWTYPE; x public.collection_answer_analysis%ROWTYPE; l public.collection_interpretation_leases%ROWTYPE; ambiguous boolean; confirmed boolean; cost numeric; v_brand_position integer;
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
 v_brand_position:=CASE
  WHEN confirmed AND jsonb_typeof(p_result->'brand_position')='number' AND (p_result->>'brand_position')~'^[0-9]{1,4}$'
  THEN CASE WHEN (p_result->>'brand_position')::integer>=1 THEN (p_result->>'brand_position')::integer ELSE NULL END
  ELSE NULL
 END;
 INSERT INTO public.collection_answer_interpretation(answer_id,reading_id,brand_id,user_id,interpretation_version,status,model,cost_usd,companies,brand_reference,brand_quote,tone,tone_quote,cited_confirmed,discarded_unverified,error_code,brand_position)
 VALUES(a.id,a.reading_id,a.brand_id,l.user_id,p_version,p_result->>'status',p_result->>'model',cost,coalesce(p_result->'companies','[]'),CASE WHEN ambiguous THEN coalesce(p_result->>'brand_reference','unclear') ELSE 'not_asked' END,p_result->>'brand_quote',p_result->>'tone',p_result->>'tone_quote',confirmed,coalesce((p_result->>'discarded_unverified')::integer,0),p_result->>'error_code',v_brand_position)
 ON CONFLICT(answer_id,interpretation_version) DO UPDATE SET status=excluded.status,attempts=collection_answer_interpretation.attempts+1,model=excluded.model,
 -- Accumulate both failed and successful calls, never discard earlier attempt spend. Moving the timestamp forward conservatively retains that spend in current caps.
 cost_usd=collection_answer_interpretation.cost_usd+excluded.cost_usd,companies=excluded.companies,brand_reference=excluded.brand_reference,brand_quote=excluded.brand_quote,tone=excluded.tone,tone_quote=excluded.tone_quote,cited_confirmed=excluded.cited_confirmed,discarded_unverified=excluded.discarded_unverified,error_code=excluded.error_code,brand_position=excluded.brand_position,interpreted_at=now()
 WHERE collection_answer_interpretation.status='failed';
 DELETE FROM public.collection_interpretation_leases WHERE answer_id=p_answer_id AND created_at=p_lease_created_at;
 RETURN jsonb_build_object('recorded',true);
END $$;
REVOKE ALL ON FUNCTION public.record_collection_interpretation(uuid,integer,timestamptz,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_collection_interpretation(uuid,integer,timestamptz,jsonb) TO service_role;
CREATE OR REPLACE VIEW public.collection_answer_results WITH (security_invoker=true) AS
 SELECT a.id AS answer_id,a.reading_id,a.brand_id,a.question_id,a.engine,a.repetition,
 x.brand_in_text,x.domain_in_text,x.domain_in_sources,x.used_as_source,x.cited_in_text,
 CASE WHEN x.brand_in_text IS TRUE AND x.domain_in_text IS NOT TRUE AND x.domain_in_sources IS NOT TRUE THEN CASE WHEN i.status='ok' THEN coalesce(i.cited_confirmed,false) ELSE NULL END ELSE x.cited_in_text END AS cited,
 (x.brand_in_text IS TRUE AND x.domain_in_text IS NOT TRUE AND x.domain_in_sources IS NOT TRUE AND i.status IS DISTINCT FROM 'ok') AS cited_pending,
 i.companies,i.tone,i.status AS interpretation_status,i.brand_position
 FROM public.collection_answers a JOIN public.collection_answer_analysis x ON x.answer_id=a.id AND x.analysis_version=(SELECT max(v.analysis_version) FROM public.collection_answer_analysis v WHERE v.answer_id=a.id)
 LEFT JOIN public.collection_answer_interpretation i ON i.answer_id=a.id AND i.interpretation_version=(SELECT max(v.interpretation_version) FROM public.collection_answer_interpretation v WHERE v.answer_id=a.id);
REVOKE ALL ON public.collection_answer_results FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.collection_answer_results TO authenticated;
GRANT ALL ON public.collection_answer_results TO service_role;
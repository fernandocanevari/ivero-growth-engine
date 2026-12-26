-- Disposable PostgreSQL only; all fixtures, caps and function tests are rolled back.
BEGIN;
CREATE TEMP TABLE checks(name text PRIMARY KEY);
CREATE FUNCTION pg_temp.check_true(p_name text,p_value boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF p_value IS DISTINCT FROM true THEN RAISE EXCEPTION 'failed: %',p_name; END IF; INSERT INTO checks VALUES(p_name); END $$;
INSERT INTO public.brand_settings(id,user_id) VALUES('10000000-0000-4000-8000-000000000080','20000000-0000-4000-8000-000000000080'),('10000000-0000-4000-8000-000000000081','20000000-0000-4000-8000-000000000081');
INSERT INTO public.assinaturas(user_id,status,plano) VALUES('20000000-0000-4000-8000-000000000080','ativo','presenca');
SELECT set_config('request.jwt.claim.role','service_role',true);
DO $$
DECLARE b uuid:='10000000-0000-4000-8000-000000000080';u uuid:='20000000-0000-4000-8000-000000000080';other_b uuid:='10000000-0000-4000-8000-000000000081';texts text[]:=ARRAY['Como escolher um dentista?','Qual tratamento é acessível?','Como avaliar a qualidade?','Qual opção atende crianças?','Como tratar dentes sensíveis?'];new_texts text[]:=ARRAY['Como escolher um dentista com cuidado?','Qual tratamento é acessível?','Como avaliar a qualidade?','Qual opção atende crianças?','Como tratar dentes sensíveis?'];origins text[]:=ARRAY['ivero','ivero','ivero','ivero','ivero'];r jsonb;old_ids uuid[];old_texts text[];sid uuid;s text;dt timestamptz;f text;n integer;
BEGIN
 r:=public.confirm_collection_questions(b,u,texts,origins);PERFORM pg_temp.check_true('first confirm succeeds',r->>'ok'='true');
 SELECT array_agg(id ORDER BY id),array_agg(texto ORDER BY id) INTO old_ids,old_texts FROM public.collection_questions WHERE brand_id=b AND ativo;
 r:=public.confirm_collection_questions(b,u,new_texts,origins);PERFORM pg_temp.check_true('second confirm replaces five in window',r->>'ok'='true' AND (r->>'replaced')::int=5);
 PERFORM pg_temp.check_true('first five inactive unchanged',(SELECT count(*)=5 AND array_agg(texto ORDER BY id)=old_texts FROM public.collection_questions WHERE id=ANY(old_ids) AND NOT ativo));
 PERFORM pg_temp.check_true('new five active with 100 days',(SELECT count(*)=5 AND bool_and(locked_until=confirmed_at+interval '100 days') FROM public.collection_questions WHERE brand_id=b AND ativo));
 r:=public.reserve_collection_suggestion(b,u);PERFORM pg_temp.check_true('suggest reservation allowed in window',r->>'ok'='true');sid:=(r->>'id')::uuid;
 PERFORM public.finish_collection_suggestion(sid,'released',NULL,NULL,NULL,NULL,NULL,0);
 FOREACH s IN ARRAY ARRAY['reserved','running','completed','partial','failed'] LOOP
  INSERT INTO public.collection_readings(brand_id,user_id,status,"trigger",engines,repetitions,questions_count,estimated_cost_usd) VALUES(b,u,s,'manual',ARRAY['chatgpt'],1,5,0);
  r:=public.confirm_collection_questions(b,u,texts,origins);PERFORM pg_temp.check_true(s||' confirm locked first',r->>'reason'='locked' AND r->>'locked_until' IS NOT NULL);
  r:=public.reserve_collection_suggestion(b,u);PERFORM pg_temp.check_true(s||' suggest locked first',r->>'reason'='locked');
  DELETE FROM public.collection_readings WHERE brand_id=b;
 END LOOP;
 FOREACH dt IN ARRAY ARRAY[now()-interval '10 years',now()+interval '10 years'] LOOP
  INSERT INTO public.collection_readings(brand_id,user_id,status,"trigger",engines,repetitions,questions_count,estimated_cost_usd,reserved_at) VALUES(b,u,'completed','manual',ARRAY['chatgpt'],1,5,0,dt);
  r:=public.confirm_collection_questions(b,u,texts,origins);PERFORM pg_temp.check_true(dt::text||' date irrelevant confirm locked',r->>'reason'='locked');
  r:=public.reserve_collection_suggestion(b,u);PERFORM pg_temp.check_true(dt::text||' date irrelevant suggest locked',r->>'reason'='locked');
  DELETE FROM public.collection_readings WHERE brand_id=b;
 END LOOP;
 INSERT INTO public.collection_readings(brand_id,user_id,status,"trigger",engines,repetitions,questions_count,estimated_cost_usd) VALUES(other_b,u,'running','manual',ARRAY['chatgpt'],1,5,0);
 r:=public.confirm_collection_questions(b,u,texts,origins);PERFORM pg_temp.check_true('other brand reading does not block confirm',r->>'ok'='true');
 r:=public.reserve_collection_suggestion(b,u);PERFORM pg_temp.check_true('other brand reading does not block suggest',r->>'ok'='true');sid:=(r->>'id')::uuid;PERFORM public.finish_collection_suggestion(sid,'released',NULL,NULL,NULL,NULL,NULL,0);
 FOR n IN 1..3 LOOP
  r:=public.reserve_collection_suggestion(b,u);PERFORM pg_temp.check_true('window attempt '||n||' allowed',r->>'ok'='true');sid:=(r->>'id')::uuid;
  PERFORM public.finish_collection_suggestion(sid,'failed',NULL,NULL,NULL,NULL,'claude-sonnet-4-6',0);
 END LOOP;
 r:=public.reserve_collection_suggestion(b,u);PERFORM pg_temp.check_true('fourth window attempt rate limited',r->>'reason'='rate_limited');
 PERFORM pg_temp.check_true('only three counted in window',(SELECT count(*)=3 FROM public.collection_question_suggestions WHERE brand_id=b AND status IN ('reserved','ready','failed')));
 INSERT INTO public.collection_readings(brand_id,user_id,status,"trigger",engines,repetitions,questions_count,estimated_cost_usd) VALUES(b,u,'completed','manual',ARRAY['chatgpt'],1,5,0);
 UPDATE public.collection_questions SET locked_until=now()-interval '1 second' WHERE brand_id=b AND ativo;
 r:=public.confirm_collection_questions(b,u,new_texts,origins);PERFORM pg_temp.check_true('expired lock permits replacement with reading',r->>'ok'='true');
 r:=public.confirm_collection_questions(b,u,texts,origins);PERFORM pg_temp.check_true('later set locked immediately no new window',r->>'reason'='locked');
 r:=public.reserve_collection_suggestion(b,u);PERFORM pg_temp.check_true('later set suggestions locked immediately',r->>'reason'='locked');
 UPDATE public.collection_questions SET locked_until=now()-interval '1 second' WHERE brand_id=b AND ativo;
 UPDATE public.collection_readings SET status='running' WHERE brand_id=b;
 r:=public.confirm_collection_questions(b,u,texts,origins);PERFORM pg_temp.check_true('expired lock retains reading-in-progress confirm',r->>'reason'='reading_in_progress');
 r:=public.reserve_collection_suggestion(b,u);PERFORM pg_temp.check_true('expired lock retains reading-in-progress suggest',r->>'reason'='reading_in_progress');
 DELETE FROM public.collection_readings WHERE brand_id=b;
 UPDATE public.collection_limits SET daily_cost_cap_usd=NULL,monthly_cost_cap_usd=NULL WHERE plano='presenca';
 r:=public.reserve_collection_reading(b,'manual',0);PERFORM pg_temp.check_true('unset caps refuses reading',r->>'reason'='limits_not_set' AND r->>'allowed'='false');
 PERFORM pg_temp.check_true('refused reservation creates no reading',(SELECT count(*)=0 FROM public.collection_readings WHERE brand_id=b));
 FOREACH f IN ARRAY ARRAY['public.reserve_collection_suggestion(uuid,uuid)','public.confirm_collection_questions(uuid,uuid,text[],text[])'] LOOP
  PERFORM pg_temp.check_true(f||' service only',has_function_privilege('service_role',f,'EXECUTE') AND NOT has_function_privilege('anon',f,'EXECUTE') AND NOT has_function_privilege('authenticated',f,'EXECUTE'));
  PERFORM pg_temp.check_true(f||' no public execute',(SELECT NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(proacl,acldefault('f',proowner))) WHERE grantee=0 AND privilege_type='EXECUTE') FROM pg_proc WHERE oid=f::regprocedure));
 END LOOP;
END $$;
SELECT name FROM checks ORDER BY name;
SELECT count(*) AS passed FROM checks;
ROLLBACK;
SELECT (SELECT count(*) FROM public.collection_questions) AS questions,(SELECT count(*) FROM public.collection_readings) AS readings,(SELECT count(*) FROM public.collection_answers) AS answers,(SELECT count(*) FROM public.collection_question_suggestions) AS suggestions;
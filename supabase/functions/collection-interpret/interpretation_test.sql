BEGIN;
SET LOCAL request.jwt.claim.role='service_role';
CREATE TEMP TABLE checks(name text);
GRANT INSERT ON checks TO authenticated,anon;
CREATE FUNCTION pg_temp.check_true(n text,v boolean) RETURNS void LANGUAGE plpgsql AS $$BEGIN IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'failed %',n;END IF;INSERT INTO checks VALUES(n);END$$;
CREATE TEMP TABLE fixture AS SELECT '10000000-0000-4000-8000-000000000001'::uuid b,'20000000-0000-4000-8000-000000000001'::uuid u,'30000000-0000-4000-8000-000000000001'::uuid q,'40000000-0000-4000-8000-000000000001'::uuid r;
INSERT INTO public.brand_settings(id,user_id,brand_name,website) SELECT b,u,'Casa Verde','casaverde.com.br' FROM fixture;
INSERT INTO public.assinaturas(user_id,status,plano) SELECT u,'ativo','presenca' FROM fixture;
INSERT INTO public.collection_questions(id,brand_id,user_id,texto,origem,confirmed_at) SELECT q,b,u,'Como escolher um serviço?','ivero',now() FROM fixture;
INSERT INTO public.collection_readings(id,brand_id,user_id,status,trigger,engines,repetitions,questions_count,estimated_cost_usd) SELECT r,b,u,'completed','manual',ARRAY['chatgpt'],1,1,0 FROM fixture;
INSERT INTO public.collection_answers(reading_id,brand_id,user_id,question_id,engine,repetition,status,resposta_texto) SELECT r,b,u,q,'chatgpt',n,'ok','construa uma casa verde' FROM fixture CROSS JOIN generate_series(1,3) n;
SELECT public.analyze_collection_answers(200);
SELECT pg_temp.check_true('null caps pending false',NOT public.collection_interpretation_work_pending());
SELECT pg_temp.check_true('null caps no claim',public.claim_collection_interpretations(20)->>'reason'='limits_not_set');
UPDATE public.collection_limits SET daily_cost_cap_usd=1,monthly_cost_cap_usd=1 WHERE plano='presenca';
SELECT pg_temp.check_true('pending true',public.collection_interpretation_work_pending());
SELECT pg_temp.check_true('ambiguous missing null pending',(SELECT bool_and(cited IS NULL AND cited_pending) FROM public.collection_answer_results));
CREATE TEMP TABLE claimed AS SELECT public.claim_collection_interpretations(1) c;
SELECT pg_temp.check_true('limit one',(SELECT jsonb_array_length(c->'answers')=1 FROM claimed));
SELECT pg_temp.check_true('reserved budget',(SELECT reserved_cost_usd=.05 AND expires_at>now()+interval '299 seconds' FROM public.collection_interpretation_leases));
SELECT pg_temp.check_true('lease excludes same',(SELECT NOT (public.claim_collection_interpretations(1)->'answers'->0->>'answer_id'=c->'answers'->0->>'answer_id') FROM claimed));
-- Clear the second test lease to isolate the next scenarios.
DELETE FROM public.collection_interpretation_leases WHERE answer_id<>(SELECT (c->'answers'->0->>'answer_id')::uuid FROM claimed);
SELECT public.record_collection_interpretation((c->'answers'->0->>'answer_id')::uuid,1,(c->'answers'->0->>'lease_created_at')::timestamptz,'{"status":"failed","cost_usd":0.01,"brand_reference":"unclear"}') FROM claimed;
SELECT pg_temp.check_true('record releases lease',(SELECT count(*)=0 FROM public.collection_interpretation_leases));
SELECT pg_temp.check_true('failed attempt one',(SELECT attempts=1 AND cost_usd=.01 FROM public.collection_answer_interpretation));
SELECT pg_temp.check_true('failed view pending',(SELECT cited IS NULL AND cited_pending FROM public.collection_answer_results WHERE answer_id=(SELECT (c->'answers'->0->>'answer_id')::uuid FROM claimed)));
CREATE TEMP TABLE again AS SELECT public.claim_collection_interpretations(1) c;
SELECT public.record_collection_interpretation((c->'answers'->0->>'answer_id')::uuid,1,(c->'answers'->0->>'lease_created_at')::timestamptz,'{"status":"ok","cost_usd":0.02,"brand_reference":"yes","companies":[]}') FROM again;
SELECT pg_temp.check_true('failed to ok accumulated',(SELECT attempts=2 AND cost_usd=.03 AND status='ok' AND cited_confirmed FROM public.collection_answer_interpretation));
SELECT pg_temp.check_true('confirmed view',(SELECT cited AND NOT cited_pending FROM public.collection_answer_results WHERE answer_id=(SELECT (c->'answers'->0->>'answer_id')::uuid FROM again)));
SELECT pg_temp.check_true('repeated record stale',(SELECT public.record_collection_interpretation((c->'answers'->0->>'answer_id')::uuid,1,(c->'answers'->0->>'lease_created_at')::timestamptz,'{"status":"failed"}')->>'reason'='stale_lease' FROM again));
SELECT pg_temp.check_true('ok unchanged',(SELECT status='ok' AND attempts=2 FROM public.collection_answer_interpretation));
CREATE TEMP TABLE others AS SELECT public.claim_collection_interpretations(20) c;
SELECT public.record_collection_interpretation((a->>'answer_id')::uuid,1,(a->>'lease_created_at')::timestamptz,'{"status":"failed","cost_usd":0,"brand_reference":"no"}') FROM others,jsonb_array_elements(c->'answers') a;
CREATE TEMP TABLE others2 AS SELECT public.claim_collection_interpretations(20) c;
SELECT public.record_collection_interpretation((a->>'answer_id')::uuid,1,(a->>'lease_created_at')::timestamptz,'{"status":"failed","cost_usd":0,"brand_reference":"unclear"}') FROM others2,jsonb_array_elements(c->'answers') a;
SELECT pg_temp.check_true('poison stopped',(SELECT jsonb_array_length(public.claim_collection_interpretations(20)->'answers')=0));
SELECT pg_temp.check_true('nothing pending after two failures',NOT public.collection_interpretation_work_pending());
-- Vary analysis and status fixtures without modifying production rules.
DELETE FROM public.collection_answer_interpretation;
UPDATE public.collection_answers SET status='erro';
SELECT pg_temp.check_true('error answers skipped',NOT public.collection_interpretation_work_pending());
UPDATE public.collection_answers SET status='ok';UPDATE public.collection_readings SET status='running';
SELECT pg_temp.check_true('running skipped',NOT public.collection_interpretation_work_pending());
UPDATE public.collection_readings SET status='reserved';
SELECT pg_temp.check_true('reserved skipped',NOT public.collection_interpretation_work_pending());
UPDATE public.collection_readings SET status='partial';
SELECT pg_temp.check_true('partial eligible',public.collection_interpretation_work_pending());
UPDATE public.collection_readings SET status='failed';
SELECT pg_temp.check_true('failed reading eligible',public.collection_interpretation_work_pending());
UPDATE public.collection_readings SET status='completed',reserved_at=now()-interval '21 days';
UPDATE public.collection_limits SET daily_cost_cap_usd=.049,monthly_cost_cap_usd=1 WHERE plano='presenca';
SELECT pg_temp.check_true('daily capped',public.claim_collection_interpretations(1)->>'reason'='daily_cap');
SELECT pg_temp.check_true('daily pending consistency',NOT public.collection_interpretation_work_pending());
UPDATE public.collection_limits SET daily_cost_cap_usd=1,monthly_cost_cap_usd=.049 WHERE plano='presenca';
SELECT pg_temp.check_true('monthly capped',public.claim_collection_interpretations(1)->>'reason'='monthly_cap');
SELECT pg_temp.check_true('monthly pending consistency',NOT public.collection_interpretation_work_pending());
UPDATE public.collection_limits SET daily_cost_cap_usd=.05,monthly_cost_cap_usd=1 WHERE plano='presenca';
CREATE TEMP TABLE last_budget AS SELECT public.claim_collection_interpretations(20) c;
SELECT pg_temp.check_true('only one fits',(SELECT jsonb_array_length(c->'answers')=1 FROM last_budget));
SELECT pg_temp.check_true('lease blocks reading daily',(SELECT public.reserve_collection_reading(b,'manual',.01)->>'reason'='daily_cap' FROM fixture));
SELECT pg_temp.check_true('lease blocks further claim',public.claim_collection_interpretations(1)->>'reason'='daily_cap');
SELECT pg_temp.check_true('last budget pending false',NOT public.collection_interpretation_work_pending());
UPDATE public.collection_interpretation_leases SET expires_at=now()-interval '1 second';
SELECT pg_temp.check_true('expired not counted',public.collection_interpretation_work_pending());
CREATE TEMP TABLE taken_over AS SELECT public.claim_collection_interpretations(1) c;
SELECT pg_temp.check_true('expired takeover',(SELECT jsonb_array_length(c->'answers')=1 FROM taken_over));
SELECT pg_temp.check_true('old lease cannot record',(SELECT public.record_collection_interpretation((c->'answers'->0->>'answer_id')::uuid,1,(c->'answers'->0->>'lease_created_at')::timestamptz,'{"status":"ok"}')->>'reason'='stale_lease' FROM last_budget));
SELECT public.record_collection_interpretation((c->'answers'->0->>'answer_id')::uuid,1,(c->'answers'->0->>'lease_created_at')::timestamptz,'{"status":"ok","cost_usd":0.02,"brand_reference":"no"}') FROM taken_over;
SELECT pg_temp.check_true('no becomes false',(SELECT NOT cited_confirmed FROM public.collection_answer_interpretation));
SELECT pg_temp.check_true('no view false',(SELECT NOT cited AND NOT cited_pending FROM public.collection_answer_results WHERE answer_id=(SELECT (c->'answers'->0->>'answer_id')::uuid FROM taken_over)));
SELECT pg_temp.check_true('cost once',(SELECT sum(cost_usd)=.02 FROM public.collection_answer_interpretation));
SELECT pg_temp.check_true('lease gone',(SELECT count(*)=0 FROM public.collection_interpretation_leases));
SELECT pg_temp.check_true('reading still sees cost',(SELECT public.reserve_collection_reading(b,'manual',.031)->>'reason'='daily_cap' FROM fixture));
UPDATE public.collection_answer_analysis SET domain_in_text=true;
SELECT pg_temp.check_true('non ambiguous unchanged',(SELECT bool_and(cited=cited_in_text AND NOT cited_pending) FROM public.collection_answer_results));
SELECT pg_temp.check_true('RLS enabled',(SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.collection_answer_interpretation'::regclass,'public.collection_interpretation_leases'::regclass)));
SELECT pg_temp.check_true('leases no policies',(SELECT count(*)=0 FROM pg_policies WHERE tablename='collection_interpretation_leases'));
SELECT pg_temp.check_true('view security invoker',(SELECT 'security_invoker=true'=ANY(reloptions) FROM pg_class WHERE oid='public.collection_answer_results'::regclass));
SELECT pg_temp.check_true('client cannot write',(SELECT bool_and(NOT has_table_privilege('authenticated',t,'INSERT,UPDATE,DELETE') AND NOT has_table_privilege('anon',t,'SELECT,INSERT,UPDATE,DELETE')) FROM unnest(ARRAY['public.collection_answer_interpretation','public.collection_interpretation_leases']) t));
SELECT pg_temp.check_true('service functions',(SELECT bool_and(has_function_privilege('service_role',oid,'EXECUTE') AND NOT has_function_privilege('authenticated',oid,'EXECUTE') AND NOT has_function_privilege('anon',oid,'EXECUTE')) FROM pg_proc WHERE proname IN ('claim_collection_interpretations','record_collection_interpretation','collection_interpretation_work_pending','collection_interpretation_version')));
SELECT pg_temp.check_true('analysis command guard',(SELECT command LIKE 'select public.analyze_collection_answers(200);%' AND command LIKE '%WHERE public.collection_interpretation_work_pending()%' AND command NOT LIKE '%Authorization%' AND command NOT LIKE '%apikey%' FROM cron.job WHERE jobname='collection-analysis-every-5-minutes'));
GRANT SELECT ON fixture TO authenticated;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='20000000-0000-4000-8000-000000000001';
SELECT pg_temp.check_true('owner mirrored',(SELECT count(*) FROM public.collection_answer_interpretation)=(SELECT count(*) FROM public.collection_answer_analysis WHERE answer_id IN(SELECT answer_id FROM public.collection_answer_interpretation)));
SELECT pg_temp.check_true('owner view sees three',(SELECT count(*)=3 FROM public.collection_answer_results));
SET LOCAL request.jwt.claim.sub='20000000-0000-4000-8000-000000000099';
SELECT pg_temp.check_true('stranger mirrored',(SELECT count(*) FROM public.collection_answer_interpretation)=0 AND (SELECT count(*) FROM public.collection_answer_analysis)=0 AND (SELECT count(*) FROM public.collection_answer_results)=0);
RESET ROLE;
-- P191-g brand_position storage and compatibility checks.
CREATE TEMP TABLE position_fixture AS SELECT '60000000-0000-4000-8000-000000000001'::uuid b,'60000000-0000-4000-8000-000000000002'::uuid u,'60000000-0000-4000-8000-000000000003'::uuid q,'60000000-0000-4000-8000-000000000004'::uuid r;
INSERT INTO public.brand_settings(id,user_id,brand_name,website) SELECT b,u,'Petlove','petlove.com.br' FROM position_fixture;
INSERT INTO public.assinaturas(user_id,status,plano) SELECT u,'ativo','presenca' FROM position_fixture;
INSERT INTO public.collection_questions(id,brand_id,user_id,texto,origem,confirmed_at) SELECT q,b,u,'Como escolher um serviço?','ivero',now() FROM position_fixture;
INSERT INTO public.collection_readings(id,brand_id,user_id,status,trigger,engines,repetitions,questions_count,estimated_cost_usd) SELECT r,b,u,'completed','manual',ARRAY['chatgpt'],1,1,0 FROM position_fixture;
INSERT INTO public.collection_answers(id,reading_id,brand_id,user_id,question_id,engine,repetition,status,resposta_texto)
SELECT ('50000000-0000-4000-8000-'||lpad((100+n)::text,12,'0'))::uuid,r,b,u,q,'chatgpt',n,'ok','Petlove recomenda. Petz vende.' FROM position_fixture CROSS JOIN generate_series(1,10) n;
INSERT INTO public.collection_answer_analysis(answer_id,reading_id,brand_id,user_id,analysis_version,brand_in_text,domain_in_text,domain_in_sources,cited_in_text,used_as_source,matched_terms)
SELECT id,r,b,u,public.collection_analysis_version(),true,true,false,true,false,'{}'::jsonb FROM public.collection_answers a CROSS JOIN position_fixture f WHERE a.reading_id=f.r;
UPDATE public.collection_answer_analysis SET brand_in_text=false,domain_in_text=false,cited_in_text=false WHERE answer_id='50000000-0000-4000-8000-000000000102';
SELECT pg_temp.check_true('brand_position column integer nullable',EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='collection_answer_interpretation' AND column_name='brand_position' AND data_type='integer' AND is_nullable='YES'));
DO $$
DECLARE rejected boolean;
BEGIN
 rejected:=false;
 BEGIN
  INSERT INTO public.collection_answer_interpretation(answer_id,reading_id,brand_id,user_id,interpretation_version,status,brand_position)
  SELECT id,reading_id,brand_id,user_id,900,'ok',0 FROM public.collection_answers WHERE id='50000000-0000-4000-8000-000000000101';
 EXCEPTION WHEN check_violation THEN rejected:=true;
 END;
 PERFORM pg_temp.check_true('brand_position rejects zero',rejected);
 rejected:=false;
 BEGIN
  INSERT INTO public.collection_answer_interpretation(answer_id,reading_id,brand_id,user_id,interpretation_version,status,brand_position)
  SELECT id,reading_id,brand_id,user_id,901,'ok',-1 FROM public.collection_answers WHERE id='50000000-0000-4000-8000-000000000101';
 EXCEPTION WHEN check_violation THEN rejected:=true;
 END;
 PERFORM pg_temp.check_true('brand_position rejects negative',rejected);
END $$;
CREATE TEMP TABLE position_cases(name text,answer_id uuid,result jsonb,expected integer);
INSERT INTO position_cases VALUES
 ('confirmed','50000000-0000-4000-8000-000000000101','{"status":"ok","brand_position":3}',3),
 ('not confirmed','50000000-0000-4000-8000-000000000102','{"status":"ok","brand_position":3}',NULL),
 ('missing key','50000000-0000-4000-8000-000000000103','{"status":"ok"}',NULL),
 ('JSON null','50000000-0000-4000-8000-000000000104','{"status":"ok","brand_position":null}',NULL),
 ('string','50000000-0000-4000-8000-000000000105','{"status":"ok","brand_position":"2"}',NULL),
 ('decimal','50000000-0000-4000-8000-000000000106','{"status":"ok","brand_position":1.5}',NULL),
 ('zero','50000000-0000-4000-8000-000000000107','{"status":"ok","brand_position":0}',NULL),
 ('negative','50000000-0000-4000-8000-000000000108','{"status":"ok","brand_position":-1}',NULL),
 ('too large','50000000-0000-4000-8000-000000000109','{"status":"ok","brand_position":99999}',NULL);
DO $$
DECLARE c record; lease_at timestamptz; saved jsonb;
BEGIN
 FOR c IN SELECT * FROM position_cases LOOP
  INSERT INTO public.collection_interpretation_leases(answer_id,user_id,reserved_cost_usd,expires_at,created_at)
  SELECT c.answer_id,u,.05,now()+interval '5 minutes',clock_timestamp() FROM position_fixture RETURNING created_at INTO lease_at;
  SELECT public.record_collection_interpretation(c.answer_id,1,lease_at,c.result) INTO saved;
  IF saved->>'recorded' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'position case not recorded %',c.name; END IF;
 END LOOP;
END $$;
DO $$
DECLARE c record; actual integer;
BEGIN
 FOR c IN SELECT * FROM position_cases LOOP
  SELECT i.brand_position INTO actual FROM public.collection_answer_interpretation i WHERE i.answer_id=c.answer_id;
  PERFORM pg_temp.check_true('brand_position '||c.name,actual IS NOT DISTINCT FROM c.expected);
 END LOOP;
END $$;
DO $$
DECLARE lease_at timestamptz; saved jsonb;
BEGIN
 INSERT INTO public.collection_interpretation_leases(answer_id,user_id,reserved_cost_usd,expires_at,created_at)
 SELECT '50000000-0000-4000-8000-000000000110',u,.05,now()+interval '5 minutes',clock_timestamp() FROM position_fixture RETURNING created_at INTO lease_at;
 SELECT public.record_collection_interpretation('50000000-0000-4000-8000-000000000110',1,lease_at,'{"status":"failed"}') INTO saved;
 INSERT INTO public.collection_interpretation_leases(answer_id,user_id,reserved_cost_usd,expires_at,created_at)
 SELECT '50000000-0000-4000-8000-000000000110',u,.05,now()+interval '5 minutes',clock_timestamp() FROM position_fixture RETURNING created_at INTO lease_at;
 SELECT public.record_collection_interpretation('50000000-0000-4000-8000-000000000110',1,lease_at,'{"status":"ok","brand_position":4}') INTO saved;
 PERFORM pg_temp.check_true('failed retry takes new brand_position',(SELECT brand_position=4 AND attempts=2 AND status='ok' FROM public.collection_answer_interpretation WHERE answer_id='50000000-0000-4000-8000-000000000110'));
END $$;
SELECT pg_temp.check_true('view brand_position is last',(SELECT column_name='brand_position' AND ordinal_position=(SELECT max(ordinal_position) FROM information_schema.columns WHERE table_schema='public' AND table_name='collection_answer_results') FROM information_schema.columns WHERE table_schema='public' AND table_name='collection_answer_results' AND column_name='brand_position'));
SELECT pg_temp.check_true('view earlier columns unchanged',(SELECT string_agg(column_name,',' ORDER BY ordinal_position)='answer_id,reading_id,brand_id,question_id,engine,repetition,brand_in_text,domain_in_text,domain_in_sources,used_as_source,cited_in_text,cited,cited_pending,companies,tone,interpretation_status' FROM information_schema.columns WHERE table_schema='public' AND table_name='collection_answer_results' AND column_name<>'brand_position'));
SELECT pg_temp.check_true('view security invoker preserved',(SELECT 'security_invoker=true'=ANY(reloptions) FROM pg_class WHERE oid='public.collection_answer_results'::regclass));
SELECT pg_temp.check_true('view grants preserved',has_table_privilege('authenticated','public.collection_answer_results','SELECT') AND NOT has_table_privilege('anon','public.collection_answer_results','SELECT') AND has_table_privilege('service_role','public.collection_answer_results','SELECT'));
SELECT pg_temp.check_true('record grants preserved',has_function_privilege('service_role','public.record_collection_interpretation(uuid,integer,timestamptz,jsonb)','EXECUTE') AND NOT has_function_privilege('anon','public.record_collection_interpretation(uuid,integer,timestamptz,jsonb)','EXECUTE') AND NOT has_function_privilege('authenticated','public.record_collection_interpretation(uuid,integer,timestamptz,jsonb)','EXECUTE'));
SELECT count(*) AS passed FROM checks;
ROLLBACK;

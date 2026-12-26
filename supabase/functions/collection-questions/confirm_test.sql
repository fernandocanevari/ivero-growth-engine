-- Isolated disposable PostgreSQL only; every fixture is rolled back.
BEGIN;
CREATE TEMP TABLE checks(name text PRIMARY KEY);
CREATE FUNCTION pg_temp.check_true(p_name text,p_value boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF p_value IS DISTINCT FROM true THEN RAISE EXCEPTION 'failed: %',p_name; END IF;INSERT INTO checks VALUES(p_name);END $$;
INSERT INTO public.brand_settings(id,user_id) VALUES('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002');
INSERT INTO public.assinaturas(user_id,status,plano,trial_ends_at) VALUES('20000000-0000-4000-8000-000000000001','ativo','presenca',NULL),('20000000-0000-4000-8000-000000000002','trial','presenca',now()+interval '7 days');
SELECT set_config('request.jwt.claim.role','service_role',true);
DO $$
DECLARE b uuid:='10000000-0000-4000-8000-000000000001';u uuid:='20000000-0000-4000-8000-000000000001';texts text[]:=ARRAY['Como escolher um dentista?','Qual tratamento é mais acessível?','Como avaliar a qualidade?','Qual opção atende crianças?','Como tratar dentes sensíveis?'];origins text[]:=ARRAY['ivero','cliente','ivero','cliente','ivero'];r jsonb; sid uuid; locked timestamptz; originals uuid[];
BEGIN
 r:=public.confirm_collection_questions(b,u,texts[1:4],origins[1:4]);PERFORM pg_temp.check_true('exactly five',r->>'reason'='invalid_questions');
 r:=public.confirm_collection_questions(b,u,ARRAY[texts[1],upper(texts[1]),texts[3],texts[4],texts[5]],origins);PERFORM pg_temp.check_true('duplicates lower trim',r->>'reason'='invalid_questions');
 r:=public.confirm_collection_questions(b,u,ARRAY['short',texts[2],texts[3],texts[4],texts[5]],origins);PERFORM pg_temp.check_true('short text refused',r->>'reason'='invalid_questions');
 r:=public.confirm_collection_questions(b,u,ARRAY[repeat('a',301),texts[2],texts[3],texts[4],texts[5]],origins);PERFORM pg_temp.check_true('long text refused',r->>'reason'='invalid_questions');
 r:=public.confirm_collection_questions(b,u,texts,ARRAY['bad','cliente','ivero','cliente','ivero']);PERFORM pg_temp.check_true('invalid origin refused',r->>'reason'='invalid_questions');
 r:=public.confirm_collection_questions(b,u,texts,origins[1:4]);PERFORM pg_temp.check_true('origin count refused',r->>'reason'='invalid_questions');
 r:=public.confirm_collection_questions('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002',texts,origins);PERFORM pg_temp.check_true('trial refused',r->>'reason'='plan_not_allowed');
 r:=public.confirm_collection_questions('10000000-0000-4000-8000-000000000099',u,texts,origins);PERFORM pg_temp.check_true('unresolved owner refused',r->>'reason'='plan_not_allowed');
 -- Existing trigger is an invoker and sees a non-service JWT; definer replacement does not bypass it.
 PERFORM set_config('request.jwt.claim.role','authenticated',true);PERFORM set_config('request.jwt.claim.sub',u::text,true);
 r:=public.confirm_collection_questions(b,u,texts,origins);PERFORM pg_temp.check_true('initial confirm succeeds non-service JWT',r->>'ok'='true' AND (r->>'replaced')::int=0);
 PERFORM pg_temp.check_true('five active confirmed', (SELECT count(*)=5 FROM public.collection_questions WHERE brand_id=b AND ativo AND confirmed_at IS NOT NULL));
 PERFORM pg_temp.check_true('100 days server lock',(SELECT bool_and(locked_until=confirmed_at+interval '100 days') FROM public.collection_questions WHERE brand_id=b AND ativo));
 PERFORM pg_temp.check_true('origins persisted',(SELECT count(*)=2 FROM public.collection_questions WHERE brand_id=b AND origem='cliente'));
 -- A reading closes the first-set window; the existing locked checks below still apply.
 INSERT INTO public.collection_readings(brand_id,user_id,status,"trigger",engines,repetitions,questions_count,estimated_cost_usd) VALUES(b,u,'completed','manual',ARRAY['chatgpt'],1,5,0);
 r:=public.confirm_collection_questions(b,u,texts,origins);PERFORM pg_temp.check_true('second confirmation locked',r->>'reason'='locked');
 r:=public.reserve_collection_suggestion(b,u);PERFORM pg_temp.check_true('suggest blocked by lock',r->>'reason'='locked');
 UPDATE public.collection_questions SET locked_until=now()-interval '1 second' WHERE brand_id=b;
 SELECT array_agg(id) INTO originals FROM public.collection_questions WHERE brand_id=b AND ativo;
 r:=public.confirm_collection_questions(b,u,texts,origins);PERFORM pg_temp.check_true('replace after deadline',r->>'ok'='true' AND (r->>'replaced')::int=5);
 PERFORM pg_temp.check_true('five previous inactive never deleted',(SELECT count(*)=5 FROM public.collection_questions WHERE id=ANY(originals) AND NOT ativo));
 PERFORM pg_temp.check_true('five new active and new lock',(SELECT count(*)=5 AND bool_and(locked_until=confirmed_at+interval '100 days') FROM public.collection_questions WHERE brand_id=b AND ativo));
 PERFORM pg_temp.check_true('scheduler candidate exact five',(SELECT count(*)=5 FROM public.collection_questions WHERE brand_id=b AND ativo AND confirmed_at IS NOT NULL));
 UPDATE public.collection_questions SET locked_until=now()-interval '1 second' WHERE brand_id=b AND ativo;
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 INSERT INTO public.collection_readings(brand_id,user_id,status,"trigger",engines,repetitions,questions_count,estimated_cost_usd) VALUES(b,u,'running','manual',ARRAY['chatgpt'],1,5,0);
 r:=public.confirm_collection_questions(b,u,texts,origins);PERFORM pg_temp.check_true('running blocks confirm',r->>'reason'='reading_in_progress');
 r:=public.reserve_collection_suggestion(b,u);PERFORM pg_temp.check_true('running blocks suggest',r->>'reason'='reading_in_progress');
 UPDATE public.collection_readings SET status='completed' WHERE brand_id=b;
 r:=public.reserve_collection_suggestion(b,u);sid:=(r->>'id')::uuid;PERFORM pg_temp.check_true('first reservation',r->>'ok'='true');
 r:=public.reserve_collection_suggestion(b,u);PERFORM pg_temp.check_true('parallel live reserve refused',r->>'reason'='suggestion_in_progress');
 PERFORM public.finish_collection_suggestion(sid,'released',NULL,NULL,NULL,NULL,NULL,0);
 PERFORM pg_temp.check_true('released finalized',(SELECT status='released' AND finished_at IS NOT NULL FROM public.collection_question_suggestions WHERE id=sid));
 r:=public.reserve_collection_suggestion(b,u);sid:=(r->>'id')::uuid;PERFORM pg_temp.check_true('released does not consume allowance',r->>'ok'='true');
 BEGIN PERFORM public.finish_collection_suggestion(sid,'ready',texts[1:4],'site',NULL,NULL,'claude-sonnet-4-6',0);RAISE EXCEPTION 'missing failure';EXCEPTION WHEN OTHERS THEN IF SQLERRM='missing failure' THEN RAISE; END IF;PERFORM pg_temp.check_true('ready requires five',SQLERRM='invalid_ready_suggestion');END;
 PERFORM public.finish_collection_suggestion(sid,'ready',texts,'site','https://example.com',now(),'claude-sonnet-4-6',0.006);
 PERFORM pg_temp.check_true('ready cost and questions saved',(SELECT status='ready' AND questions=texts AND cost_usd=0.006 AND finished_at IS NOT NULL FROM public.collection_question_suggestions WHERE id=sid));
 BEGIN PERFORM public.finish_collection_suggestion(sid,'failed',NULL,NULL,NULL,NULL,NULL,0);RAISE EXCEPTION 'missing failure';EXCEPTION WHEN OTHERS THEN IF SQLERRM='missing failure' THEN RAISE; END IF;PERFORM pg_temp.check_true('ready cannot be finished again',SQLERRM='invalid_suggestion_transition');END;
 r:=public.reserve_collection_suggestion(b,u);sid:=(r->>'id')::uuid;UPDATE public.collection_question_suggestions SET created_at=now()-interval '11 minutes' WHERE id=sid;
 r:=public.reserve_collection_suggestion(b,u);PERFORM pg_temp.check_true('expired reserve permits next',r->>'ok'='true');
 PERFORM pg_temp.check_true('expired reserve becomes failed',(SELECT status='failed' AND finished_at IS NOT NULL FROM public.collection_question_suggestions WHERE id=sid));
 sid:=(r->>'id')::uuid;PERFORM public.finish_collection_suggestion(sid,'failed',NULL,'cadastro',NULL,NULL,'claude-sonnet-4-6',0.01);
 r:=public.reserve_collection_suggestion(b,u);PERFORM pg_temp.check_true('fourth refused and failed counts',r->>'reason'='rate_limited');
 PERFORM pg_temp.check_true('retry_after oldest counted plus 24h',(r->>'retry_after')::timestamptz=(SELECT min(created_at)+interval '24 hours' FROM public.collection_question_suggestions WHERE brand_id=b AND status IN ('reserved','ready','failed')));
 PERFORM pg_temp.check_true('three counted max',(SELECT count(*)=3 FROM public.collection_question_suggestions WHERE brand_id=b AND status IN ('reserved','ready','failed')));
END $$;
CREATE FUNCTION pg_temp.fail_mid_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.texto='Falha durante a confirmação?' THEN RAISE EXCEPTION 'test_mid_failure';END IF;RETURN NEW;END $$;
CREATE TRIGGER test_mid_failure BEFORE INSERT ON public.collection_questions FOR EACH ROW EXECUTE FUNCTION pg_temp.fail_mid_insert();
DO $$
DECLARE ids uuid[];b uuid:='10000000-0000-4000-8000-000000000001';
BEGIN
 SELECT array_agg(id ORDER BY id) INTO ids FROM public.collection_questions WHERE brand_id=b AND ativo;
 BEGIN PERFORM public.confirm_collection_questions(b,'20000000-0000-4000-8000-000000000001',ARRAY['Como escolher um dentista?','Falha durante a confirmação?','Como avaliar a qualidade?','Qual opção atende crianças?','Como tratar dentes sensíveis?'],ARRAY['ivero','ivero','ivero','ivero','ivero']);RAISE EXCEPTION 'missing failure';EXCEPTION WHEN OTHERS THEN IF SQLERRM='missing failure' THEN RAISE;END IF;PERFORM pg_temp.check_true('mid insertion failure raised',SQLERRM='test_mid_failure');END;
 PERFORM pg_temp.check_true('mid failure restores exact prior five',(SELECT array_agg(id ORDER BY id)=ids FROM public.collection_questions WHERE brand_id=b AND ativo));
 PERFORM pg_temp.check_true('mid failure inserts nothing',(SELECT count(*)=10 FROM public.collection_questions WHERE brand_id=b));
END $$;
DROP TRIGGER test_mid_failure ON public.collection_questions;
GRANT INSERT ON checks TO anon,authenticated;
SET LOCAL ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM public.confirm_collection_questions(NULL,NULL,NULL,NULL);RAISE EXCEPTION 'missing failure';EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.check_true('anon cannot confirm',true);END;
 BEGIN PERFORM public.reserve_collection_suggestion(NULL,NULL);RAISE EXCEPTION 'missing failure';EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.check_true('anon cannot reserve',true);END;
 BEGIN PERFORM public.finish_collection_suggestion(NULL,'failed',NULL,NULL,NULL,NULL,NULL,0);RAISE EXCEPTION 'missing failure';EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.check_true('anon cannot finish',true);END;
 BEGIN INSERT INTO public.collection_question_suggestions(brand_id,user_id) VALUES('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001');RAISE EXCEPTION 'missing failure';EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.check_true('anon cannot insert',true);END;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM public.confirm_collection_questions(NULL,NULL,NULL,NULL);RAISE EXCEPTION 'missing failure';EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.check_true('authenticated cannot confirm',true);END;
 BEGIN PERFORM public.reserve_collection_suggestion(NULL,NULL);RAISE EXCEPTION 'missing failure';EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.check_true('authenticated cannot reserve',true);END;
 BEGIN PERFORM public.finish_collection_suggestion(NULL,'failed',NULL,NULL,NULL,NULL,NULL,0);RAISE EXCEPTION 'missing failure';EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.check_true('authenticated cannot finish',true);END;
 BEGIN INSERT INTO public.collection_question_suggestions(brand_id,user_id) VALUES('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001');RAISE EXCEPTION 'missing failure';EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.check_true('authenticated cannot insert',true);END;
END $$;
RESET ROLE;
SELECT name FROM checks ORDER BY name;
SELECT count(*) AS passed FROM checks;
ROLLBACK;
SELECT (SELECT count(*) FROM public.collection_questions) AS questions,(SELECT count(*) FROM public.collection_readings) AS readings,(SELECT count(*) FROM public.collection_answers) AS answers,(SELECT count(*) FROM public.collection_question_suggestions) AS suggestions;

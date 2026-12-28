-- P191-c: disposable PostgreSQL only. Every case is rolled back; no provider calls.
CREATE FUNCTION pg_temp.check_true(p_name text,p_value boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 IF p_value IS DISTINCT FROM true THEN RAISE EXCEPTION 'failed: %',p_name; END IF;
 RAISE NOTICE 'PASS %',p_name;
END;
$$;

CREATE FUNCTION pg_temp.no_claims() RETURNS void LANGUAGE sql AS $$
 SELECT set_config('request.jwt.claim.role','',true),set_config('request.jwt.claim.sub','',true);
$$;

CREATE FUNCTION pg_temp.seed_fixture() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO public.brand_settings(id,user_id,brand_name,website)
 VALUES('10000000-0000-4000-8000-00000000c001','20000000-0000-4000-8000-00000000c001','Marca Teste','marca.example.com');
 INSERT INTO public.assinaturas(user_id,status,plano)
 VALUES('20000000-0000-4000-8000-00000000c001','ativo','presenca');
 INSERT INTO public.collection_questions(id,brand_id,user_id,texto,origem,confirmed_at)
 VALUES('30000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001','20000000-0000-4000-8000-00000000c001','Como escolher um serviço?','ivero',now());
 INSERT INTO public.collection_readings(id,brand_id,user_id,status,"trigger",engines,repetitions,questions_count,estimated_cost_usd,reserved_at)
 VALUES('40000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001','20000000-0000-4000-8000-00000000c001','completed','manual',ARRAY['chatgpt'],1,1,0,now()-interval '21 days');
 INSERT INTO public.collection_answers(id,reading_id,brand_id,user_id,question_id,engine,repetition,status,resposta_texto)
 VALUES('50000000-0000-4000-8000-00000000c001','40000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001','20000000-0000-4000-8000-00000000c001','30000000-0000-4000-8000-00000000c001','chatgpt',1,'ok','resposta');
 INSERT INTO public.collection_answer_analysis(answer_id,reading_id,brand_id,user_id,analysis_version,brand_in_text,domain_in_text,domain_in_sources,cited_in_text,used_as_source,matched_terms)
 VALUES('50000000-0000-4000-8000-00000000c001','40000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001','20000000-0000-4000-8000-00000000c001',1,false,false,false,false,false,'{}'::jsonb);
END;
$$;

-- 1. The cron identity (postgres, no JWT claims) sees eligible work.
BEGIN;
SET LOCAL ROLE postgres;
SELECT set_config('request.jwt.claim.role','service_role',true);
SELECT pg_temp.seed_fixture();
UPDATE public.collection_limits SET daily_cost_cap_usd=3,monthly_cost_cap_usd=5 WHERE plano='presenca';
SELECT pg_temp.no_claims();
SELECT pg_temp.check_true('1 active Presenca is pending without claims',public.collection_interpretation_work_pending());
ROLLBACK;
SELECT 'case 1 passed' AS result;

-- 2. Unset caps keep the gate closed.
BEGIN;
SET LOCAL ROLE postgres;
SELECT set_config('request.jwt.claim.role','service_role',true);
SELECT pg_temp.seed_fixture();
UPDATE public.collection_limits SET daily_cost_cap_usd=NULL,monthly_cost_cap_usd=NULL WHERE plano='presenca';
SELECT pg_temp.no_claims();
SELECT pg_temp.check_true('2 null caps are not pending',NOT public.collection_interpretation_work_pending());
ROLLBACK;
SELECT 'case 2 passed' AS result;

-- 3. Daily and monthly spend, including the interpretation reserve, close the gate.
BEGIN;
SET LOCAL ROLE postgres;
SELECT set_config('request.jwt.claim.role','service_role',true);
SELECT pg_temp.seed_fixture();
UPDATE public.collection_limits SET daily_cost_cap_usd=3,monthly_cost_cap_usd=100 WHERE plano='presenca';
UPDATE public.collection_readings SET reserved_at=now(),cost_usd=2.96 WHERE id='40000000-0000-4000-8000-00000000c001';
SELECT pg_temp.no_claims();
SELECT pg_temp.check_true('3 daily spend plus reserve is not pending',NOT public.collection_interpretation_work_pending());
SELECT set_config('request.jwt.claim.role','service_role',true);
UPDATE public.collection_limits SET daily_cost_cap_usd=100,monthly_cost_cap_usd=5 WHERE plano='presenca';
UPDATE public.collection_readings SET reserved_at=now()-interval '1 day',cost_usd=4.96 WHERE id='40000000-0000-4000-8000-00000000c001';
SELECT pg_temp.no_claims();
SELECT pg_temp.check_true('3 monthly spend plus reserve is not pending',NOT public.collection_interpretation_work_pending());
ROLLBACK;
SELECT 'case 3 passed' AS result;

-- 4. Trial, expired cancellation, and missing subscription are not paid plans.
BEGIN;
SET LOCAL ROLE postgres;
SELECT set_config('request.jwt.claim.role','service_role',true);
SELECT pg_temp.seed_fixture();
UPDATE public.collection_limits SET daily_cost_cap_usd=3,monthly_cost_cap_usd=5 WHERE plano='presenca';
UPDATE public.assinaturas SET status='trial',trial_ends_at=now()+interval '7 days' WHERE user_id='20000000-0000-4000-8000-00000000c001';
SELECT pg_temp.no_claims();
SELECT pg_temp.check_true('4 trial is not pending',NOT public.collection_interpretation_work_pending());
SELECT set_config('request.jwt.claim.role','service_role',true);
UPDATE public.assinaturas SET status='cancelado',trial_ends_at=NULL,data_vencimento=now()-interval '1 day' WHERE user_id='20000000-0000-4000-8000-00000000c001';
SELECT pg_temp.no_claims();
SELECT pg_temp.check_true('4 expired cancellation is not pending',NOT public.collection_interpretation_work_pending());
SELECT set_config('request.jwt.claim.role','service_role',true);
DELETE FROM public.assinaturas WHERE user_id='20000000-0000-4000-8000-00000000c001';
SELECT pg_temp.no_claims();
SELECT pg_temp.check_true('4 missing subscription is not pending',NOT public.collection_interpretation_work_pending());
ROLLBACK;
SELECT 'case 4 passed' AS result;

-- 5. A successful interpretation or two failed attempts is final for this version.
BEGIN;
SET LOCAL ROLE postgres;
SELECT set_config('request.jwt.claim.role','service_role',true);
SELECT pg_temp.seed_fixture();
UPDATE public.collection_limits SET daily_cost_cap_usd=3,monthly_cost_cap_usd=5 WHERE plano='presenca';
INSERT INTO public.collection_answer_interpretation(answer_id,reading_id,brand_id,user_id,interpretation_version,status,attempts)
 VALUES('50000000-0000-4000-8000-00000000c001','40000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001','20000000-0000-4000-8000-00000000c001',1,'ok',1);
SELECT pg_temp.no_claims();
SELECT pg_temp.check_true('5 successful interpretation is not pending',NOT public.collection_interpretation_work_pending());
SELECT set_config('request.jwt.claim.role','service_role',true);
DELETE FROM public.collection_answer_interpretation WHERE answer_id='50000000-0000-4000-8000-00000000c001';
INSERT INTO public.collection_answer_interpretation(answer_id,reading_id,brand_id,user_id,interpretation_version,status,attempts)
 VALUES('50000000-0000-4000-8000-00000000c001','40000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001','20000000-0000-4000-8000-00000000c001',1,'failed',2);
SELECT pg_temp.no_claims();
SELECT pg_temp.check_true('5 two failed attempts are not pending',NOT public.collection_interpretation_work_pending());
ROLLBACK;
SELECT 'case 5 passed' AS result;

-- 6. An unexpired lease reserves the answer and its budget.
BEGIN;
SET LOCAL ROLE postgres;
SELECT set_config('request.jwt.claim.role','service_role',true);
SELECT pg_temp.seed_fixture();
UPDATE public.collection_limits SET daily_cost_cap_usd=3,monthly_cost_cap_usd=5 WHERE plano='presenca';
INSERT INTO public.collection_interpretation_leases(answer_id,user_id,reserved_cost_usd,expires_at)
 VALUES('50000000-0000-4000-8000-00000000c001','20000000-0000-4000-8000-00000000c001',0.05,now()+interval '5 minutes');
SELECT pg_temp.no_claims();
SELECT pg_temp.check_true('6 unexpired lease is not pending',NOT public.collection_interpretation_work_pending());
ROLLBACK;
SELECT 'case 6 passed' AS result;

-- 7. Only finished readings are eligible.
BEGIN;
SET LOCAL ROLE postgres;
SELECT set_config('request.jwt.claim.role','service_role',true);
SELECT pg_temp.seed_fixture();
UPDATE public.collection_limits SET daily_cost_cap_usd=3,monthly_cost_cap_usd=5 WHERE plano='presenca';
UPDATE public.collection_readings SET status='running' WHERE id='40000000-0000-4000-8000-00000000c001';
SELECT pg_temp.no_claims();
SELECT pg_temp.check_true('7 running reading is not pending',NOT public.collection_interpretation_work_pending());
SELECT set_config('request.jwt.claim.role','service_role',true);
UPDATE public.collection_readings SET status='reserved' WHERE id='40000000-0000-4000-8000-00000000c001';
SELECT pg_temp.no_claims();
SELECT pg_temp.check_true('7 reserved reading is not pending',NOT public.collection_interpretation_work_pending());
ROLLBACK;
SELECT 'case 7 passed' AS result;

-- 8. Agency work uses the active brand plan, not the agency mother plan.
BEGIN;
SET LOCAL ROLE postgres;
SELECT set_config('request.jwt.claim.role','service_role',true);
SELECT pg_temp.seed_fixture();
UPDATE public.brand_settings SET user_id=NULL WHERE id='10000000-0000-4000-8000-00000000c001';
INSERT INTO public.profiles(user_id,account_type) VALUES('20000000-0000-4000-8000-00000000c001','agency');
INSERT INTO public.agency_brands(agency_user_id,brand_id,status,plano)
 VALUES('20000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001','ativo','influencia');
UPDATE public.collection_limits SET daily_cost_cap_usd=3,monthly_cost_cap_usd=5 WHERE plano='influencia';
SELECT pg_temp.no_claims();
SELECT pg_temp.check_true('8 agency brand plan resolves',public.collection_owner_plan('20000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001')='influencia');
SELECT pg_temp.check_true('8 agency brand is pending',public.collection_interpretation_work_pending());
ROLLBACK;
SELECT 'case 8 passed' AS result;

-- 9. Drift guard: the new definer helper matches the original under service_role.
BEGIN;
SET LOCAL ROLE postgres;
SELECT set_config('request.jwt.claim.role','service_role',true);
SELECT pg_temp.seed_fixture();
DO $$
DECLARE
 v_case text;
 v_owner text;
 v_original text;
 v_plan text;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 -- Admin is resolved before subscription lookup.
 INSERT INTO public.user_roles(user_id,role) VALUES('20000000-0000-4000-8000-00000000c001','admin');
 PERFORM set_config('request.jwt.claim.role','',true);
 v_owner:=public.collection_owner_plan('20000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001');
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 v_original:=public.resolve_simulation_plan('20000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001');
 PERFORM pg_temp.check_true('9 parity admin',v_owner IS NOT DISTINCT FROM v_original);
 DELETE FROM public.user_roles WHERE user_id='20000000-0000-4000-8000-00000000c001';
 FOREACH v_plan IN ARRAY ARRAY['presenca','influencia','autoridade'] LOOP
  UPDATE public.assinaturas SET status='ativo',plano=v_plan,trial_ends_at=NULL,carencia_ate=NULL,data_vencimento=NULL,asaas_checkout_id=NULL,asaas_checkout_created_at=NULL WHERE user_id='20000000-0000-4000-8000-00000000c001';
  PERFORM set_config('request.jwt.claim.role','',true);
  v_owner:=public.collection_owner_plan('20000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001');
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  v_original:=public.resolve_simulation_plan('20000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001');
  PERFORM pg_temp.check_true('9 parity ativo '||v_plan,v_owner IS NOT DISTINCT FROM v_original);
 END LOOP;
 -- Each remaining case uses the same one-row subscription fixture.
 FOREACH v_case IN ARRAY ARRAY['trial_valid','trial_expired','inadimplente_inside','inadimplente_outside','cancelado_before','cancelado_after','pendente_recent','pendente_old'] LOOP
  UPDATE public.assinaturas SET status='ativo',plano='presenca',trial_ends_at=NULL,carencia_ate=NULL,data_vencimento=NULL,asaas_checkout_id=NULL,asaas_checkout_created_at=NULL WHERE user_id='20000000-0000-4000-8000-00000000c001';
  CASE v_case
   WHEN 'trial_valid' THEN UPDATE public.assinaturas SET status='trial',trial_ends_at=now()+interval '1 day' WHERE user_id='20000000-0000-4000-8000-00000000c001';
   WHEN 'trial_expired' THEN UPDATE public.assinaturas SET status='trial',trial_ends_at=now()-interval '1 day' WHERE user_id='20000000-0000-4000-8000-00000000c001';
   WHEN 'inadimplente_inside' THEN UPDATE public.assinaturas SET status='inadimplente',carencia_ate=now()+interval '1 day' WHERE user_id='20000000-0000-4000-8000-00000000c001';
   WHEN 'inadimplente_outside' THEN UPDATE public.assinaturas SET status='inadimplente',carencia_ate=now()-interval '1 day' WHERE user_id='20000000-0000-4000-8000-00000000c001';
   WHEN 'cancelado_before' THEN UPDATE public.assinaturas SET status='cancelado',data_vencimento=now()+interval '1 day' WHERE user_id='20000000-0000-4000-8000-00000000c001';
   WHEN 'cancelado_after' THEN UPDATE public.assinaturas SET status='cancelado',data_vencimento=now()-interval '1 day' WHERE user_id='20000000-0000-4000-8000-00000000c001';
   WHEN 'pendente_recent' THEN UPDATE public.assinaturas SET status='pendente',asaas_checkout_id='checkout',asaas_checkout_created_at=now()-interval '5 minutes' WHERE user_id='20000000-0000-4000-8000-00000000c001';
   WHEN 'pendente_old' THEN UPDATE public.assinaturas SET status='pendente',asaas_checkout_id='checkout',asaas_checkout_created_at=now()-interval '1 hour' WHERE user_id='20000000-0000-4000-8000-00000000c001';
  END CASE;
  PERFORM set_config('request.jwt.claim.role','',true);
  v_owner:=public.collection_owner_plan('20000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001');
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  v_original:=public.resolve_simulation_plan('20000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001');
  PERFORM pg_temp.check_true('9 parity '||v_case,v_owner IS NOT DISTINCT FROM v_original);
 END LOOP;
 -- Agency and no-subscription cases.
 UPDATE public.assinaturas SET status='ativo',plano='presenca',trial_ends_at=NULL,carencia_ate=NULL,data_vencimento=NULL,asaas_checkout_id=NULL,asaas_checkout_created_at=NULL WHERE user_id='20000000-0000-4000-8000-00000000c001';
 UPDATE public.brand_settings SET user_id=NULL WHERE id='10000000-0000-4000-8000-00000000c001';
 INSERT INTO public.profiles(user_id,account_type) VALUES('20000000-0000-4000-8000-00000000c001','agency');
 INSERT INTO public.agency_brands(agency_user_id,brand_id,status,plano) VALUES('20000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001','ativo','influencia');
 PERFORM set_config('request.jwt.claim.role','',true);
 v_owner:=public.collection_owner_plan('20000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001');
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 v_original:=public.resolve_simulation_plan('20000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001');
 PERFORM pg_temp.check_true('9 parity agency',v_owner IS NOT DISTINCT FROM v_original);
 DELETE FROM public.agency_brands WHERE agency_user_id='20000000-0000-4000-8000-00000000c001';
 DELETE FROM public.assinaturas WHERE user_id='20000000-0000-4000-8000-00000000c001';
 PERFORM set_config('request.jwt.claim.role','',true);
 v_owner:=public.collection_owner_plan('20000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001');
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 v_original:=public.resolve_simulation_plan('20000000-0000-4000-8000-00000000c001','10000000-0000-4000-8000-00000000c001');
 PERFORM pg_temp.check_true('9 parity no subscription',v_owner IS NOT DISTINCT FROM v_original);
END;
$$;
ROLLBACK;
SELECT 'case 9 passed' AS result;

-- 10. Browser roles cannot execute the arbitrary-user plan reader.
BEGIN;
SET LOCAL ROLE postgres;
SELECT pg_temp.check_true('10 anon has no execute',NOT has_function_privilege('anon','public.collection_owner_plan(uuid,uuid)','EXECUTE'));
SELECT pg_temp.check_true('10 authenticated has no execute',NOT has_function_privilege('authenticated','public.collection_owner_plan(uuid,uuid)','EXECUTE'));
SELECT pg_temp.check_true('10 service_role has execute',has_function_privilege('service_role','public.collection_owner_plan(uuid,uuid)','EXECUTE'));
SET LOCAL ROLE authenticated;
DO $$
BEGIN
 BEGIN
  PERFORM public.collection_owner_plan(NULL,NULL);
  RAISE EXCEPTION 'authenticated execution unexpectedly succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END;
$$;
RESET ROLE;
ROLLBACK;
SELECT 'case 10 passed' AS result;

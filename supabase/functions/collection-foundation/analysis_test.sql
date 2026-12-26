BEGIN;
CREATE TEMP TABLE checks(name text PRIMARY KEY);
GRANT INSERT ON checks TO anon,authenticated;
CREATE FUNCTION pg_temp.check_true(p_name text,p_value boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_value IS DISTINCT FROM true THEN RAISE EXCEPTION 'failed: %',p_name; END IF;
  INSERT INTO checks VALUES(p_name);
END;
$$;
CREATE TEMP TABLE cases(
  name text PRIMARY KEY,
  answer_id uuid,
  expected_brand boolean,
  expected_domain_text boolean,
  expected_domain_sources boolean
);
CREATE FUNCTION pg_temp.add_case(
  p_name text,p_reading uuid,p_brand uuid,p_question uuid,p_user uuid,p_text text,
  p_expected_brand boolean,p_expected_domain_text boolean,p_expected_domain_sources boolean,
  p_status text DEFAULT 'ok',p_repetition integer DEFAULT 1
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO public.collection_answers(reading_id,brand_id,user_id,question_id,status,resposta_texto,repetition)
  VALUES(p_reading,p_brand,p_user,p_question,p_status,p_text,p_repetition) RETURNING id INTO v_id;
  INSERT INTO cases(name,answer_id,expected_brand,expected_domain_text,expected_domain_sources)
  VALUES(p_name,v_id,p_expected_brand,p_expected_domain_text,p_expected_domain_sources);
END;
$$;
CREATE FUNCTION pg_temp.add_citation(p_case text,p_domain text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.collection_citations(answer_id,reading_id,brand_id,user_id,dominio)
  SELECT a.id,a.reading_id,a.brand_id,a.user_id,p_domain
  FROM cases c JOIN public.collection_answers a ON a.id=c.answer_id
  WHERE c.name=p_case;
END;
$$;
CREATE FUNCTION pg_temp.check_case(p_name text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_ok boolean;
BEGIN
  SELECT a.brand_in_text IS NOT DISTINCT FROM c.expected_brand
    AND a.domain_in_text IS NOT DISTINCT FROM c.expected_domain_text
    AND a.domain_in_sources IS NOT DISTINCT FROM c.expected_domain_sources
    AND a.cited_in_text = (coalesce(c.expected_brand,false) OR coalesce(c.expected_domain_text,false))
    AND a.used_as_source = coalesce(c.expected_domain_sources,false)
  INTO v_ok
  FROM cases c JOIN public.collection_answer_analysis a ON a.answer_id=c.answer_id
  WHERE c.name=p_name;
  PERFORM pg_temp.check_true('case '||p_name,v_ok);
END;
$$;

DO $$
DECLARE
  b1 uuid:='10000000-0000-4000-8000-000000000001'; b2 uuid:='10000000-0000-4000-8000-000000000002';
  b3 uuid:='10000000-0000-4000-8000-000000000003'; b4 uuid:='10000000-0000-4000-8000-000000000004';
  b5 uuid:='10000000-0000-4000-8000-000000000005'; b6 uuid:='10000000-0000-4000-8000-000000000006';
  b7 uuid:='10000000-0000-4000-8000-000000000007'; b8 uuid:='10000000-0000-4000-8000-000000000008';
  b9 uuid:='10000000-0000-4000-8000-000000000009'; b10 uuid:='10000000-0000-4000-8000-000000000010';
  u1 uuid:='20000000-0000-4000-8000-000000000001'; u2 uuid:='20000000-0000-4000-8000-000000000002';
  u3 uuid:='20000000-0000-4000-8000-000000000003'; u4 uuid:='20000000-0000-4000-8000-000000000004';
  u5 uuid:='20000000-0000-4000-8000-000000000005'; u6 uuid:='20000000-0000-4000-8000-000000000006';
  u7 uuid:='20000000-0000-4000-8000-000000000007'; u8 uuid:='20000000-0000-4000-8000-000000000008';
  u9 uuid:='20000000-0000-4000-8000-000000000009'; u10 uuid:='20000000-0000-4000-8000-000000000010';
  ua uuid:='20000000-0000-4000-8000-0000000000aa'; uadmin uuid:='20000000-0000-4000-8000-0000000000ad';
  q1 uuid:='30000000-0000-4000-8000-000000000001'; q2 uuid:='30000000-0000-4000-8000-000000000002';
  q3 uuid:='30000000-0000-4000-8000-000000000003'; q4 uuid:='30000000-0000-4000-8000-000000000004';
  q5 uuid:='30000000-0000-4000-8000-000000000005'; q6 uuid:='30000000-0000-4000-8000-000000000006';
  q7 uuid:='30000000-0000-4000-8000-000000000007'; q8 uuid:='30000000-0000-4000-8000-000000000008';
  q9 uuid:='30000000-0000-4000-8000-000000000009'; q10 uuid:='30000000-0000-4000-8000-000000000010';
  r1 uuid:='40000000-0000-4000-8000-000000000001'; r2 uuid:='40000000-0000-4000-8000-000000000002';
  r3 uuid:='40000000-0000-4000-8000-000000000003'; r4 uuid:='40000000-0000-4000-8000-000000000004';
  r5 uuid:='40000000-0000-4000-8000-000000000005'; r6 uuid:='40000000-0000-4000-8000-000000000006';
  r7 uuid:='40000000-0000-4000-8000-000000000007'; r8 uuid:='40000000-0000-4000-8000-000000000008';
  r9 uuid:='40000000-0000-4000-8000-000000000009';
  rr uuid:='40000000-0000-4000-8000-0000000000a1'; rw uuid:='40000000-0000-4000-8000-0000000000a2';
  rc uuid:='40000000-0000-4000-8000-0000000000a3'; rp uuid:='40000000-0000-4000-8000-0000000000a4';
  rf uuid:='40000000-0000-4000-8000-0000000000a5';
BEGIN
  INSERT INTO public.brand_settings(id,brand_name,website,user_id) VALUES
    (b1,'Ivero','https://www.ivero.com.br/path',u1),
    (b2,'Pão de Açúcar','www.pao-de-acucar.com.br',u2),
    (b3,'Casa-Verde','casa-verde.com.br',u3),
    (b4,'Casa Verde','casa-verde.com',u4),
    (b5,'Vero','vero.com',u5),
    (b6,'AB','ab.com',u6),
    (b7,'EmptySite','',u7),
    (b8,'100%_Ivero"\\','odd.com',u8),
    (b9,'Other','other.com',u9),
    (b10,'StatusBrand','status.com',u10);
  INSERT INTO public.profiles(user_id,account_type) VALUES(ua,'agency');
  INSERT INTO public.agency_brands(agency_user_id,brand_id,status) VALUES(ua,b2,'ativo');
  INSERT INTO public.user_roles(user_id,role) VALUES(uadmin,'admin');
  INSERT INTO public.collection_questions(id,brand_id,user_id,texto) VALUES
    (q1,b1,u1,'Pergunta 1'),(q2,b2,u2,'Pergunta 2'),(q3,b3,u3,'Pergunta 3'),
    (q4,b4,u4,'Pergunta 4'),(q5,b5,u5,'Pergunta 5'),(q6,b6,u6,'Pergunta 6'),
    (q7,b7,u7,'Pergunta 7'),(q8,b8,u8,'Pergunta 8'),(q9,b9,u9,'Pergunta 9'),
    (q10,b10,u10,'Pergunta 10');
  INSERT INTO public.collection_readings(id,brand_id,user_id,status) VALUES
    (r1,b1,u1,'completed'),(r2,b2,u2,'completed'),(r3,b3,u3,'completed'),
    (r4,b4,u4,'completed'),(r5,b5,u5,'completed'),(r6,b6,u6,'completed'),
    (r7,b7,u7,'completed'),(r8,b8,u8,'completed'),(r9,b9,u9,'completed'),
    (rr,b10,u10,'reserved'),(rw,b10,u10,'running'),(rc,b10,u10,'completed'),
    (rp,b10,u10,'partial'),(rf,b10,u10,'failed');

  PERFORM pg_temp.add_case('ivero_period',r1,b1,q1,u1,'Ivero.',true,false,false);
  PERFORM pg_temp.add_case('ivero_parenthesis',r1,b1,q1,u1,'(Ivero)',true,false,false);
  PERFORM pg_temp.add_case('ivero_possessive',r1,b1,q1,u1,'Ivero''s',true,false,false);
  PERFORM pg_temp.add_case('ivero_long_word',r1,b1,q1,u1,'iverometro',false,false,false);
  PERFORM pg_temp.add_case('domain_period',r1,b1,q1,u1,'veja ivero.com.br.',true,true,false);
  PERFORM pg_temp.add_case('domain_www_path',r1,b1,q1,u1,'www.ivero.com.br/blog',true,true,false);
  PERFORM pg_temp.add_case('domain_scheme',r1,b1,q1,u1,'https://ivero.com.br',true,true,false);
  PERFORM pg_temp.add_case('domain_not',r1,b1,q1,u1,'notivero.com.br',false,false,false);
  PERFORM pg_temp.add_case('domain_evil',r1,b1,q1,u1,'ivero.com.br.evil.com',true,false,false);
  PERFORM pg_temp.add_case('domain_wrong_tld',r1,b1,q1,u1,'ivero.com',true,false,false);
  PERFORM pg_temp.add_case('domain_mixed',r1,b1,q1,u1,'notivero.com.br ivero.com.br',true,true,false);
  PERFORM pg_temp.add_case('name_and_domain',r1,b1,q1,u1,'Ivero ivero.com.br',true,true,false);
  PERFORM pg_temp.add_case('source_exact',r1,b1,q1,u1,'sem nome',false,false,true);
  PERFORM pg_temp.add_case('source_www',r1,b1,q1,u1,'sem nome',false,false,true);
  PERFORM pg_temp.add_case('source_sub',r1,b1,q1,u1,'sem nome',false,false,true);
  PERFORM pg_temp.add_case('source_other_domain',r1,b1,q1,u1,'sem nome',false,false,false);
  PERFORM pg_temp.add_case('source_longer',r1,b1,q1,u1,'sem nome',false,false,false);
  PERFORM pg_temp.add_case('source_none',r1,b1,q1,u1,'sem nome',false,false,false);
  PERFORM pg_temp.add_case('error_case',r1,b1,q1,u1,'erro intencional',NULL,NULL,NULL);
  PERFORM pg_temp.add_case('pao_normalized',r2,b2,q2,u2,'pao de acucar',true,false,false);
  PERFORM pg_temp.add_case('pao_upper',r2,b2,q2,u2,'PÃO DE AÇÚCAR',true,false,false);
  PERFORM pg_temp.add_case('casa_hyphen_brand',r3,b3,q3,u3,'casa verde',true,false,false);
  PERFORM pg_temp.add_case('casa_reverse',r4,b4,q4,u4,'casa-verde',true,false,false);
  PERFORM pg_temp.add_case('vero_severo',r5,b5,q5,u5,'severo',false,false,false);
  PERFORM pg_temp.add_case('vero_ivero',r5,b5,q5,u5,'Ivero',false,false,false);
  PERFORM pg_temp.add_case('short_name',r6,b6,q6,u6,'AB',NULL,false,false);
  PERFORM pg_temp.add_case('empty_site',r7,b7,q7,u7,'EmptySite',true,NULL,NULL);
  PERFORM pg_temp.add_case('special_name',r8,b8,q8,u8,'100 ivero',true,false,false);
  PERFORM pg_temp.add_case('other_with_ivero_source',r9,b9,q9,u9,'sem nome',false,false,false);
  PERFORM pg_temp.add_case('reserved_answer',rr,b10,q10,u10,'StatusBrand',NULL,NULL,NULL);
  PERFORM pg_temp.add_case('running_answer',rw,b10,q10,u10,'StatusBrand',NULL,NULL,NULL);
  PERFORM pg_temp.add_case('completed_answer',rc,b10,q10,u10,'StatusBrand',NULL,NULL,NULL);
  PERFORM pg_temp.add_case('partial_answer',rp,b10,q10,u10,'StatusBrand',NULL,NULL,NULL);
  PERFORM pg_temp.add_case('failed_answer',rf,b10,q10,u10,'StatusBrand',NULL,NULL,NULL);
  PERFORM pg_temp.add_case('error_status_answer',rc,b10,q10,u10,'StatusBrand',NULL,NULL,NULL,'erro',2);

  PERFORM pg_temp.add_citation('source_exact','ivero.com.br');
  PERFORM pg_temp.add_citation('source_www','WWW.IVERO.COM.BR');
  PERFORM pg_temp.add_citation('source_sub','blog.ivero.com.br');
  PERFORM pg_temp.add_citation('source_other_domain','notivero.com.br');
  PERFORM pg_temp.add_citation('source_longer','ivero.com.br.evil.com');
  PERFORM pg_temp.add_citation('other_with_ivero_source','ivero.com.br');
END $$;

CREATE FUNCTION pg_temp.fail_one() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.answer_id=(SELECT answer_id FROM pg_temp.cases WHERE name='error_case') THEN
    RAISE EXCEPTION 'intentional_test_failure';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER collection_answer_analysis_fail_one BEFORE INSERT ON public.collection_answer_analysis
FOR EACH ROW EXECUTE FUNCTION pg_temp.fail_one();

DO $$
DECLARE r jsonb; eligible integer; case_row record;
BEGIN
  SELECT count(*) INTO eligible FROM public.collection_answers a JOIN public.collection_readings rd ON rd.id=a.reading_id
  WHERE a.status='ok' AND rd.status IN ('completed','partial','failed');
  r:=public.analyze_collection_answers(500);
  PERFORM pg_temp.check_true('batch isolates one bad answer',r->>'errors'='1');
  PERFORM pg_temp.check_true('batch analyzes every other eligible answer',r->>'analyzed'=(eligible-1)::text);
  PERFORM pg_temp.check_true('bad answer remains eligible',r->>'remaining'='1');
  FOR case_row IN SELECT name FROM cases WHERE expected_brand IS NOT NULL OR expected_domain_text IS NOT NULL OR expected_domain_sources IS NOT NULL LOOP
    PERFORM pg_temp.check_case(case_row.name);
  END LOOP;
  PERFORM pg_temp.check_true('reserved answer skipped',NOT EXISTS(SELECT 1 FROM public.collection_answer_analysis a JOIN cases c ON c.answer_id=a.answer_id WHERE c.name='reserved_answer'));
  PERFORM pg_temp.check_true('running answer skipped',NOT EXISTS(SELECT 1 FROM public.collection_answer_analysis a JOIN cases c ON c.answer_id=a.answer_id WHERE c.name='running_answer'));
  PERFORM pg_temp.check_true('error status answer skipped',NOT EXISTS(SELECT 1 FROM public.collection_answer_analysis a JOIN cases c ON c.answer_id=a.answer_id WHERE c.name='error_status_answer'));
END $$;

DROP TRIGGER collection_answer_analysis_fail_one ON public.collection_answer_analysis;
DROP FUNCTION pg_temp.fail_one();

DO $$
DECLARE r jsonb; v_count integer;
BEGIN
  r:=public.analyze_collection_answers(500);
  PERFORM pg_temp.check_true('bad answer retries without stopping batch',r->>'analyzed'='1' AND r->>'errors'='0' AND r->>'remaining'='0');
  r:=public.analyze_collection_answers(500);
  PERFORM pg_temp.check_true('second identical run is a no-op',r->>'analyzed'='0' AND r->>'errors'='0' AND r->>'remaining'='0');
  SELECT count(*) INTO v_count FROM (SELECT answer_id,analysis_version FROM public.collection_answer_analysis GROUP BY answer_id,analysis_version HAVING count(*)>1) d;
  PERFORM pg_temp.check_true('no duplicate analysis rows',v_count=0);
  UPDATE public.collection_readings SET status='completed' WHERE id='40000000-0000-4000-8000-0000000000a1';
  UPDATE public.collection_readings SET status='partial' WHERE id='40000000-0000-4000-8000-0000000000a2';
  r:=public.analyze_collection_answers(500);
  PERFORM pg_temp.check_true('finished reserved and running readings become eligible',r->>'analyzed'='2' AND r->>'errors'='0');
  PERFORM pg_temp.check_true('all five non-error status answers analyzed', (SELECT count(*) FROM public.collection_answer_analysis a JOIN public.collection_answers x ON x.id=a.answer_id WHERE x.brand_id='10000000-0000-4000-8000-000000000010')=5);
  PERFORM pg_temp.check_true('error status remains excluded',NOT EXISTS(SELECT 1 FROM public.collection_answer_analysis a JOIN public.collection_answers x ON x.id=a.answer_id WHERE x.brand_id='10000000-0000-4000-8000-000000000010' AND x.status='erro'));
END $$;

SELECT pg_temp.check_true('matched normalized name',(SELECT matched_terms->>'normalized_name' FROM public.collection_answer_analysis a JOIN cases c ON c.answer_id=a.answer_id WHERE c.name='ivero_period')='ivero');
SELECT pg_temp.check_true('matched host',(SELECT matched_terms->>'host' FROM public.collection_answer_analysis a JOIN cases c ON c.answer_id=a.answer_id WHERE c.name='ivero_period')='ivero.com.br');
SELECT pg_temp.check_true('single word flag',(SELECT (matched_terms->>'name_single_word')::boolean FROM public.collection_answer_analysis a JOIN cases c ON c.answer_id=a.answer_id WHERE c.name='ivero_period'));
SELECT pg_temp.check_true('multiword flag',(SELECT (matched_terms->>'name_single_word')::boolean FROM public.collection_answer_analysis a JOIN cases c ON c.answer_id=a.answer_id WHERE c.name='pao_normalized')=false);
SELECT pg_temp.check_true('name match term',(SELECT matched_terms->>'name_match' FROM public.collection_answer_analysis a JOIN cases c ON c.answer_id=a.answer_id WHERE c.name='pao_upper')='pao de acucar');
SELECT pg_temp.check_true('domain text match term',(SELECT matched_terms->>'domain_text_match' FROM public.collection_answer_analysis a JOIN cases c ON c.answer_id=a.answer_id WHERE c.name='domain_period')='ivero.com.br');
SELECT pg_temp.check_true('source match term',(SELECT matched_terms->>'domain_source_match' FROM public.collection_answer_analysis a JOIN cases c ON c.answer_id=a.answer_id WHERE c.name='source_sub')='blog.ivero.com.br');
SELECT pg_temp.check_true('short name audit',(SELECT matched_terms->>'name_skipped' FROM public.collection_answer_analysis a JOIN cases c ON c.answer_id=a.answer_id WHERE c.name='short_name')='too_short_or_empty');
SELECT pg_temp.check_true('empty website gives null facts',(SELECT domain_in_text IS NULL AND domain_in_sources IS NULL AND used_as_source=false FROM public.collection_answer_analysis a JOIN cases c ON c.answer_id=a.answer_id WHERE c.name='empty_site'));
SELECT pg_temp.check_true('other brand citations do not count',(SELECT domain_in_sources=false FROM public.collection_answer_analysis a JOIN cases c ON c.answer_id=a.answer_id WHERE c.name='other_with_ivero_source'));

DO $$
DECLARE old_count integer; r jsonb;
BEGIN
  SELECT count(*) INTO old_count FROM public.collection_answer_analysis WHERE analysis_version=1;
  CREATE OR REPLACE FUNCTION public.collection_analysis_version() RETURNS integer LANGUAGE sql IMMUTABLE SET search_path=public AS $version$ SELECT 2 $version$;
  r:=public.analyze_collection_answers(500);
  PERFORM pg_temp.check_true('version bump reprocesses all eligible answers',r->>'analyzed'=old_count::text AND r->>'errors'='0' AND r->>'remaining'='0');
  PERFORM pg_temp.check_true('old version rows remain',(SELECT count(*) FROM public.collection_answer_analysis WHERE analysis_version=1)=old_count);
  PERFORM pg_temp.check_true('new version rows created',(SELECT count(*) FROM public.collection_answer_analysis WHERE analysis_version=2)=old_count);
END $$;

SELECT pg_temp.check_true('normalize null is null',public.collection_normalize_text(NULL) IS NULL);
SELECT pg_temp.check_true('host null is null',public.collection_brand_host(NULL) IS NULL);
SELECT pg_temp.check_true('host empty is null',public.collection_brand_host('') IS NULL);
SELECT pg_temp.check_true('host uppercase www path port',public.collection_brand_host('HTTPS://WWW.IVERO.COM.BR:443/blog?x=1')='ivero.com.br');
SELECT pg_temp.check_true('cron definition',EXISTS(SELECT 1 FROM cron.job WHERE jobname='collection-analysis-every-5-minutes' AND schedule='*/5 * * * *' AND command='select public.analyze_collection_answers(200)'));
SELECT pg_temp.check_true('service role can execute analyzer',has_function_privilege('service_role','public.analyze_collection_answers(integer)','EXECUTE'));
SELECT pg_temp.check_true('authenticated cannot execute analyzer',NOT has_function_privilege('authenticated','public.analyze_collection_answers(integer)','EXECUTE'));
SELECT pg_temp.check_true('anon cannot execute analyzer',NOT has_function_privilege('anon','public.analyze_collection_answers(integer)','EXECUTE'));
SELECT pg_temp.check_true('helpers service only',has_function_privilege('service_role','public.collection_normalize_text(text)','EXECUTE') AND NOT has_function_privilege('authenticated','public.collection_normalize_text(text)','EXECUTE') AND NOT has_function_privilege('anon','public.collection_brand_host(text)','EXECUTE') AND NOT has_function_privilege('authenticated','public.collection_analysis_version()','EXECUTE'));

SELECT set_config('request.jwt.claim.role','authenticated',true);
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_true('owner has identical answer and analysis visibility',(SELECT count(*) FROM public.collection_answers WHERE reading_id='40000000-0000-4000-8000-000000000001')=(SELECT count(DISTINCT answer_id) FROM public.collection_answer_analysis WHERE reading_id='40000000-0000-4000-8000-000000000001') AND (SELECT count(DISTINCT answer_id) FROM public.collection_answer_analysis WHERE reading_id='40000000-0000-4000-8000-000000000001')>0);
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-0000000000aa',true);
SELECT pg_temp.check_true('agency has identical answer and analysis visibility',(SELECT count(*) FROM public.collection_answers WHERE brand_id='10000000-0000-4000-8000-000000000002')=(SELECT count(DISTINCT answer_id) FROM public.collection_answer_analysis WHERE brand_id='10000000-0000-4000-8000-000000000002') AND (SELECT count(DISTINCT answer_id) FROM public.collection_answer_analysis WHERE brand_id='10000000-0000-4000-8000-000000000002')=2);
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-0000000000ff',true);
SELECT pg_temp.check_true('stranger sees neither table',(SELECT count(*) FROM public.collection_answers)=0 AND (SELECT count(*) FROM public.collection_answer_analysis)=0);
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-0000000000ad',true);
SELECT pg_temp.check_true('admin has identical answer and analysis visibility',(SELECT count(*) FROM public.collection_answers WHERE reading_id='40000000-0000-4000-8000-000000000001')=(SELECT count(DISTINCT answer_id) FROM public.collection_answer_analysis WHERE reading_id='40000000-0000-4000-8000-000000000001') AND (SELECT count(DISTINCT answer_id) FROM public.collection_answer_analysis WHERE reading_id='40000000-0000-4000-8000-000000000001')>0);
DO $$
BEGIN
  BEGIN
    INSERT INTO public.collection_answer_analysis(answer_id,reading_id,brand_id,user_id,analysis_version,cited_in_text,used_as_source)
    SELECT id,reading_id,brand_id,user_id,99,false,false FROM public.collection_answers LIMIT 1;
    RAISE EXCEPTION 'authenticated analysis insert unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.collection_answer_analysis SET used_as_source=true;
    RAISE EXCEPTION 'authenticated analysis update unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM public.collection_answer_analysis;
    RAISE EXCEPTION 'authenticated analysis delete unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
SELECT pg_temp.check_true('authenticated cannot write analysis',true);
SET LOCAL ROLE anon;
DO $$
BEGIN
  BEGIN PERFORM count(*) FROM public.collection_answer_analysis; RAISE EXCEPTION 'anon analysis read unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM count(*) FROM public.collection_answers; RAISE EXCEPTION 'anon answer read unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT pg_temp.check_true('anon cannot read either table',true);

SELECT name FROM checks ORDER BY name;
SELECT count(*) AS passed FROM checks;
ROLLBACK;
SELECT (SELECT count(*) FROM public.collection_answers) AS answers,
  (SELECT count(*) FROM public.collection_readings) AS readings,
  (SELECT count(*) FROM public.collection_citations) AS citations,
  (SELECT count(*) FROM public.collection_answer_analysis) AS analyses;

DO $guard$
DECLARE v_function oid;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='vault') THEN
  RAISE EXCEPTION 'collection_vault_schema_missing current_user=%', current_user;
 END IF;
 SELECT p.oid INTO v_function FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='vault' AND p.proname='create_secret' AND p.pronargs=4
 AND pg_get_function_identity_arguments(p.oid) = 'new_secret text, new_name text, new_description text, new_key_id uuid';
 IF v_function IS NULL THEN
  RAISE EXCEPTION 'collection_vault_function_missing current_user=%', current_user;
 END IF;
 IF NOT has_function_privilege(current_user,v_function,'EXECUTE') THEN
  RAISE EXCEPTION 'collection_vault_no_execute current_user=%', current_user;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name='collection_cron_secret') THEN
  PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'), 'collection_cron_secret', 'Collection scheduler authentication');
 END IF;
END;
$guard$;

ALTER TABLE public.collection_readings ADD COLUMN IF NOT EXISTS claimed_until timestamptz;
CREATE OR REPLACE FUNCTION public.claim_collection_chunk(p_reading_id uuid,p_lease_seconds integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $function$
DECLARE r public.collection_readings%ROWTYPE; qid uuid;
BEGIN
 IF p_lease_seconds IS NULL OR p_lease_seconds <> 180 THEN RAISE EXCEPTION 'invalid_collection_lease'; END IF;
 SELECT * INTO r FROM public.collection_readings WHERE id=p_reading_id FOR UPDATE;
 IF NOT FOUND OR r.status <> 'running' OR r.claimed_until > clock_timestamp() THEN RETURN NULL; END IF;
 SELECT q.id INTO qid FROM public.collection_questions q
 WHERE q.brand_id=r.brand_id AND q.ativo AND q.confirmed_at IS NOT NULL
 AND EXISTS (
  SELECT 1 FROM unnest(r.engines) e(engine) CROSS JOIN generate_series(1,r.repetitions) rep(repetition)
  WHERE NOT EXISTS (SELECT 1 FROM public.collection_answers a
   WHERE a.reading_id=r.id AND a.question_id=q.id AND a.engine=e.engine AND a.repetition=rep.repetition)
 ) ORDER BY q.created_at,q.id LIMIT 1;
 IF qid IS NULL THEN RETURN NULL; END IF;
 UPDATE public.collection_readings SET claimed_until=clock_timestamp()+make_interval(secs=>p_lease_seconds) WHERE id=r.id;
 RETURN qid;
END; $function$;
REVOKE ALL ON FUNCTION public.claim_collection_chunk(uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_collection_chunk(uuid,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.verify_collection_cron_secret(p_secret text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=public AS $function$
 SELECT coalesce(p_secret IS NOT NULL AND p_secret <> '' AND EXISTS (
  SELECT 1 FROM vault.decrypted_secrets s WHERE s.name='collection_cron_secret'
  AND extensions.digest(p_secret,'sha256')=extensions.digest(s.decrypted_secret,'sha256')
 ),false);
$function$;
REVOKE ALL ON FUNCTION public.verify_collection_cron_secret(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.verify_collection_cron_secret(text) TO service_role;
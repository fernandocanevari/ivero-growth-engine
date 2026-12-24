CREATE TABLE public.collection_limits (
  plano text NOT NULL PRIMARY KEY,
  questions_per_brand integer NOT NULL,
  repetitions integer NOT NULL,
  min_days_between_readings integer NOT NULL,
  question_lock_days integer NOT NULL,
  allowed_engines text[] NOT NULL,
  daily_cost_cap_usd numeric,
  monthly_cost_cap_usd numeric
);

REVOKE ALL ON public.collection_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.collection_limits TO authenticated;
GRANT ALL ON public.collection_limits TO service_role;
ALTER TABLE public.collection_limits ENABLE ROW LEVEL SECURITY;

CREATE POLICY "collection_limits_authenticated_select" ON public.collection_limits
  FOR SELECT TO authenticated
  USING (true);

INSERT INTO public.collection_limits (
  plano, questions_per_brand, repetitions, min_days_between_readings,
  question_lock_days, allowed_engines, daily_cost_cap_usd, monthly_cost_cap_usd
) VALUES
  ('presenca', 5, 3, 20, 100, ARRAY['chatgpt', 'google_ai'], NULL, NULL),
  ('influencia', 5, 3, 20, 100, ARRAY['chatgpt', 'google_ai', 'claude'], NULL, NULL),
  ('autoridade', 5, 3, 20, 100, ARRAY['chatgpt', 'google_ai', 'claude'], NULL, NULL);

CREATE TABLE public.collection_questions (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  brand_id uuid NOT NULL REFERENCES public.brand_settings(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  texto text NOT NULL,
  origem text NOT NULL,
  ativo boolean NOT NULL DEFAULT true,
  confirmed_at timestamptz,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT collection_questions_texto_length CHECK (char_length(btrim(texto)) BETWEEN 8 AND 300),
  CONSTRAINT collection_questions_origem_check CHECK (origem IN ('ivero', 'cliente'))
);

REVOKE ALL ON public.collection_questions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.collection_questions TO authenticated;
GRANT ALL ON public.collection_questions TO service_role;
ALTER TABLE public.collection_questions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "collection_questions_owner_select" ON public.collection_questions
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);
CREATE POLICY "collection_questions_brand_access_select" ON public.collection_questions
  FOR SELECT TO authenticated
  USING (brand_id IS NOT NULL AND public.has_brand_access(brand_id));
CREATE POLICY "collection_questions_admin_select" ON public.collection_questions
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE INDEX collection_questions_brand_active_idx
  ON public.collection_questions (brand_id, ativo, created_at DESC);
CREATE INDEX collection_questions_user_time_idx
  ON public.collection_questions (user_id, created_at DESC);

CREATE TABLE public.collection_readings (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  brand_id uuid NOT NULL REFERENCES public.brand_settings(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'reserved',
  "trigger" text NOT NULL,
  engines text[] NOT NULL,
  repetitions integer NOT NULL,
  questions_count integer NOT NULL,
  estimated_cost_usd numeric NOT NULL,
  cost_usd numeric NOT NULL DEFAULT 0,
  reserved_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  error_summary text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT collection_readings_status_check CHECK (status IN ('reserved', 'running', 'completed', 'partial', 'failed')),
  CONSTRAINT collection_readings_trigger_check CHECK ("trigger" IN ('scheduled', 'manual'))
);

REVOKE ALL ON public.collection_readings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.collection_readings TO authenticated;
GRANT ALL ON public.collection_readings TO service_role;
ALTER TABLE public.collection_readings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "collection_readings_owner_select" ON public.collection_readings
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);
CREATE POLICY "collection_readings_brand_access_select" ON public.collection_readings
  FOR SELECT TO authenticated
  USING (brand_id IS NOT NULL AND public.has_brand_access(brand_id));
CREATE POLICY "collection_readings_admin_select" ON public.collection_readings
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE INDEX collection_readings_brand_time_idx
  ON public.collection_readings (brand_id, reserved_at DESC);
CREATE INDEX collection_readings_user_time_idx
  ON public.collection_readings (user_id, reserved_at DESC);
CREATE UNIQUE INDEX collection_readings_one_active_per_brand_idx
  ON public.collection_readings (brand_id)
  WHERE status IN ('reserved', 'running');

CREATE TABLE public.collection_answers (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  reading_id uuid NOT NULL REFERENCES public.collection_readings(id) ON DELETE CASCADE,
  brand_id uuid NOT NULL REFERENCES public.brand_settings(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  question_id uuid NOT NULL REFERENCES public.collection_questions(id) ON DELETE RESTRICT,
  engine text NOT NULL,
  repetition integer NOT NULL,
  status text NOT NULL,
  resposta_texto text NOT NULL DEFAULT '',
  model_version text,
  duracao_ms integer,
  custo_usd numeric,
  erro_msg text,
  executado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT collection_answers_engine_check CHECK (engine IN ('chatgpt', 'google_ai', 'claude', 'google_overview', 'google_ai_mode')),
  CONSTRAINT collection_answers_repetition_check CHECK (repetition >= 1),
  CONSTRAINT collection_answers_status_check CHECK (status IN ('ok', 'erro')),
  CONSTRAINT collection_answers_unique_result UNIQUE (reading_id, question_id, engine, repetition)
);

REVOKE ALL ON public.collection_answers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.collection_answers TO authenticated;
GRANT ALL ON public.collection_answers TO service_role;
ALTER TABLE public.collection_answers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "collection_answers_owner_select" ON public.collection_answers
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);
CREATE POLICY "collection_answers_brand_access_select" ON public.collection_answers
  FOR SELECT TO authenticated
  USING (brand_id IS NOT NULL AND public.has_brand_access(brand_id));
CREATE POLICY "collection_answers_admin_select" ON public.collection_answers
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE INDEX collection_answers_reading_time_idx
  ON public.collection_answers (reading_id, executado_em DESC);
CREATE INDEX collection_answers_question_time_idx
  ON public.collection_answers (question_id, executado_em DESC);
CREATE INDEX collection_answers_brand_time_idx
  ON public.collection_answers (brand_id, executado_em DESC);

CREATE TABLE public.collection_citations (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  answer_id uuid NOT NULL REFERENCES public.collection_answers(id) ON DELETE CASCADE,
  reading_id uuid NOT NULL REFERENCES public.collection_readings(id) ON DELETE CASCADE,
  brand_id uuid NOT NULL REFERENCES public.brand_settings(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  engine text NOT NULL,
  dominio text NOT NULL,
  url text,
  url_mascarada boolean NOT NULL DEFAULT false,
  titulo text,
  posicao integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON public.collection_citations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.collection_citations TO authenticated;
GRANT ALL ON public.collection_citations TO service_role;
ALTER TABLE public.collection_citations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "collection_citations_owner_select" ON public.collection_citations
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);
CREATE POLICY "collection_citations_brand_access_select" ON public.collection_citations
  FOR SELECT TO authenticated
  USING (brand_id IS NOT NULL AND public.has_brand_access(brand_id));
CREATE POLICY "collection_citations_admin_select" ON public.collection_citations
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE INDEX collection_citations_answer_idx
  ON public.collection_citations (answer_id);
CREATE INDEX collection_citations_reading_idx
  ON public.collection_citations (reading_id);
CREATE INDEX collection_citations_brand_time_idx
  ON public.collection_citations (brand_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.protect_collection_question_lock()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF coalesce(auth.role(), '') = 'service_role' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF OLD.locked_until IS NOT NULL AND OLD.locked_until > now() THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'collection_question_locked';
    END IF;
    IF NEW.texto IS DISTINCT FROM OLD.texto THEN
      RAISE EXCEPTION 'collection_question_locked';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER collection_questions_lock_update
  BEFORE UPDATE ON public.collection_questions
  FOR EACH ROW EXECUTE FUNCTION public.protect_collection_question_lock();
CREATE TRIGGER collection_questions_lock_delete
  BEFORE DELETE ON public.collection_questions
  FOR EACH ROW EXECUTE FUNCTION public.protect_collection_question_lock();
CREATE TRIGGER collection_questions_updated_at
  BEFORE UPDATE ON public.collection_questions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.enforce_collection_question_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plano text;
  v_limit integer;
  v_count integer;
  v_exclude_id uuid;
BEGIN
  IF NOT NEW.ativo THEN RETURN NEW; END IF;

  v_plano := public.resolve_simulation_plan(NEW.user_id, NEW.brand_id);
  IF v_plano IS NULL OR v_plano = 'admin' THEN
    RAISE EXCEPTION 'collection_plan_not_allowed';
  END IF;

  SELECT questions_per_brand INTO v_limit
    FROM public.collection_limits WHERE plano = v_plano;
  IF v_limit IS NULL THEN
    RAISE EXCEPTION 'collection_limits_not_set';
  END IF;

  IF TG_OP = 'UPDATE' THEN v_exclude_id := OLD.id; END IF;
  SELECT count(*) INTO v_count
    FROM public.collection_questions
    WHERE brand_id = NEW.brand_id
      AND ativo = true
      AND (v_exclude_id IS NULL OR id <> v_exclude_id);

  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'collection_questions_limit';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER collection_questions_active_limit
  BEFORE INSERT OR UPDATE OF ativo, brand_id, user_id ON public.collection_questions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_collection_question_limit();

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
  IF v_daily_cost + p_estimated_cost_usd > v_limits.daily_cost_cap_usd THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'daily_cap');
  END IF;

  SELECT coalesce(sum(
    CASE WHEN r.status IN ('reserved', 'running') THEN r.estimated_cost_usd ELSE r.cost_usd END
  ), 0) INTO v_monthly_cost
    FROM public.collection_readings r
    WHERE r.user_id = v_owner_id
      AND r.reserved_at >= now() - interval '30 days';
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

CREATE OR REPLACE FUNCTION public.finish_collection_reading(
  p_reading_id uuid,
  p_status text,
  p_cost_usd numeric,
  p_error text
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_status NOT IN ('completed', 'partial', 'failed') THEN
    RAISE EXCEPTION 'invalid_collection_reading_status';
  END IF;

  UPDATE public.collection_readings
    SET status = p_status,
        cost_usd = coalesce(p_cost_usd, 0),
        error_summary = p_error,
        finished_at = now()
    WHERE id = p_reading_id;
END;
$$;

REVOKE ALL ON FUNCTION public.finish_collection_reading(uuid, text, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_collection_reading(uuid, text, numeric, text) TO service_role;
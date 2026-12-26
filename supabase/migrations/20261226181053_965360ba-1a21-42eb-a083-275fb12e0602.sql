-- lovable-cron-fallback-reviewed: P191-a requires the approved five-minute SQL-only analysis schedule; 288 runs per day and recurring database cost were explained, and the job makes no provider calls.
CREATE OR REPLACE FUNCTION public.collection_normalize_text(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = public
AS $$
  SELECT trim(regexp_replace(
    translate(
      lower(p_text),
      'ÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖØÚÙÛÜÇÑÝŸŠŽáàâãäåéèêëíìîïóòôõöøúùûüçñýÿšž',
      'aaaaaaeeeeiiiioooooouuuucnyyszaaaaaaeeeeiiiioooooouuuucnyysz'
    ),
    '[^a-z0-9]+', ' ', 'g'
  ));
$$;

CREATE OR REPLACE FUNCTION public.collection_brand_host(p_website text)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = public
AS $$
  WITH cleaned AS (
    SELECT nullif(btrim(p_website), '') AS value
  ), without_scheme AS (
    SELECT regexp_replace(value, '^[a-zA-Z][a-zA-Z0-9+.-]*://', '') AS value
    FROM cleaned
    WHERE value IS NOT NULL
  ), authority AS (
    SELECT split_part(split_part(split_part(value, '/', 1), '?', 1), '#', 1) AS value
    FROM without_scheme
  ), without_port AS (
    SELECT lower(regexp_replace(value, ':[0-9]+$', '')) AS value
    FROM authority
  ), without_www AS (
    SELECT regexp_replace(value, '^www\.', '') AS value
    FROM without_port
  )
  SELECT nullif(value, '') FROM without_www;
$$;

CREATE OR REPLACE FUNCTION public.collection_analysis_version()
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT 1;
$$;

REVOKE ALL ON FUNCTION public.collection_normalize_text(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.collection_brand_host(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.collection_analysis_version() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.collection_normalize_text(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.collection_brand_host(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.collection_analysis_version() TO service_role;

CREATE TABLE public.collection_answer_analysis (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  answer_id uuid NOT NULL REFERENCES public.collection_answers(id) ON DELETE CASCADE,
  reading_id uuid NOT NULL REFERENCES public.collection_readings(id) ON DELETE CASCADE,
  brand_id uuid NOT NULL REFERENCES public.brand_settings(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  analysis_version integer NOT NULL,
  brand_in_text boolean,
  domain_in_text boolean,
  domain_in_sources boolean,
  cited_in_text boolean NOT NULL,
  used_as_source boolean NOT NULL,
  matched_terms jsonb NOT NULL DEFAULT '{}'::jsonb,
  analyzed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT collection_answer_analysis_unique_version UNIQUE (answer_id, analysis_version)
);

REVOKE ALL ON public.collection_answer_analysis FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.collection_answer_analysis TO authenticated;
GRANT ALL ON public.collection_answer_analysis TO service_role;
ALTER TABLE public.collection_answer_analysis ENABLE ROW LEVEL SECURITY;

CREATE POLICY "collection_answer_analysis_owner_select" ON public.collection_answer_analysis
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);
CREATE POLICY "collection_answer_analysis_brand_access_select" ON public.collection_answer_analysis
  FOR SELECT TO authenticated
  USING (brand_id IS NOT NULL AND public.has_brand_access(brand_id));
CREATE POLICY "collection_answer_analysis_admin_select" ON public.collection_answer_analysis
  FOR SELECT TO authenticated
  USING (public.has_role((select auth.uid()), 'admin'));

CREATE INDEX collection_answer_analysis_brand_reading_idx
  ON public.collection_answer_analysis (brand_id, reading_id);
CREATE INDEX collection_answer_analysis_reading_idx
  ON public.collection_answer_analysis (reading_id);

CREATE OR REPLACE FUNCTION public.analyze_collection_answers(p_limit integer DEFAULT 200)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit integer := least(500, greatest(1, coalesce(p_limit, 200)));
  v_version integer := public.collection_analysis_version();
  v_answer record;
  v_brand_name text;
  v_website text;
  v_normalized_name text;
  v_normalized_text text;
  v_host text;
  v_lower_text text;
  v_brand_in_text boolean;
  v_domain_in_text boolean;
  v_domain_in_sources boolean;
  v_name_skipped boolean;
  v_name_single_word boolean;
  v_source_match text;
  v_matched_terms jsonb;
  v_search_offset integer;
  v_relative_position integer;
  v_position integer;
  v_match_start integer;
  v_host_length integer;
  v_before text;
  v_after text;
  v_after_next text;
  v_rows integer;
  v_analyzed integer := 0;
  v_errors integer := 0;
  v_remaining integer;
BEGIN
  PERFORM set_config('statement_timeout', '20s', true);

  IF NOT pg_try_advisory_xact_lock(hashtextextended('collection_answer_analysis', 0)) THEN
    RETURN jsonb_build_object('analyzed', 0, 'skipped', 'busy');
  END IF;

  FOR v_answer IN
    SELECT a.*
    FROM public.collection_answers a
    JOIN public.collection_readings r ON r.id = a.reading_id
    WHERE a.status = 'ok'
      AND r.status IN ('completed', 'partial', 'failed')
      AND NOT EXISTS (
        SELECT 1
        FROM public.collection_answer_analysis existing
        WHERE existing.answer_id = a.id
          AND existing.analysis_version = v_version
      )
    ORDER BY a.executado_em, a.id
    LIMIT v_limit
  LOOP
    BEGIN
      SELECT b.brand_name, b.website
        INTO v_brand_name, v_website
      FROM public.brand_settings b
      WHERE b.id = v_answer.brand_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'collection_analysis_brand_not_found';
      END IF;

      v_normalized_name := public.collection_normalize_text(v_brand_name);
      v_normalized_text := public.collection_normalize_text(v_answer.resposta_texto);
      v_host := public.collection_brand_host(v_website);
      v_lower_text := lower(v_answer.resposta_texto);
      v_brand_in_text := NULL;
      v_domain_in_text := NULL;
      v_domain_in_sources := NULL;
      v_source_match := NULL;
      v_name_skipped := v_normalized_name IS NULL OR char_length(v_normalized_name) < 3;
      v_name_single_word := v_normalized_name IS NOT NULL
        AND v_normalized_name <> ''
        AND position(' ' in v_normalized_name) = 0;

      IF NOT v_name_skipped THEN
        v_brand_in_text := position(
          ' ' || v_normalized_name || ' '
          in ' ' || v_normalized_text || ' '
        ) > 0;
      END IF;

      IF v_host IS NOT NULL THEN
        v_domain_in_text := false;
        v_host_length := char_length(v_host);
        v_search_offset := 1;
        LOOP
          v_relative_position := position(v_host in substring(v_lower_text from v_search_offset));
          EXIT WHEN v_relative_position = 0;
          v_position := v_search_offset + v_relative_position - 1;
          v_match_start := v_position;
          IF v_position > 4 AND substring(v_lower_text from v_position - 4 for 4) = 'www.' THEN
            v_match_start := v_position - 4;
          END IF;
          v_before := CASE WHEN v_match_start > 1
            THEN substring(v_lower_text from v_match_start - 1 for 1) ELSE '' END;
          v_after := substring(v_lower_text from v_position + v_host_length for 1);
          v_after_next := substring(v_lower_text from v_position + v_host_length + 1 for 1);
          IF (v_before = '' OR v_before !~ '[a-z0-9.-]')
            AND (v_after = '' OR v_after !~ '[a-z0-9-]')
            AND NOT (v_after = '.' AND v_after_next ~ '[a-z0-9-]') THEN
            v_domain_in_text := true;
            EXIT;
          END IF;
          v_search_offset := v_position + 1;
        END LOOP;

        SELECT normalized_domain
          INTO v_source_match
        FROM (
          SELECT c.id, c.posicao, c.created_at,
            lower(regexp_replace(btrim(c.dominio), '^www\.', '')) AS normalized_domain
          FROM public.collection_citations c
          WHERE c.answer_id = v_answer.id
        ) citations
        WHERE normalized_domain = v_host
          OR right(normalized_domain, char_length(v_host) + 1) = '.' || v_host
        ORDER BY posicao NULLS LAST, created_at, id
        LIMIT 1;
        v_domain_in_sources := v_source_match IS NOT NULL;
      END IF;

      v_matched_terms := jsonb_build_object(
        'normalized_name', v_normalized_name,
        'host', v_host,
        'name_single_word', v_name_single_word,
        'name_match', CASE WHEN v_brand_in_text THEN v_normalized_name ELSE NULL END,
        'domain_text_match', CASE WHEN v_domain_in_text THEN v_host ELSE NULL END,
        'domain_source_match', v_source_match
      );
      IF v_name_skipped THEN
        v_matched_terms := v_matched_terms || jsonb_build_object('name_skipped', 'too_short_or_empty');
      END IF;

      INSERT INTO public.collection_answer_analysis (
        answer_id, reading_id, brand_id, user_id, analysis_version,
        brand_in_text, domain_in_text, domain_in_sources,
        cited_in_text, used_as_source, matched_terms
      ) VALUES (
        v_answer.id, v_answer.reading_id, v_answer.brand_id, v_answer.user_id, v_version,
        v_brand_in_text, v_domain_in_text, v_domain_in_sources,
        coalesce(v_brand_in_text, false) OR coalesce(v_domain_in_text, false),
        coalesce(v_domain_in_sources, false),
        v_matched_terms
      )
      ON CONFLICT (answer_id, analysis_version) DO NOTHING;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      v_analyzed := v_analyzed + v_rows;
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors + 1;
    END;
  END LOOP;

  SELECT count(*) INTO v_remaining
  FROM public.collection_answers a
  JOIN public.collection_readings r ON r.id = a.reading_id
  WHERE a.status = 'ok'
    AND r.status IN ('completed', 'partial', 'failed')
    AND NOT EXISTS (
      SELECT 1
      FROM public.collection_answer_analysis existing
      WHERE existing.answer_id = a.id
        AND existing.analysis_version = v_version
    );

  RETURN jsonb_build_object(
    'analyzed', v_analyzed,
    'errors', v_errors,
    'remaining', v_remaining
  );
END;
$$;

REVOKE ALL ON FUNCTION public.analyze_collection_answers(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.analyze_collection_answers(integer) TO service_role;

DO $collection_analysis_schedule$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'collection-analysis-every-5-minutes') THEN
    PERFORM cron.unschedule('collection-analysis-every-5-minutes');
  END IF;
  PERFORM cron.schedule(
    'collection-analysis-every-5-minutes',
    '*/5 * * * *',
    'select public.analyze_collection_answers(200)'
  );
END;
$collection_analysis_schedule$;
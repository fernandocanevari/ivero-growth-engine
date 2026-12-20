CREATE TABLE public.model_calibration_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), run_date date NOT NULL, brand_id uuid NOT NULL REFERENCES public.brand_settings(id) ON DELETE CASCADE, query_id uuid NOT NULL, question_text text NOT NULL, path text NOT NULL CHECK (path IN ('plain','search')), model text NOT NULL CHECK (model IN ('gpt-4o-mini','gpt-6-luna')), brand_mentioned boolean NOT NULL DEFAULT false, mention_position integer, answer_text text NOT NULL DEFAULT '', citations_count integer NOT NULL DEFAULT 0, input_tokens integer NOT NULL DEFAULT 0, output_tokens integer NOT NULL DEFAULT 0, reasoning_tokens integer, cost_usd numeric NOT NULL DEFAULT 0, duration_ms integer NOT NULL DEFAULT 0, status text NOT NULL CHECK (status IN ('running','ok','error')), error text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(run_date,query_id,path,model)
);
GRANT SELECT ON public.model_calibration_runs TO authenticated;
GRANT ALL ON public.model_calibration_runs TO service_role;
ALTER TABLE public.model_calibration_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY calibration_admin_read ON public.model_calibration_runs FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin'));
CREATE INDEX calibration_brand_idx ON public.model_calibration_runs(brand_id);
CREATE INDEX calibration_date_idx ON public.model_calibration_runs(run_date DESC, model);
CREATE TABLE public.model_calibration_config (
 id boolean PRIMARY KEY DEFAULT true CHECK (id), enabled boolean NOT NULL DEFAULT true, max_brands integer NOT NULL DEFAULT 3 CHECK(max_brands BETWEEN 1 AND 10), max_questions_per_brand integer NOT NULL DEFAULT 10 CHECK(max_questions_per_brand BETWEEN 1 AND 10), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.model_calibration_config TO authenticated;
GRANT ALL ON public.model_calibration_config TO service_role;
ALTER TABLE public.model_calibration_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY calibration_config_admin_read ON public.model_calibration_config FOR SELECT TO authenticated USING(public.has_role(auth.uid(),'admin'));
CREATE POLICY calibration_config_admin_update ON public.model_calibration_config FOR UPDATE TO authenticated USING(public.has_role(auth.uid(),'admin')) WITH CHECK(public.has_role(auth.uid(),'admin'));
CREATE FUNCTION public.calibration_touch_updated_at() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$;
CREATE TRIGGER calibration_runs_updated BEFORE UPDATE ON public.model_calibration_runs FOR EACH ROW EXECUTE FUNCTION public.calibration_touch_updated_at();
CREATE TRIGGER calibration_config_updated BEFORE UPDATE ON public.model_calibration_config FOR EACH ROW EXECUTE FUNCTION public.calibration_touch_updated_at();
INSERT INTO public.model_calibration_config(id) VALUES(true);
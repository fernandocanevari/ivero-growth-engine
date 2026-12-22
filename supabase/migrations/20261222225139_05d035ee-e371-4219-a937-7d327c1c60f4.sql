CREATE TABLE public.diagnostic_model_test_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  run_date date NOT NULL,
  brand_name text NOT NULL,
  model text NOT NULL,
  run_index integer NOT NULL,
  finish_reason text,
  json_parsed boolean NOT NULL DEFAULT false,
  pillars_complete boolean NOT NULL DEFAULT false,
  clareza_score integer,
  autoridade_score integer,
  posicionamento_score integer,
  conversao_score integer,
  relevancia_score integer,
  overall_score integer,
  input_tokens integer,
  output_tokens integer,
  reasoning_tokens integer,
  cost_usd numeric NOT NULL DEFAULT 0,
  duration_ms integer NOT NULL DEFAULT 0,
  status text NOT NULL,
  error_message text,
  raw_content text NOT NULL DEFAULT ''
);
GRANT SELECT ON public.diagnostic_model_test_runs TO authenticated;
GRANT ALL ON public.diagnostic_model_test_runs TO service_role;
ALTER TABLE public.diagnostic_model_test_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY diagnostic_model_test_runs_admin_read ON public.diagnostic_model_test_runs
  FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));
CREATE INDEX diagnostic_model_test_runs_run_date_idx
  ON public.diagnostic_model_test_runs (run_date);
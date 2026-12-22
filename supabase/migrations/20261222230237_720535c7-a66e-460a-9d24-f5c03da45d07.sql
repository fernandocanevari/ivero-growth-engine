REVOKE ALL ON public.diagnostic_model_test_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.diagnostic_model_test_runs TO authenticated;
GRANT ALL ON public.diagnostic_model_test_runs TO service_role;
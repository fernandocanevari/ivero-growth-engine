REVOKE ALL ON public.model_calibration_runs, public.model_calibration_config FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.model_calibration_runs TO authenticated;
GRANT SELECT, UPDATE ON public.model_calibration_config TO authenticated;
GRANT ALL ON public.model_calibration_runs, public.model_calibration_config TO service_role;
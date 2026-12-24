ALTER TABLE public.analysis_history ADD COLUMN method text;
ALTER TABLE public.audit_reports ADD COLUMN method text, ADD COLUMN site_read jsonb;
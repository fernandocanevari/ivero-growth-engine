ALTER TABLE public.diagnostic_model_test_runs
ADD COLUMN site_key text,
ADD COLUMN site_origin text,
ADD COLUMN site_read_status text,
ADD COLUMN site_read_rule text,
ADD COLUMN site_pages_read integer,
ADD COLUMN site_home_words integer,
ADD COLUMN site_total_words integer,
ADD COLUMN site_content_hash text,
ADD COLUMN site_credits_estimated integer,
ADD COLUMN site_cached boolean;
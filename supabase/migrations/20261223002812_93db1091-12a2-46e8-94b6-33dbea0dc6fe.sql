CREATE TABLE public.site_reads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  normalized_origin text NOT NULL,
  status text NOT NULL,
  rule text NOT NULL,
  rule_version text NOT NULL,
  home_words integer NOT NULL DEFAULT 0,
  total_words integer NOT NULL DEFAULT 0,
  content_hash text NOT NULL,
  pages jsonb NOT NULL DEFAULT '[]'::jsonb,
  credits_estimated integer NOT NULL DEFAULT 0,
  read_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.site_reads FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.site_reads TO authenticated;
GRANT ALL ON public.site_reads TO service_role;
ALTER TABLE public.site_reads ENABLE ROW LEVEL SECURITY;
CREATE POLICY site_reads_admin_read ON public.site_reads
  FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));
CREATE INDEX site_reads_normalized_origin_read_at_idx
  ON public.site_reads (normalized_origin, read_at DESC);
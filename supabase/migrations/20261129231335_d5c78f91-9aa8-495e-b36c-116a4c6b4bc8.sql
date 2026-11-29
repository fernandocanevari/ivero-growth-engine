CREATE OR REPLACE FUNCTION public.list_removed_agency_brands()
RETURNS TABLE (
  brand_id uuid, brand_name text, website text, sector text, plano text,
  removed_at timestamptz, upgrade_pendente_plano text, upgrade_pendente_diferenca numeric,
  upgrade_pendente_payment_id text, upgrade_pendente_invoice_url text,
  score integer, vitrine_terms integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT ab.brand_id, bs.brand_name, bs.website, bs.sector, ab.plano, ab.removed_at,
         ab.upgrade_pendente_plano, ab.upgrade_pendente_diferenca,
         ab.upgrade_pendente_payment_id, ab.upgrade_pendente_invoice_url,
         ar.overall_score AS score,
         (SELECT count(*)::integer FROM public.vitrine_queries vq
           WHERE vq.brand_id = ab.brand_id AND vq.ativo = true) AS vitrine_terms
  FROM public.agency_brands ab
  JOIN public.brand_settings bs ON bs.id = ab.brand_id
  LEFT JOIN LATERAL (
    SELECT a.overall_score FROM public.audit_reports a
    WHERE a.brand_id = ab.brand_id
    ORDER BY a.created_at DESC LIMIT 1
  ) ar ON true
  WHERE auth.uid() IS NOT NULL
    AND ab.agency_user_id = auth.uid()
    AND ab.status = 'removido'
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.account_type = 'agency')
  ORDER BY ab.removed_at DESC NULLS LAST
$$;

REVOKE ALL ON FUNCTION public.list_removed_agency_brands() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_removed_agency_brands() TO authenticated;
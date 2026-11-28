ALTER TABLE public.agency_brands
  ADD COLUMN IF NOT EXISTS upgrade_pendente_plano text,
  ADD COLUMN IF NOT EXISTS upgrade_pendente_diferenca numeric,
  ADD COLUMN IF NOT EXISTS upgrade_pendente_payment_id text,
  ADD COLUMN IF NOT EXISTS upgrade_pendente_invoice_url text,
  ADD COLUMN IF NOT EXISTS upgrade_pendente_em timestamptz,
  ADD COLUMN IF NOT EXISTS upgrade_ultimo_payment_id text;

CREATE OR REPLACE FUNCTION public.protect_agency_brand_billing()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.plano := NULL; NEW.plano_pretendido := NULL;
      NEW.upgrade_pendente_plano := NULL; NEW.upgrade_pendente_diferenca := NULL;
      NEW.upgrade_pendente_payment_id := NULL; NEW.upgrade_pendente_invoice_url := NULL;
      NEW.upgrade_pendente_em := NULL; NEW.upgrade_ultimo_payment_id := NULL;
    ELSIF NEW.plano IS DISTINCT FROM OLD.plano OR NEW.plano_pretendido IS DISTINCT FROM OLD.plano_pretendido THEN
      RAISE EXCEPTION 'plano da marca só pode ser alterado pelo faturamento';
    ELSIF NEW.upgrade_pendente_plano IS DISTINCT FROM OLD.upgrade_pendente_plano
       OR NEW.upgrade_pendente_diferenca IS DISTINCT FROM OLD.upgrade_pendente_diferenca
       OR NEW.upgrade_pendente_payment_id IS DISTINCT FROM OLD.upgrade_pendente_payment_id
       OR NEW.upgrade_pendente_invoice_url IS DISTINCT FROM OLD.upgrade_pendente_invoice_url
       OR NEW.upgrade_pendente_em IS DISTINCT FROM OLD.upgrade_pendente_em
       OR NEW.upgrade_ultimo_payment_id IS DISTINCT FROM OLD.upgrade_ultimo_payment_id THEN
      RAISE EXCEPTION 'pedido pendente da marca só pode ser alterado pelo faturamento';
    END IF;
  END IF;
  RETURN NEW;
END; $function$;

CREATE UNIQUE INDEX IF NOT EXISTS agency_brands_one_pending_per_agency
  ON public.agency_brands (agency_user_id)
  WHERE upgrade_pendente_em IS NOT NULL OR upgrade_pendente_payment_id IS NOT NULL;
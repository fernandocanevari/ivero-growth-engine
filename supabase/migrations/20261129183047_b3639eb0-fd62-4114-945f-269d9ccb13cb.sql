ALTER TABLE public.agency_brands
  ADD COLUMN IF NOT EXISTS saida_agendada_em date NULL,
  ADD COLUMN IF NOT EXISTS plano_agendado text NULL,
  ADD COLUMN IF NOT EXISTS plano_agendado_em date NULL;

CREATE OR REPLACE FUNCTION public.validate_agency_brand()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status NOT IN ('ativo','removido') THEN
    RAISE EXCEPTION 'status inválido em agency_brands';
  END IF;
  IF NEW.plano IS NOT NULL AND NEW.plano NOT IN ('presenca','influencia','autoridade') THEN
    RAISE EXCEPTION 'plano inválido em agency_brands';
  END IF;
  IF NEW.plano_pretendido IS NOT NULL AND NEW.plano_pretendido NOT IN ('presenca','influencia','autoridade') THEN
    RAISE EXCEPTION 'plano_pretendido inválido em agency_brands';
  END IF;
  IF NEW.plano_agendado IS NOT NULL AND NEW.plano_agendado NOT IN ('presenca','influencia','autoridade') THEN
    RAISE EXCEPTION 'plano_agendado inválido em agency_brands';
  END IF;
  IF NEW.status = 'removido' AND NEW.removed_at IS NULL THEN NEW.removed_at := now(); END IF;
  IF NEW.status = 'ativo' THEN NEW.removed_at := NULL; END IF;
  RETURN NEW;
END; $function$;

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
      NEW.saida_agendada_em := NULL; NEW.plano_agendado := NULL; NEW.plano_agendado_em := NULL;
    ELSIF NEW.plano IS DISTINCT FROM OLD.plano OR NEW.plano_pretendido IS DISTINCT FROM OLD.plano_pretendido THEN
      RAISE EXCEPTION 'plano da marca só pode ser alterado pelo faturamento';
    ELSIF NEW.upgrade_pendente_plano IS DISTINCT FROM OLD.upgrade_pendente_plano
       OR NEW.upgrade_pendente_diferenca IS DISTINCT FROM OLD.upgrade_pendente_diferenca
       OR NEW.upgrade_pendente_payment_id IS DISTINCT FROM OLD.upgrade_pendente_payment_id
       OR NEW.upgrade_pendente_invoice_url IS DISTINCT FROM OLD.upgrade_pendente_invoice_url
       OR NEW.upgrade_pendente_em IS DISTINCT FROM OLD.upgrade_pendente_em
       OR NEW.upgrade_ultimo_payment_id IS DISTINCT FROM OLD.upgrade_ultimo_payment_id THEN
      RAISE EXCEPTION 'pedido pendente da marca só pode ser alterado pelo faturamento';
    ELSIF NEW.status IS DISTINCT FROM OLD.status OR NEW.removed_at IS DISTINCT FROM OLD.removed_at THEN
      RAISE EXCEPTION 'status da marca só pode ser alterado pelo faturamento';
    ELSIF NEW.saida_agendada_em IS DISTINCT FROM OLD.saida_agendada_em
       OR NEW.plano_agendado IS DISTINCT FROM OLD.plano_agendado
       OR NEW.plano_agendado_em IS DISTINCT FROM OLD.plano_agendado_em THEN
      RAISE EXCEPTION 'agendamento da marca só pode ser alterado pelo faturamento';
    END IF;
  END IF;
  RETURN NEW;
END; $function$;
import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuthUserId } from "@/hooks/useAuthUserId";
import { invalidateBrandScope } from "@/lib/brand-scope";

export interface RemovedAgencyBrandRow {
  id: string;
  brand_name: string;
  website: string;
  sector: string;
  plano: string | null;
  removed_at: string | null;
  score: number | null;
  vitrineTerms: number;
  pendente: { plano: string | null; invoiceUrl: string | null; diferenca: number | null; paymentId?: string | null } | null;
}

type RpcRow = {
  brand_id: string; brand_name: string; website: string; sector: string;
  plano: string | null; removed_at: string | null;
  upgrade_pendente_plano: string | null; upgrade_pendente_diferenca: number | string | null;
  upgrade_pendente_payment_id: string | null; upgrade_pendente_invoice_url: string | null;
  score: number | string | null; vitrine_terms: number | null;
};

/** P79: marcas desativadas da agência (status "removido"), mais recente primeiro. */
export function useRemovedAgencyBrands() {
  const { userId } = useAuthUserId();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["agency-removed-brands", userId],
    enabled: !!userId,
    staleTime: 30 * 1000,
    queryFn: async (): Promise<RemovedAgencyBrandRow[]> => {
      // P81: leitura via RPC — as policies (has_brand_access) ocultam marcas "removido".
      const { data, error } = await supabase.rpc("list_removed_agency_brands");
      if (error) throw error;
      return ((data ?? []) as RpcRow[]).map((l) => ({
        id: l.brand_id,
        brand_name: l.brand_name,
        website: l.website,
        sector: l.sector,
        plano: l.plano,
        removed_at: l.removed_at,
        score: l.score == null ? null : Number(l.score),
        vitrineTerms: l.vitrine_terms ?? 0,
        pendente: l.upgrade_pendente_payment_id
          ? { plano: l.upgrade_pendente_plano, invoiceUrl: l.upgrade_pendente_invoice_url, diferenca: l.upgrade_pendente_diferenca == null ? null : Number(l.upgrade_pendente_diferenca), paymentId: l.upgrade_pendente_payment_id }
          : null,
      }));
    },
  });

  // Marca que saiu da lista (pagamento confirmado → "ativo"): recarrega carteira e escopo.
  const prev = useRef<string[] | null>(null);
  useEffect(() => {
    if (!query.data) return;
    const ids = query.data.map((r) => r.id);
    if (prev.current && prev.current.some((id) => !ids.includes(id))) {
      qc.invalidateQueries({ queryKey: ["agency-brands"] });
      invalidateBrandScope();
    }
    prev.current = ids;
  }, [query.data, qc]);

  return query;
}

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
  pendente: { plano: string | null; invoiceUrl: string | null; diferenca: number | null } | null;
}

type Link = {
  brand_id: string; plano: string | null; removed_at: string | null;
  upgrade_pendente_plano: string | null; upgrade_pendente_diferenca: number | string | null;
  upgrade_pendente_payment_id: string | null; upgrade_pendente_invoice_url: string | null;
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
      const { data: links, error } = await supabase
        .from("agency_brands")
        .select("brand_id, plano, removed_at, upgrade_pendente_plano, upgrade_pendente_diferenca, upgrade_pendente_payment_id, upgrade_pendente_invoice_url")
        .eq("agency_user_id", userId!)
        .eq("status", "removido")
        .order("removed_at", { ascending: false });
      if (error) throw error;
      const list = (links ?? []) as Link[];
      const ids = list.map((l) => l.brand_id);
      if (ids.length === 0) return [];
      const [brandsRes, auditsRes, vitrineRes] = await Promise.all([
        supabase.from("brand_settings").select("id, brand_name, website, sector").in("id", ids),
        supabase.from("audit_reports").select("brand_id, overall_score, created_at").in("brand_id", ids).order("created_at", { ascending: false }),
        supabase.from("vitrine_queries").select("brand_id").in("brand_id", ids).eq("ativo", true),
      ]);
      if (brandsRes.error) throw brandsRes.error;
      const scores = new Map<string, number>();
      for (const a of (auditsRes.data ?? []) as { brand_id: string; overall_score: number }[]) {
        if (!scores.has(a.brand_id)) scores.set(a.brand_id, a.overall_score);
      }
      const terms = new Map<string, number>();
      for (const v of (vitrineRes.data ?? []) as { brand_id: string }[]) terms.set(v.brand_id, (terms.get(v.brand_id) ?? 0) + 1);
      const byId = new Map((brandsRes.data ?? []).map((b) => [b.id as string, b]));
      return list
        .filter((l) => byId.has(l.brand_id))
        .map((l) => {
          const b = byId.get(l.brand_id)!;
          return {
            id: l.brand_id,
            brand_name: b.brand_name as string,
            website: b.website as string,
            sector: b.sector as string,
            plano: l.plano,
            removed_at: l.removed_at,
            score: scores.get(l.brand_id) ?? null,
            vitrineTerms: terms.get(l.brand_id) ?? 0,
            pendente: l.upgrade_pendente_payment_id
              ? { plano: l.upgrade_pendente_plano, invoiceUrl: l.upgrade_pendente_invoice_url, diferenca: l.upgrade_pendente_diferenca == null ? null : Number(l.upgrade_pendente_diferenca) }
              : null,
          };
        });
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

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { normalizeName } from "@/components/dashboard/dominancia/dominance-model";
import type { Competitor } from "./useCompetitors";

export type CompetitorChange = { kind: "added"; id: string } | { kind: "reactivated"; id: string } | { kind: "removed"; row: Competitor };
export type CompetitorActionResult = CompetitorChange | { kind: "exists" | "limit" };

export function useCompetitorActions(brandId: string | null | undefined) {
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const refresh = () => client.invalidateQueries({ queryKey: ["competitors", brandId] });
  const run = async <T,>(action: () => Promise<T>): Promise<T> => {
    setPending(true);
    try { return await action(); }
    finally { setPending(false); }
  };

  const add = (name: string, limit: number | null): Promise<CompetitorActionResult> => run(async () => {
    if (!brandId) throw new Error("Missing brand ID");
    const { data, error } = await supabase.from("competitors")
      .select("id, nome, url, sugerido_por_ia, aprovado_pelo_usuario, created_at").eq("brand_id", brandId);
    if (error) throw error;
    const rows = data ?? [];
    const normalized = normalizeName(name);
    if (rows.some(row => row.aprovado_pelo_usuario && normalizeName(row.nome) === normalized)) {
      await refresh();
      return { kind: "exists" };
    }
    if (limit !== null && rows.filter(row => row.aprovado_pelo_usuario).length >= limit) return { kind: "limit" };
    const existing = rows.find(row => !row.aprovado_pelo_usuario && normalizeName(row.nome) === normalized);
    if (existing) {
      const { error: updateError } = await supabase.from("competitors").update({ aprovado_pelo_usuario: true }).eq("id", existing.id);
      if (updateError) throw updateError;
      await refresh();
      return { kind: "reactivated", id: existing.id };
    }
    const { data: inserted, error: insertError } = await supabase.from("competitors")
      .insert({ brand_id: brandId, nome: name, sugerido_por_ia: false, aprovado_pelo_usuario: true }).select("id").single();
    if (insertError) throw insertError;
    await refresh();
    return { kind: "added", id: inserted.id };
  });

  const remove = (row: Competitor): Promise<CompetitorChange> => run(async () => {
    const { error } = await supabase.from("competitors").delete().eq("id", row.id);
    if (error) throw error;
    await refresh();
    return { kind: "removed", row };
  });

  const undo = (result: CompetitorChange): Promise<void> => run(async () => {
    const response = result.kind === "added"
      ? await supabase.from("competitors").delete().eq("id", result.id)
      : result.kind === "reactivated"
        ? await supabase.from("competitors").update({ aprovado_pelo_usuario: false }).eq("id", result.id)
        : await supabase.from("competitors").insert({ ...result.row, aprovado_pelo_usuario: true });
    if (response.error) throw response.error;
    await refresh();
  });

  return { add, remove, undo, pending };
}
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { normalizeName } from "@/components/dashboard/dominancia/dominance-model";
import type { Competitor } from "./useCompetitors";

export type CompetitorChange = { kind: "added"; id: string } | { kind: "reactivated"; id: string } | { kind: "removed"; row: Competitor };
export type CompetitorActionResult = CompetitorChange | { kind: "exists" | "limit" };
export type CompetitorApplyResult = { kind: "applied"; added: string[]; removed: string[]; finalCount: number } | { kind: "limit" };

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

  const apply = (changes: { add: string[]; remove: string[] }, limit: number | null): Promise<CompetitorApplyResult> => run(async () => {
    if (!brandId) throw new Error("Missing brand ID");
    const { data, error } = await supabase.from("competitors")
      .select("id, nome, url, sugerido_por_ia, aprovado_pelo_usuario, created_at").eq("brand_id", brandId);
    if (error) {
      await refresh().catch(() => undefined);
      throw error;
    }
    const rows = (data ?? []) as Competitor[];
    const approved = rows.filter(row => row.aprovado_pelo_usuario);
    const unique = (names: string[]) => {
      const seen = new Set<string>();
      return names.filter(name => {
        const normalized = normalizeName(name);
        if (!normalized || seen.has(normalized)) return false;
        seen.add(normalized);
        return true;
      });
    };
    const removeNames = unique(changes.remove);
    const removeNorms = new Set(removeNames.map(normalizeName));
    const deleteRows = approved.filter(row => removeNorms.has(normalizeName(row.nome)));
    const approvedNorms = new Set(approved.map(row => normalizeName(row.nome)));
    const addNames = unique(changes.add).filter(name => !approvedNorms.has(normalizeName(name)));
    const addNorms = new Set(addNames.map(normalizeName));
    const reactivateRows = rows.filter(row => !row.aprovado_pelo_usuario && addNorms.has(normalizeName(row.nome)));
    const reactivateNorms = new Set(reactivateRows.map(row => normalizeName(row.nome)));
    const insertNames = addNames.filter(name => !reactivateNorms.has(normalizeName(name)));
    const finalCount = approved.length - deleteRows.length + addNames.length;
    if (limit !== null && finalCount > limit) return { kind: "limit" };
    try {
      if (deleteRows.length > 0) {
        const { error: deleteError } = await supabase.from("competitors").delete().in("id", deleteRows.map(row => row.id));
        if (deleteError) throw deleteError;
      }
      if (reactivateRows.length > 0) {
        const { error: updateError } = await supabase.from("competitors").update({ aprovado_pelo_usuario: true }).in("id", reactivateRows.map(row => row.id));
        if (updateError) throw updateError;
      }
      if (insertNames.length > 0) {
        const { error: insertError } = await supabase.from("competitors").insert(insertNames.map(nome => ({ brand_id: brandId, nome, sugerido_por_ia: false, aprovado_pelo_usuario: true })));
        if (insertError) throw insertError;
      }
    } catch (writeError) {
      await refresh().catch(() => undefined);
      throw writeError;
    }
    await refresh();
    const removed = unique(deleteRows.map(row => row.nome));
    const added = addNames.map(name => reactivateRows.find(row => normalizeName(row.nome) === normalizeName(name))?.nome ?? name);
    return { kind: "applied", added, removed, finalCount };
  });

  return { add, remove, apply, pending };
}
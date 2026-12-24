import { triggerActionPlanGeneration } from "@/lib/action-plan-trigger";
import { supabase } from "@/integrations/supabase/client";
import { buildAnalysisHistoryRow } from "@/lib/diagnostic-engine";
import { getBrandScope, applyBrandFilter, brandWriteFields } from "@/lib/brand-scope";

/**
 * Sinal único de "esse cliente já tem diagnóstico".
 *
 * Usado para pular a etapa "Seu diagnóstico personalizado" do onboarding
 * (caminho 1 — quem já viu a revelação no /preview) e para não rodar
 * simulate-ai de novo. Se o snapshot só existe em sessionStorage, ele é
 * adotado (gravado em audit_reports) para o dashboard também reconhecer.
 */
export interface ExistingDiagnostic {
  overallScore: number;
  pillarDetails: unknown[];
}

const SESSION_KEY = "ivero:lastDiagnostic";
const ADOPTED_KEY = "ivero:audit_adopted";

/**
 * Lê o snapshot da aba. Quando `currentUserId` é informado e o snapshot foi
 * gravado por OUTRO usuário (`ownerUserId`), ele é descartado — evita que o
 * diagnóstico do cliente A vaze para o cliente B na mesma aba.
 * Snapshots anônimos (vindos do /preview, sem dono) continuam válidos.
 */
export function readSessionSnapshot(currentUserId?: string | null): Record<string, unknown> | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    const payload = raw ? JSON.parse(raw) : null;
    if (payload && typeof payload.geoScore === "number" && payload.geoScore > 0) {
      const owner = typeof payload.ownerUserId === "string" ? payload.ownerUserId : null;
      if (currentUserId && owner && owner !== currentUserId) {
        clearSessionSnapshot();
        return null;
      }
      return payload as Record<string, unknown>;
    }
  } catch {
    /* storage indisponível ou corrompido */
  }
  return null;
}

export function clearSessionSnapshot() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(ADOPTED_KEY);
  } catch {
    /* ignora */
  }
}

/** Existe um diagnóstico válido na aba atual (vindo do /preview)? */
export function hasSessionDiagnostic(currentUserId?: string | null): boolean {
  return readSessionSnapshot(currentUserId) !== null;
}

export type AdoptResult =
  | { status: "adopted" }
  | { status: "already" }
  | { status: "nothing" }
  | { status: "failed"; message: string };

/**
 * Persiste o snapshot do /preview em audit_reports. Chamada no primeiro
 * momento autenticado confiável (signup / pós-login) e novamente ao entrar no
 * dashboard, como rede de segurança. Idempotente.
 */
export async function adoptPreviewSnapshot(userId: string): Promise<AdoptResult> {
  const payload = readSessionSnapshot();
  if (!payload) return { status: "nothing" };

  try {
    if (sessionStorage.getItem(ADOPTED_KEY) === "1") return { status: "already" };
  } catch {
    /* ignora */
  }

  const scope = await getBrandScope();
  const { count, error: countError } = await applyBrandFilter(
    supabase.from("audit_reports").select("id", { count: "exact", head: true }).eq("user_id", userId),
    scope,
  );
  if (countError) return { status: "failed", message: countError.message };
  if ((count ?? 0) > 0) {
    markAdopted();
    return { status: "already" };
  }

  const { data: adoptedRow, error } = await supabase.from("audit_reports").insert({
    user_id: userId,
    ...brandWriteFields(scope),
    source: "preview",
    site_url: (payload.siteUrl as string) ?? "",
    method: (payload.method as string | null) ?? null,
    site_read: payload.site_read ?? null,
    overall_score: payload.geoScore as number,
    status_label: "",
    radar_data: payload.radar ?? [],
    pillar_details: payload.pillarDetails ?? [],
    keyword_cloud: payload.keyword_cloud ?? [],
    ai_engines: payload.aiEngines ?? [],
  } as never).select("id").maybeSingle();

  if (error) {
    console.error("[existing-diagnostic] adoção falhou:", error.message);
    return { status: "failed", message: error.message };
  }
  triggerActionPlanGeneration((adoptedRow as { id?: string } | null)?.id, scope?.brandId ?? null);

  // O diagnóstico do /preview é o marco zero da história do cliente: precisa
  // entrar TAMBÉM na série de evolução, senão a aba Evolução mostra menos
  // pontos que as abas Score e Histórico. `source: "preview"` mantém o
  // intervalo de 30 dias da reanálise intacto.
  await mirrorAdoptedSnapshotToHistory(userId, payload);

  markAdopted();
  return { status: "adopted" };
}

/**
 * Espelha o snapshot adotado em `analysis_history` (série do gráfico de
 * evolução). Idempotente por consequência: só é chamado dentro da adoção, que
 * já roda uma única vez por conta. Falha aqui não invalida a adoção — o
 * relatório principal já está salvo.
 */
async function mirrorAdoptedSnapshotToHistory(
  userId: string,
  payload: Record<string, unknown>,
) {
  try {
    const scope = await getBrandScope();
    const { count } = await applyBrandFilter(
      supabase.from("analysis_history").select("id", { count: "exact", head: true }).eq("user_id", userId),
      scope,
    );
    if ((count ?? 0) > 0) return;

    const radar = Array.isArray(payload.radar)
      ? (payload.radar as Array<{ subject: string; value: number }>)
      : [];

    const { error } = await supabase.from("analysis_history").insert(
      {
        ...buildAnalysisHistoryRow({
        userId,
        source: "preview",
        method: (payload.method as string | null) ?? null,
        overallScore: payload.geoScore as number,
        radar,
        keywordCloud: payload.keyword_cloud,
        modelsOk: Array.isArray(payload.models_ok) ? (payload.models_ok as string[]) : [],
        }),
        ...brandWriteFields(scope),
      } as never,
    );
    if (error) {
      console.warn("[existing-diagnostic] espelho em analysis_history falhou:", error.message);
    }
  } catch (e) {
    console.warn("[existing-diagnostic] espelho em analysis_history falhou:", e);
  }
}

function markAdopted() {
  try {
    sessionStorage.setItem(ADOPTED_KEY, "1");
  } catch {
    /* ignora */
  }
}

export async function resolveExistingDiagnostic(
  userId: string,
): Promise<ExistingDiagnostic | null> {
  const scope = await getBrandScope();
  const { data: lastAudit } = await applyBrandFilter(
    supabase.from("audit_reports").select("overall_score, pillar_details").eq("user_id", userId),
    scope,
  )
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const audit = lastAudit as { overall_score?: number; pillar_details?: unknown } | null;
  if (audit && typeof audit.overall_score === "number" && audit.overall_score > 0) {
    return {
      overallScore: audit.overall_score,
      pillarDetails: Array.isArray(audit.pillar_details) ? audit.pillar_details : [],
    };
  }

  const payload = readSessionSnapshot();
  if (!payload) return null;

  // Adoção: grava o snapshot do preview para o histórico e o card do Painel
  // enxergarem o mesmo diagnóstico que o cliente acabou de ver.
  await adoptPreviewSnapshot(userId);

  return {
    overallScore: payload.geoScore as number,
    pillarDetails: Array.isArray(payload.pillarDetails) ? (payload.pillarDetails as unknown[]) : [],
  };
}

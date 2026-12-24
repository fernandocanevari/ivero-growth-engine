import { triggerActionPlanGeneration } from "@/lib/action-plan-trigger";
import { getBrandScope, brandWriteFields } from "@/lib/brand-scope";
/**
 * Diagnostic engine — motor compartilhado do Diagnóstico de Influência em IA.
 *
 * Extraído do PreviewPage para que os dois caminhos de entrada rodem
 * EXATAMENTE a mesma análise:
 *   - Caminho 1: visitante roda no /preview (antes do cadastro)
 *   - Caminho 2: cadastro direto → etapa 3 do onboarding
 *
 * A lógica da edge function `simulate-ai` NÃO é alterada aqui: este módulo
 * apenas invoca (mode: "diagnostico"), agrega os resultados por pilar e
 * monta o payload de exibição/persistência.
 */
import type React from "react";
import { Eye, ShieldCheck, Target, Rocket, Compass } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { buildPerceptionSnapshot } from "@/lib/perception-tags";
import { friendlyEvidence, pillarStatus } from "@/lib/diagnostic-copy";

export interface PillarCriterion {
  nome: string;
  score: number;
  peso: number;
  justificativa?: string;
  consenso?: { agree: number; total: number };
}

export interface PillarAnalysis {
  name: string;
  mentions: number;
  score: number;
  radarValue: number;
  hasData: boolean;
  criterios: PillarCriterion[];
  aiDetails: { model: string; mentioned: boolean; score: number; justificativa: string }[];
}

export interface AIEngineResult {
  name: string;
  found: boolean;
  error?: boolean;
  errorMessage?: string;
}

export interface RadarPoint {
  subject: string;
  value: number;
  fullMark: number;
}

export interface DiagnosticSiteRead {
  status: string;
  rule: string;
  rule_version: string;
  pages: Array<{ url: string; kind: string; words: number }>;
  home_words: number;
  total_words: number;
  content_hash: string;
  read_at: string;
  credits_estimated: number;
  cached: boolean;
}

export function siteUnreadableMessage(status?: string): string {
  if (status === "busy") return "O leitor de sites está ocupado agora. Tente de novo em alguns minutos.";
  if (status === "insufficient") return "Abri o seu site, mas encontrei pouco texto para ler. Se o conteúdo carrega só depois de um clique ou de um login, me conte e a gente resolve junto.";
  return "Não consegui abrir o endereço do seu site. Confira se ele está certinho em Perfil da marca e tente de novo.";
}

export interface DiagnosticSuccess {
  ok: true;
  method?: string | null;
  siteRead?: DiagnosticSiteRead | null;
  overallScore: number;
  radar: RadarPoint[];
  pillarDetails: ReturnType<typeof buildPillarDetails>;
  keywordCloud: unknown[];
  modelsOk: string[];
  engines: AIEngineResult[];
  partialFailures: number;
  totalModels: number;
}

export interface DiagnosticFailure {
  ok: false;
  reason?: "site_unreadable";
  siteStatus?: string;
  failureSummary: Array<{ model: string; errorMessage: string }>;
}

export type DiagnosticResult = DiagnosticSuccess | DiagnosticFailure;

export const PILLAR_KEYS: { key: string; name: string }[] = [
  { key: "clareza", name: "Clareza" },
  { key: "autoridade", name: "Autoridade" },
  { key: "conversao", name: "Conversão" },
  { key: "posicionamento", name: "Posicionamento" },
  { key: "relevancia", name: "Relevância" },
];

export const defaultAiEngines: AIEngineResult[] = [
  { name: "ChatGPT", found: false },
  { name: "Gemini", found: false },
];

export function extractBrandFromUrl(url: string): string {
  try {
    let clean = url.replace(/^https?:\/\//, "").replace(/^www\./, "");
    clean = clean.split("/")[0].split(".")[0];
    return clean || "marca";
  } catch {
    return "marca";
  }
}

/* ── Build dynamic pillar details from analysis ── */
export function buildPillarDetails(pillarResults: PillarAnalysis[]) {
  const pillarConfig: Record<string, { icon: React.ElementType; recGood: string; recBad: string }> = {
    Clareza: { icon: Eye, recGood: "Seu texto já explica bem o que você faz e para quem. Mantenha isso na página inicial e nas páginas de serviços.", recBad: "Diga logo no início da página inicial o que você faz, para quem e onde atende, em frases simples." },
    Autoridade: { icon: ShieldCheck, recGood: "Mantenha as provas visíveis e atualizadas: números, prêmios, certificações e depoimentos.", recBad: "Reúna num lugar visível do site os seus números, prêmios, certificações e depoimentos de clientes." },
    Conversão: { icon: Target, recGood: "Seus caminhos de contato estão claros. Mantenha telefone, WhatsApp ou formulário perto do que você oferece.", recBad: "Deixe claro o próximo passo: telefone, WhatsApp ou formulário visíveis nas páginas em que você explica o que oferece." },
    Posicionamento: { icon: Rocket, recGood: "Você já se diferencia no texto. Continue mostrando o que só você faz.", recBad: "Escreva o que torna a sua empresa diferente das outras: para quem você é a melhor escolha e por quê." },
    Relevância: { icon: Compass, recGood: "Seu texto já fala das necessidades do seu público. Continue cobrindo as perguntas que seus clientes fazem.", recBad: "Escreva sobre as dúvidas reais dos seus clientes e use as palavras que eles usam para procurar você." },
  };

  return pillarResults.map((p) => {
    const config = pillarConfig[p.name];
    if (!config) return null;

    // Sem nenhum modelo válido neste pilar: nada de score, banda ou diagnóstico inventado.
    if (!p.hasData) {
      return {
        name: p.name,
        score: null as number | null,
        hasData: false,
        icon: config.icon,
        color: "muted",
        status: "Sem dados" as const,
        summary: "Nenhum modelo de IA retornou avaliação para este pilar nesta análise.",
        criterios: [] as PillarCriterion[],
        strengths: [] as string[],
        weaknesses: undefined,
        recommendation: "Repita a análise para obter a leitura deste pilar.",
      };
    }

    const status = pillarStatus(p.radarValue);
    const summary = p.radarValue >= 70 ? "Este ponto do seu site está bem resolvido." : p.radarValue >= 40 ? "Este ponto está parcialmente resolvido: há espaço para melhorar." : "Este ponto está pouco claro no texto do seu site.";
    const recommendation = p.radarValue >= 60 ? config.recGood : config.recBad;

    return {
      name: p.name,
      score: p.radarValue as number | null,
      hasData: true,
      icon: config.icon,
      color: p.radarValue >= 70 ? "emerald" : p.radarValue >= 40 ? "amber" : "red",
      status,
      summary,
      criterios: p.criterios,
      strengths: p.criterios.filter(c => c.score >= 70).map(c => friendlyEvidence(c.justificativa)).filter(Boolean),
      weaknesses: p.criterios.filter(c => c.score < 50).map(c => friendlyEvidence(c.justificativa)).filter(Boolean),
      recommendation,
    };
  }).filter(Boolean);
}

/**
 * Roda o diagnóstico completo (1 chamada por modelo via simulate-ai, mode
 * "diagnostico") e agrega os resultados. Nenhum score é fabricado: sem
 * resposta utilizável retorna `ok: false`.
 */
export async function runDiagnostic(brandName: string, siteUrl: string): Promise<DiagnosticResult> {
  const body = {
    prompt: `Avalie a marca "${brandName}" com base nas informações públicas disponíveis sobre seu site e presença digital.`,
    brandName,
    siteUrl,
    mode: "diagnostico",
  };

  const callSimulateAi = async () => {
    const first = await supabase.functions.invoke("simulate-ai", { body });
    // Retry automático 1x apenas para falha de transporte/timeout (sem payload utilizável).
    if (first.error || !first.data?.results) {
      console.warn("simulate-ai transport failure, retrying once in 2s:", first.error);
      await new Promise((r) => setTimeout(r, 2000));
      return await supabase.functions.invoke("simulate-ai", { body });
    }
    return first;
  };

  try {
    const { data, error } = await callSimulateAi();

    if (error || !data?.results) {
      console.error("Diagnostico call failed:", error);
      return {
        ok: false,
        failureSummary: [
          { model: "simulate-ai", errorMessage: error?.message || "Sem resposta da análise (timeout ou indisponibilidade)." },
        ],
      };
    }

    if (data.siteUnreadable === true) {
      return { ok: false, reason: "site_unreadable", siteStatus: data.siteRead?.status, failureSummary: [] };
    }

    if (data.allModelsFailed) {
      return { ok: false, failureSummary: Array.isArray(data.errorSummary) ? data.errorSummary : [] };
    }

    const modelResults: any[] = data.results;
    const partialFailures = modelResults.filter((r: any) => r?.error === true).length;

    // Base de modelos que realmente responderam. Modelos com error: true são
    // excluídos da média e a lista é persistida para que deltas comparem
    // análises com a mesma base de modelos.
    const modelsOk: string[] = modelResults
      .filter((r: any) => !r?.error)
      .map((r: any) => String(r?.model ?? ""))
      .filter(Boolean)
      .sort();

    const results: PillarAnalysis[] = PILLAR_KEYS.map(({ key, name }) => {
      const aiDetails = modelResults.map((r) => {
        const pillar = r.pillars?.[key];
        const score = !r.error && typeof pillar?.score === "number" ? pillar.score : 0;
        const justificativa = pillar?.justificativa || (r.errorMessage ?? "");
        return { model: r.model, mentioned: !r.error && score >= 50, score, justificativa };
      });

      const validScores = modelResults
        .filter((m) => !m.error && typeof m.pillars?.[key]?.score === "number")
        .map((m) => m.pillars[key].score as number);
      const hasData = validScores.length > 0;
      const avgScore = hasData
        ? Math.round(validScores.reduce((s, v) => s + v, 0) / validScores.length)
        : 0;

      const mentions = aiDetails.filter((a) => a.mentioned).length;

      const validModelPillars = modelResults
        .filter((m) => !m.error && Array.isArray(m.pillars?.[key]?.criterios))
        .map((m) => m.pillars[key].criterios as Array<{ nome: string; score: number; peso: number; justificativa?: string }>);

      const criterios: PillarCriterion[] = [];
      if (validModelPillars.length > 0) {
        const numCriterios = Math.min(3, ...validModelPillars.map((arr) => arr.length));
        for (let i = 0; i < numCriterios; i++) {
          const ref = validModelPillars.find((arr) => arr[i])?.[i];
          if (!ref) continue;
          const scores = validModelPillars.map((arr) => arr[i]?.score).filter((s) => typeof s === "number");
          const avg = scores.length ? Math.round(scores.reduce((s, v) => s + v, 0) / scores.length) : 0;
          const CONVERGENCE_TOLERANCE = 15;
          const agree = scores.filter((s) => Math.abs(s - avg) <= CONVERGENCE_TOLERANCE).length;
          const consenso = { agree, total: scores.length };
          const justificativas = validModelPillars
            .map((arr) => arr[i]?.justificativa)
            .filter((j): j is string => typeof j === "string" && j.trim().length > 0);
          const justificativa = justificativas.sort((a, b) => b.length - a.length)[0];
          criterios.push({ nome: ref.nome, score: avg, peso: ref.peso, justificativa, consenso });
        }
      }

      return { name, mentions, score: avgScore, radarValue: avgScore, hasData, criterios, aiDetails };
    });

    // Score geral = média apenas dos pilares que realmente têm dado de modelo.
    const scoredPillars = results.filter((r) => r.hasData);
    if (scoredPillars.length === 0) {
      return {
        ok: false,
        failureSummary: modelResults
          .filter((r: any) => r?.error)
          .map((r: any) => ({ model: r.model, errorMessage: r.errorMessage || "Resposta incompleta." })),
      };
    }

    const overallScore = Math.round(
      scoredPillars.reduce((sum, r) => sum + r.radarValue, 0) / scoredPillars.length
    );

    // Radar mostra apenas pilares com leitura real (0 seria uma afirmação falsa).
    const radar: RadarPoint[] = scoredPillars.map((r) => ({ subject: r.name, value: r.radarValue, fullMark: 100 }));
    const pillarDetails = buildPillarDetails(results);
    const keywordCloud = Array.isArray(data.keyword_cloud) ? data.keyword_cloud : [];

    const engines: AIEngineResult[] = modelResults.map((r) => {
      if (r.error) {
        return { name: r.model, found: false, error: true, errorMessage: r.errorMessage };
      }
      const scores = PILLAR_KEYS
        .map((p) => r.pillars?.[p.key]?.score)
        .filter((s: unknown): s is number => typeof s === "number");
      const avg = scores.length ? scores.reduce((s, v) => s + v, 0) / scores.length : 0;
      return { name: r.model, found: avg >= 50 };
    });

    return {
      ok: true,
      method: data.method ?? null,
      siteRead: data.siteRead ?? null,
      overallScore,
      radar,
      pillarDetails,
      keywordCloud,
      modelsOk,
      engines,
      partialFailures,
      totalModels: modelResults.length,
    };
  } catch (e) {
    console.error("Pillar analysis failed:", e);
    return {
      ok: false,
      failureSummary: [
        { model: "simulate-ai", errorMessage: e instanceof Error ? e.message : "Erro inesperado na análise." },
      ],
    };
  }
}

/** Score de um pilar no radar (null quando o pilar não teve leitura). */
export function pillarScore(radar: RadarPoint[], subject: string): number | null {
  const found = radar.find((r) => r.subject === subject);
  return found ? found.value : null;
}

/**
 * Persiste o diagnóstico exatamente como foi exibido ao cliente:
 * sessionStorage (leitura imediata no dashboard) + audit_reports (snapshot
 * navegável) + analysis_history (série do gráfico de evolução).
 */
export async function persistDiagnostic(opts: {
  userId: string;
  siteUrl: string;
  source: "preview" | "reanalise" | "onboarding";
  result: DiagnosticSuccess;
  writeAnalysisHistory?: boolean;
}) {
  const { userId, siteUrl, result } = opts;
  const source = opts.source === "onboarding" ? "preview" : opts.source;

  try {
    sessionStorage.setItem(
      "ivero:lastDiagnostic",
      JSON.stringify({
        ownerUserId: userId,
        siteUrl,
        method: result.method ?? null,
        site_read: result.siteRead ?? null,
        geoScore: result.overallScore,
        radar: result.radar,
        pillarDetails: result.pillarDetails,
        keyword_cloud: result.keywordCloud,
        models_ok: result.modelsOk,
        savedAt: new Date().toISOString(),
      })
    );
    sessionStorage.setItem("ivero:audit_adopted", "1");
  } catch {
    /* storage indisponível (modo privado) */
  }

  const scope = await getBrandScope();
  const { data: auditRow, error: auditError } = await supabase.from("audit_reports").insert({
    user_id: userId,
    ...brandWriteFields(scope),
    source,
    site_url: siteUrl,
    method: result.method ?? null,
    site_read: result.siteRead ?? null,
    overall_score: result.overallScore,
    status_label: "",
    radar_data: result.radar as never,
    pillar_details: result.pillarDetails as never,
    keyword_cloud: result.keywordCloud as never,
    ai_engines: [] as never,
  } as never).select("id").maybeSingle();
  if (auditError) console.warn("audit_reports insert failed:", auditError.message);
  else triggerActionPlanGeneration((auditRow as { id?: string } | null)?.id, scope?.brandId ?? null);

  if (opts.writeAnalysisHistory) {
    const { error: historyError } = await supabase
      .from("analysis_history")
      .insert({
        ...buildAnalysisHistoryRow({
          userId,
          source,
          overallScore: result.overallScore,
          radar: result.radar,
          keywordCloud: result.keywordCloud,
          modelsOk: result.modelsOk,
          method: result.method ?? null,
        }),
        ...brandWriteFields(scope),
      } as never);
    if (historyError) console.warn("analysis_history insert failed:", historyError.message);
  }
}

/**
 * Monta a linha de `analysis_history` (série do gráfico de evolução) a partir
 * do radar da análise. Usado tanto pela persistência normal quanto pela adoção
 * do snapshot do /preview — assim TODO diagnóstico entra na série, e o campo
 * `source` distingue o que veio do preview do que foi reanálise no painel
 * (é o `source` que preserva o intervalo de 30 dias da reanálise).
 */
export function buildAnalysisHistoryRow(opts: {
  userId: string;
  source: "preview" | "reanalise";
  overallScore: number;
  radar: Array<{ subject: string; value: number }>;
  keywordCloud?: unknown;
  modelsOk?: string[];
  method?: string | null;
}) {
  const radar = (opts.radar ?? []) as RadarPoint[];
  const clarity = pillarScore(radar, "Clareza") ?? 0;
  const authority = pillarScore(radar, "Autoridade") ?? 0;
  const conversion = pillarScore(radar, "Conversão") ?? 0;
  const positioning = pillarScore(radar, "Posicionamento") ?? 0;
  const experience = pillarScore(radar, "Relevância") ?? 0;

  return {
    user_id: opts.userId,
    source: opts.source,
    method: opts.method ?? null,
    overall_score: opts.overallScore,
    clarity_score: clarity,
    authority_score: authority,
    conversion_score: conversion,
    positioning_score: positioning,
    experience_score: experience,
    perception_snapshot: buildPerceptionSnapshot({
      clarity,
      authority,
      conversion,
      positioning,
      experience,
    }),
    keyword_cloud: Array.isArray(opts.keywordCloud) ? opts.keywordCloud : [],
    models_ok: Array.isArray(opts.modelsOk) ? [...opts.modelsOk].sort() : [],
  };
}

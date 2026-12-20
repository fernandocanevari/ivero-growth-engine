import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { buildPrompt, runChatGpt, citationFrom, dedupeCitations, marcaCitada, isMarcaDoCliente, normalizeDomain, type QueryContext, type EngineResult } from "../_shared/vitrine-engines.ts";
import { buildLegacyPlainBody, buildLunaPlainBody, buildLunaSearchBody, extractUsage, calculateLunaCost } from "../_shared/chatgpt-luna.ts";

export const MODELS = ["gpt-4o-mini", "gpt-6-luna"] as const;
export const PATHS = ["plain", "search"] as const;
export type CalibrationConfig = { enabled: boolean; max_brands: number; max_questions_per_brand: number };
export function callCap(config: CalibrationConfig) {
  if (!Number.isInteger(config.max_brands) || !Number.isInteger(config.max_questions_per_brand)
    || config.max_brands < 1 || config.max_brands > 10 || config.max_questions_per_brand < 1 || config.max_questions_per_brand > 10) throw new Error("invalid_config");
  return config.enabled ? config.max_brands * config.max_questions_per_brand * MODELS.length * PATHS.length : 0;
}
export function calibrationDay(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
export function identity(day: string, query: string, path: string, model: string) { return `${day}:${query}:${path}:${model}`; }
export function isNeutralQuestion(ctx: QueryContext) {
  const question = ctx.pergunta.toLowerCase();
  return ![ctx.marcaNome, ctx.marcaDominio].some((value) => !!value?.trim() && question.includes(value.trim().toLowerCase()));
}

async function answer(ctx: QueryContext, path: typeof PATHS[number], model: typeof MODELS[number]) {
  if (!isNeutralQuestion(ctx)) throw new Error("question_contains_brand");
  let raw: any = {};
  let result: EngineResult;
  const start = Date.now();
  if (model === "gpt-4o-mini" && path === "search") {
    result = await runChatGpt(ctx, (data) => { raw = data; });
  } else {
    const request = path === "plain" ? (model === "gpt-4o-mini" ? buildLegacyPlainBody(ctx.pergunta) : buildLunaPlainBody(ctx.pergunta))
      : buildLunaSearchBody(buildPrompt(ctx, "chatgpt"), ctx.pais.toUpperCase(), ctx.regiao ?? undefined);
    const response = await fetch(`https://api.openai.com/v1/${path === "plain" ? "chat/completions" : "responses"}`, {
      method: "POST", headers: { Authorization: `Bearer ${Deno.env.get("key_Open_IA")}`, "Content-Type": "application/json" },
      body: JSON.stringify(request), signal: AbortSignal.timeout(45000),
    });
    raw = await response.json();
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${raw.error?.message ?? "provider_error"}`);
    const text = path === "plain" ? raw.choices?.[0]?.message?.content ?? "" : (raw.output ?? []).flatMap((item: any) => item.content ?? []).map((part: any) => part.text ?? "").join("\n").trim();
    const found = (raw.output ?? []).flatMap((item: any) => item.content ?? []).flatMap((part: any) => (part.annotations ?? []).flatMap((ann: any) => {
      const citation = ann.url ? citationFrom(ann.url, text, ann.title ?? null) : null; return citation ? [citation] : [];
    }));
    result = { engine: "chatgpt", status: text ? "ok" : "erro", resposta_texto: text,
      citations: dedupeCitations(found, ctx.pais, text), custo_usd: 0, duracao_ms: Date.now() - start, erro_msg: text ? null : "empty_answer" };
  }
  const usage = extractUsage(path, raw);
  return { brand_mentioned: marcaCitada(result, ctx),
    mention_position: result.citations.find((c) => isMarcaDoCliente(c.dominio, ctx))?.posicao ?? null,
    answer_text: result.resposta_texto, citations_count: result.citations.length,
    input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, reasoning_tokens: usage.reasoning_tokens,
    cost_usd: model === "gpt-6-luna" ? calculateLunaCost(usage) : path === "search" ? result.custo_usd : usage.input_tokens * 0.15 / 1e6 + usage.output_tokens * 0.6 / 1e6,
    duration_ms: result.duracao_ms, status: result.status === "ok" ? "ok" : "error", error: result.erro_msg };
}

export async function runCalibration(db: SupabaseClient<any>, now = new Date()) {
  const { data: config, error: configError } = await db.from("model_calibration_config").select("enabled,max_brands,max_questions_per_brand").eq("id", true).single();
  if (configError || !config) throw new Error("config_unavailable");
  const cap = callCap(config);
  if (!cap) return { enabled: false, calls: 0, cap: 0 };
  const { data: roles, error: roleError } = await db.from("user_roles").select("user_id").eq("role", "admin");
  if (roleError) throw new Error("admins_unavailable");
  const adminIds = (roles ?? []).map((r) => r.user_id);
  if (!adminIds.length) return { calls: 0, cap };
  const { data: brands, error: brandsError } = await db.from("brand_settings").select("id,user_id,brand_name,website,coverage_city,coverage_state,coverage_type").in("user_id", adminIds).order("id");
  if (brandsError) throw new Error("brands_unavailable");
  const day = calibrationDay(now);
  let calls = 0, skipped = 0, selectedBrands = 0;
  for (const brand of brands ?? []) {
    if (selectedBrands >= config.max_brands) break;
    const base = db.from("vitrine_queries").select("id,brand_id,pergunta,pais,idioma,regiao").eq("ativo", true).eq("user_id", brand.user_id);
    const { data: queries, error: queriesError } = await base.or(`brand_id.eq.${brand.id},brand_id.is.null`).order("id").limit(config.max_questions_per_brand);
    if (queriesError) throw new Error("queries_unavailable");
    if (!queries?.length) continue;
    selectedBrands++;
    for (const query of queries) {
      const ctx: QueryContext = { pergunta: query.pergunta, pais: query.pais || "BR", idioma: query.idioma || "pt-BR",
        regiao: query.regiao || (brand.coverage_type === "regional" && brand.coverage_city ? `${brand.coverage_city}/${brand.coverage_state ?? ""}`.replace(/\/$/, "") : null),
        marcaNome: brand.brand_name, marcaDominio: brand.website ? normalizeDomain(brand.website.startsWith("http") ? brand.website : `https://${brand.website}`) : null };
      for (const path of PATHS) for (const model of MODELS) {
        if (calls >= cap) break;
        // Atomic unique insert BEFORE provider call: concurrent/day retries cannot charge twice.
        const { data: claimed, error: claimError } = await db.from("model_calibration_runs").insert({ run_date: day, brand_id: brand.id, query_id: query.id, question_text: query.pergunta, path, model, status: "running" }).select("id").single();
        if (claimError?.code === "23505") { skipped++; continue; }
        if (claimError || !claimed) throw new Error("claim_failed");
        calls++;
        const start = Date.now();
        let patch;
        try { patch = await answer(ctx, path, model); }
        catch (error) { patch = { status: "error", error: (error instanceof Error ? error.message : "call_failed").slice(0, 500), duration_ms: Date.now() - start }; }
        const { error: saveError } = await db.from("model_calibration_runs").update(patch).eq("id", claimed.id);
        if (saveError) throw new Error("result_save_failed");
      }
    }
  }
  return { enabled: true, run_date: day, calls, skipped, cap, brands: selectedBrands };
}
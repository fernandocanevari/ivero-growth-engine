import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { buildPrompt, runChatGpt, citationFrom, dedupeCitations, type QueryContext, type EngineResult } from "../_shared/vitrine-engines.ts";
import { buildLegacyPlainBody, buildLunaPlainBody, buildLunaSearchBody, extractUsage, calculateLunaCost } from "../_shared/chatgpt-luna.ts";

export const MODELS = ["gpt-4o-mini", "gpt-6-luna"] as const;
export const PATHS = ["plain", "search"] as const;
export const MAX_QUESTIONS = 20;
export const MAX_DAILY_CALLS = MAX_QUESTIONS * MODELS.length * PATHS.length; // 80
export const MAX_PARALLEL = 4;
export const DEFAULT_TIME_BUDGET_MS = 100_000;
export type CalibrationConfig = { enabled: boolean; max_questions: number };
export type Task = { question_id: string; question_text: string; path: typeof PATHS[number]; model: typeof MODELS[number] };

export function callCap(config: CalibrationConfig, activeQuestions = MAX_QUESTIONS) {
  if (!Number.isInteger(config.max_questions) || config.max_questions < 1 || config.max_questions > MAX_QUESTIONS) throw new Error("invalid_config");
  return config.enabled ? Math.min(config.max_questions, activeQuestions, MAX_QUESTIONS) * MODELS.length * PATHS.length : 0;
}
export function calibrationDay(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
export function identity(day: string, question: string, path: string, model: string) { return `${day}:${question}:${path}:${model}`; }

export function buildTasks(questions: { id: string; question_text: string }[], maxQuestions: number): Task[] {
  return questions.slice(0, Math.min(maxQuestions, MAX_QUESTIONS)).flatMap((q) =>
    PATHS.flatMap((path) => MODELS.map((model) => ({ question_id: q.id, question_text: q.question_text, path, model }))));
}

/** Runs tasks in batches of at most `limit` at once; stops starting new batches when `keepGoing` returns false. */
export async function runInBatches<T>(items: T[], limit: number, fn: (item: T) => Promise<void>, keepGoing: () => boolean = () => true) {
  const size = Math.max(1, Math.min(limit, MAX_PARALLEL));
  let started = 0;
  for (let i = 0; i < items.length; i += size) {
    if (!keepGoing()) break;
    const batch = items.slice(i, i + size);
    started += batch.length;
    await Promise.all(batch.map((item) => fn(item).catch(() => undefined)));
  }
  return started;
}

function annotationUrls(raw: any): number {
  return (raw?.output ?? []).flatMap((item: any) => item.content ?? []).flatMap((part: any) => part.annotations ?? []).filter((ann: any) => !!ann.url).length;
}

export async function answer(task: Task) {
  const ctx: QueryContext = { pergunta: task.question_text, pais: "BR", idioma: "pt-BR" };
  let raw: any = {};
  let result: EngineResult;
  const start = Date.now();
  if (task.model === "gpt-4o-mini" && task.path === "search") {
    result = await runChatGpt(ctx, (data) => { raw = data; }, { model: "gpt-4o-mini" });
  } else {
    const request = task.path === "plain" ? (task.model === "gpt-4o-mini" ? buildLegacyPlainBody(ctx.pergunta) : buildLunaPlainBody(ctx.pergunta))
      : buildLunaSearchBody(buildPrompt(ctx, "chatgpt"), "BR");
    const response = await fetch(`https://api.openai.com/v1/${task.path === "plain" ? "chat/completions" : "responses"}`, {
      method: "POST", headers: { Authorization: `Bearer ${Deno.env.get("key_Open_IA")}`, "Content-Type": "application/json" },
      body: JSON.stringify(request), signal: AbortSignal.timeout(45000),
    });
    raw = await response.json();
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${raw.error?.message ?? "provider_error"}`);
    const text = task.path === "plain" ? raw.choices?.[0]?.message?.content ?? "" : (raw.output ?? []).flatMap((item: any) => item.content ?? []).map((part: any) => part.text ?? "").join("\n").trim();
    const found = (raw.output ?? []).flatMap((item: any) => item.content ?? []).flatMap((part: any) => (part.annotations ?? []).flatMap((ann: any) => {
      const citation = ann.url ? citationFrom(ann.url, text, ann.title ?? null) : null; return citation ? [citation] : [];
    }));
    result = { engine: "chatgpt", status: text ? "ok" : "erro", resposta_texto: text,
      citations: dedupeCitations(found, ctx.pais, text), custo_usd: 0, duracao_ms: Date.now() - start, erro_msg: text ? null : "empty_answer" };
  }
  const usage = extractUsage(task.path, raw);
  const cited = task.path === "search" ? result.citations.map((c) => c.dominio) : [];
  return {
    answer_text: result.resposta_texto, citations_count: cited.length, cited_domains: cited,
    cited_urls_count: task.path === "search" ? annotationUrls(raw) : 0,
    input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, reasoning_tokens: usage.reasoning_tokens,
    cost_usd: task.model === "gpt-6-luna" ? calculateLunaCost(usage) : task.path === "search" ? result.custo_usd : usage.input_tokens * 0.15 / 1e6 + usage.output_tokens * 0.6 / 1e6,
    duration_ms: result.duracao_ms, status: result.status === "ok" ? "ok" : "error", error: result.erro_msg,
  };
}

export async function runCalibration(db: SupabaseClient<any>, now = new Date(), options: { timeBudgetMs?: number; call?: (task: Task) => Promise<Record<string, unknown>> } = {}) {
  const startedAt = Date.now();
  const budget = options.timeBudgetMs ?? DEFAULT_TIME_BUDGET_MS;
  const call = options.call ?? answer;
  const { data: config, error: configError } = await db.from("model_calibration_config").select("enabled,max_questions").eq("id", true).single();
  if (configError || !config) throw new Error("config_unavailable");
  if (!config.enabled) return { enabled: false, done: 0, skipped: 0, remaining: 0, cap: 0 };
  const { data: questions, error: questionsError } = await db.from("model_calibration_questions").select("id,question_text,position").eq("active", true).order("position").limit(MAX_QUESTIONS);
  if (questionsError) throw new Error("questions_unavailable");
  const tasks = buildTasks(questions ?? [], config.max_questions);
  const cap = callCap(config, (questions ?? []).length);
  const day = calibrationDay(now);
  let done = 0, skipped = 0, capped = false, saveErrors = 0;
  await runInBatches(tasks, MAX_PARALLEL, async (task) => {
    // Claim BEFORE the provider call; the database enforces daily uniqueness, stale retry and the 80-call ceiling.
    const { data: claim, error: claimError } = await db.rpc("claim_model_calibration_run", {
      p_run_date: day, p_question_id: task.question_id, p_question_text: task.question_text, p_path: task.path, p_model: task.model,
    });
    if (claimError || !claim) throw new Error("claim_failed");
    if (claim.state === "capped") { capped = true; return; }
    if (claim.state !== "claimed") { skipped++; return; }
    done++;
    const start = Date.now();
    let patch;
    try { patch = await call(task); }
    catch (error) { patch = { status: "error", error: (error instanceof Error ? error.message : "call_failed").slice(0, 500), duration_ms: Date.now() - start }; }
    const { error: saveError } = await db.from("model_calibration_runs").update(patch).eq("id", claim.id);
    if (saveError) saveErrors++;
  }, () => !capped && Date.now() - startedAt < budget);
  const { data: rows, error: rowsError } = await db.from("model_calibration_runs").select("question_id,path,model,status").eq("run_date", day);
  if (rowsError) throw new Error("progress_unavailable");
  const finished = new Set((rows ?? []).filter((r: any) => r.status === "ok" || r.status === "error").map((r: any) => identity(day, r.question_id, r.path, r.model)));
  const remaining = tasks.filter((t) => !finished.has(identity(day, t.question_id, t.path, t.model))).length;
  return { enabled: true, run_date: day, done, skipped, remaining, cap, capped, save_errors: saveErrors };
}

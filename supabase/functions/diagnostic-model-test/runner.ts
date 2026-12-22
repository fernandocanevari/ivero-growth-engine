import { z } from "https://esm.sh/zod@3.23.8";

export const TEST_BRANDS = ["Uniodonto Centro Oeste Paulista"] as const;
export const TEST_MODELS = ["gpt-4o-mini", "gpt-6-luna"] as const;
export const PILLARS = ["clareza", "autoridade", "posicionamento", "conversao", "relevancia"] as const;
export const DAILY_CAP_USD = 0.10;

export type TestModel = typeof TEST_MODELS[number];
export type PillarKey = typeof PILLARS[number];
export type PillarScores = Record<PillarKey, number | null>;

// Temporary P177-t copy. The drift test compares this verbatim with simulate-ai.
export const DIAGNOSTICO_SYSTEM_PROMPT = `RADAR ESTRATÉGICO IVERO — avalie se o site tem sinais para ser recomendado por uma IA.

Avalie 5 pilares. Em cada pilar, pontue 3 critérios (score 0–100, peso fixo). Score final do pilar = round((c1*p1 + c2*p2 + c3*p3) / 100).

Pilares e critérios (nome | peso):
- clareza: "Proposta de valor no hero"|40, "Compreensão em <5s"|35, "Linguagem livre de jargão"|25
- autoridade: "Provas sociais (cases, números, depoimentos)"|40, "Expertise técnica/conteúdo especializado"|35, "Prêmios, certificações e reconhecimentos"|25
- posicionamento: "Nicho e público-alvo definidos"|40, "Diferencial competitivo declarado"|35, "Consistência de mensagem"|25
- conversao: "CTAs claros e visíveis"|40, "Oferta ou próximo passo definido"|35, "Fluxo de navegação lógico"|25
- relevancia: "Termos e palavras-chave do nicho"|35, "Responde perguntas reais do público"|35, "Cobertura semântica do setor"|30

Cada justificativa em português, máximo 2 frases (critérios: 1 frase).

Retorne APENAS JSON válido, sem markdown, sem texto antes ou depois, exatamente nesta estrutura:
{
  "clareza": {
    "score": 0,
    "justificativa": "",
    "criterios": [
      { "nome": "Proposta de valor no hero", "score": 0, "peso": 40, "justificativa": "" },
      { "nome": "Compreensão em <5s", "score": 0, "peso": 35, "justificativa": "" },
      { "nome": "Linguagem livre de jargão", "score": 0, "peso": 25, "justificativa": "" }
    ]
  },
  "autoridade": {
    "score": 0,
    "justificativa": "",
    "criterios": [
      { "nome": "Provas sociais (cases, números, depoimentos)", "score": 0, "peso": 40, "justificativa": "" },
      { "nome": "Expertise técnica/conteúdo especializado", "score": 0, "peso": 35, "justificativa": "" },
      { "nome": "Prêmios, certificações e reconhecimentos", "score": 0, "peso": 25, "justificativa": "" }
    ]
  },
  "posicionamento": {
    "score": 0,
    "justificativa": "",
    "criterios": [
      { "nome": "Nicho e público-alvo definidos", "score": 0, "peso": 40, "justificativa": "" },
      { "nome": "Diferencial competitivo declarado", "score": 0, "peso": 35, "justificativa": "" },
      { "nome": "Consistência de mensagem", "score": 0, "peso": 25, "justificativa": "" }
    ]
  },
  "conversao": {
    "score": 0,
    "justificativa": "",
    "criterios": [
      { "nome": "CTAs claros e visíveis", "score": 0, "peso": 40, "justificativa": "" },
      { "nome": "Oferta ou próximo passo definido", "score": 0, "peso": 35, "justificativa": "" },
      { "nome": "Fluxo de navegação lógico", "score": 0, "peso": 25, "justificativa": "" }
    ]
  },
  "relevancia": {
    "score": 0,
    "justificativa": "",
    "criterios": [
      { "nome": "Termos e palavras-chave do nicho", "score": 0, "peso": 35, "justificativa": "" },
      { "nome": "Responde perguntas reais do público", "score": 0, "peso": 35, "justificativa": "" },
      { "nome": "Cobertura semântica do setor", "score": 0, "peso": 30, "justificativa": "" }
    ]
  }
}`;

export const testInputSchema = z.object({
  brandName: z.enum(TEST_BRANDS),
  runs: z.number().int().min(1).max(3),
}).strict();

export type DiagnosticModelTestRow = {
  run_date: string;
  brand_name: string;
  model: TestModel;
  run_index: number;
  finish_reason: string | null;
  json_parsed: boolean;
  pillars_complete: boolean;
  clareza_score: number | null;
  autoridade_score: number | null;
  posicionamento_score: number | null;
  conversao_score: number | null;
  relevancia_score: number | null;
  overall_score: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  reasoning_tokens: number | null;
  cost_usd: number;
  duration_ms: number;
  status: "ok" | "error" | "skipped_cap";
  error_message: string | null;
  raw_content: string;
};

export function diagnosticDay(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}

export function extractJsonFromContent(content: string): any | null {
  if (!content) return null;
  const cleaned = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function pillarScores(parsed: any): PillarScores {
  return Object.fromEntries(PILLARS.map((pillar) => {
    const score = parsed?.[pillar]?.score;
    return [pillar, typeof score === "number" && Number.isFinite(score)
      ? Math.max(0, Math.min(100, Math.round(score)))
      : null];
  })) as PillarScores;
}

export function pillarsComplete(parsed: any) {
  return PILLARS.every((pillar) => {
    const value = parsed?.[pillar];
    return typeof value?.score === "number" && Number.isFinite(value.score) &&
      Array.isArray(value?.criterios) && value.criterios.length === 3;
  });
}

export function overallScore(scores: PillarScores) {
  const present = Object.values(scores).filter((score): score is number => score !== null);
  return present.length ? Math.round(present.reduce((sum, score) => sum + score, 0) / present.length) : null;
}

export function callCost(model: TestModel, inputTokens: number, outputTokens: number) {
  const inputPrice = model === "gpt-4o-mini" ? 0.15 : 0.10;
  const outputPrice = model === "gpt-4o-mini" ? 0.60 : 0.50;
  return inputTokens * inputPrice / 1e6 + outputTokens * outputPrice / 1e6;
}

export function worstCaseCost(model: TestModel) {
  return callCost(model, 2000, model === "gpt-4o-mini" ? 2000 : 4000);
}

export function requestBody(model: TestModel, brandName: string) {
  const messages = [
    {
      role: "system",
      content: `${DIAGNOSTICO_SYSTEM_PROMPT}\n\nMarca a ser avaliada: "${brandName}".`,
    },
    {
      role: "user",
      content: `Avalie a marca "${brandName}" com base nas informações públicas disponíveis sobre seu site e presença digital.`,
    },
  ];
  if (model === "gpt-4o-mini") {
    return { model, messages, max_tokens: 2000, temperature: 0, seed: 42 };
  }
  return { model, messages, max_completion_tokens: 4000, reasoning_effort: "low" };
}

function tokenCount(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function skippedRow(runDate: string, brandName: string, model: TestModel, runIndex: number): DiagnosticModelTestRow {
  return {
    run_date: runDate, brand_name: brandName, model, run_index: runIndex,
    finish_reason: null, json_parsed: false, pillars_complete: false,
    clareza_score: null, autoridade_score: null, posicionamento_score: null,
    conversao_score: null, relevancia_score: null, overall_score: null,
    input_tokens: null, output_tokens: null, reasoning_tokens: null,
    cost_usd: 0, duration_ms: 0, status: "skipped_cap",
    error_message: "daily_cap_reached", raw_content: "",
  };
}

async function saveRow(db: any, row: DiagnosticModelTestRow) {
  const { error } = await db.from("diagnostic_model_test_runs").insert(row);
  if (error) throw new Error("test_run_save_failed");
}

async function callOpenAI(
  apiKey: string,
  fetchImpl: typeof fetch,
  runDate: string,
  brandName: string,
  model: TestModel,
  runIndex: number,
): Promise<DiagnosticModelTestRow> {
  const started = Date.now();
  let rawContent = "";
  let data: any = null;
  let httpError: string | null = null;
  try {
    const response = await fetchImpl("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(requestBody(model, brandName)),
      signal: AbortSignal.timeout(60_000),
    });
    data = await response.json();
    rawContent = typeof data?.choices?.[0]?.message?.content === "string"
      ? data.choices[0].message.content
      : "";
    if (!response.ok) httpError = data?.error?.message ?? `http_${response.status}`;
  } catch (error) {
    return {
      ...skippedRow(runDate, brandName, model, runIndex),
      status: "error", error_message: error instanceof Error ? error.message : "provider_request_failed",
      duration_ms: Date.now() - started,
    };
  }

  const parsed = extractJsonFromContent(rawContent);
  const scores = pillarScores(parsed);
  const complete = pillarsComplete(parsed);
  const inputTokens = tokenCount(data?.usage?.prompt_tokens);
  const outputTokens = tokenCount(data?.usage?.completion_tokens);
  const reasoningTokens = tokenCount(data?.usage?.completion_tokens_details?.reasoning_tokens);
  const errorMessage = httpError ?? (!parsed ? "json_invalido" : !complete ? "pilares_incompletos" : null);
  return {
    run_date: runDate, brand_name: brandName, model, run_index: runIndex,
    finish_reason: data?.choices?.[0]?.finish_reason ?? null,
    json_parsed: parsed !== null, pillars_complete: complete,
    clareza_score: scores.clareza, autoridade_score: scores.autoridade,
    posicionamento_score: scores.posicionamento, conversao_score: scores.conversao,
    relevancia_score: scores.relevancia, overall_score: overallScore(scores),
    input_tokens: inputTokens, output_tokens: outputTokens, reasoning_tokens: reasoningTokens,
    cost_usd: callCost(model, inputTokens ?? 0, outputTokens ?? 0),
    duration_ms: Date.now() - started,
    status: errorMessage ? "error" : "ok", error_message: errorMessage, raw_content: rawContent,
  };
}

export async function runDiagnosticModelTest(options: {
  db: any;
  apiKey: string;
  input: { brandName: typeof TEST_BRANDS[number]; runs: number };
  fetchImpl?: typeof fetch;
  now?: () => Date;
}) {
  const { db, apiKey, input } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());
  const plan = Array.from({ length: input.runs }, (_, index) =>
    TEST_MODELS.map((model) => ({ model, runIndex: index + 1 }))).flat();
  const results: DiagnosticModelTestRow[] = [];
  const skippedCap: Array<{ model: TestModel; run_index: number }> = [];
  let latestDailyCost = 0;

  for (let index = 0; index < plan.length; index++) {
    const { model, runIndex } = plan[index];
    const runDate = diagnosticDay(now());
    const { data: spentRows, error: spentError } = await db
      .from("diagnostic_model_test_runs").select("cost_usd").eq("run_date", runDate);
    if (spentError) throw new Error("daily_cost_read_failed");
    latestDailyCost = (spentRows ?? []).reduce((sum: number, row: any) => sum + Number(row.cost_usd ?? 0), 0);
    if (latestDailyCost + worstCaseCost(model) > DAILY_CAP_USD + Number.EPSILON) {
      for (const remaining of plan.slice(index)) {
        const row = skippedRow(runDate, input.brandName, remaining.model, remaining.runIndex);
        await saveRow(db, row);
        results.push(row);
        skippedCap.push({ model: remaining.model, run_index: remaining.runIndex });
      }
      break;
    }

    const row = await callOpenAI(apiKey, fetchImpl, runDate, input.brandName, model, runIndex);
    await saveRow(db, row);
    results.push(row);
    latestDailyCost += row.cost_usd;
  }

  return {
    results,
    skipped_cap: skippedCap,
    total_cost_usd: results.reduce((sum, row) => sum + row.cost_usd, 0),
    daily_cost_usd: latestDailyCost,
  };
}

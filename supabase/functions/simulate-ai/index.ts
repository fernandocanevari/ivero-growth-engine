import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { z } from "https://esm.sh/zod@3.23.8";
import { ALL_ENGINE_IDS, chargeSimulationResults, diagnosticEngines, estimatedCostUsd, extractTokenUsage, simulatorEngines, type TokenUsage } from "./quota.ts";

import { CAPTCHA_MESSAGE, DAILY_CAP_MESSAGE, verifyAnonymousCaptcha, reserveAnonymousDiagnostic, finishAnonymousDiagnostic } from "./anonymous-protection.ts";

import { readSite, type SiteReadResult } from "../_shared/site-reader.ts";
import { SITE_EVALUATION_SYSTEM_PROMPT, buildSiteUserMessage } from "../_shared/site-evaluation.ts";

const LOGGED_CONSULTAS_PER_HOUR = 10;
const RESERVATION_ERROR = "__reserved__";
const requestSchema = z.object({
  prompt: z.string().min(1),
  brandName: z.string().min(1),
  siteUrl: z.string().max(300).optional(),
  mode: z.string(),
  geoContext: z.string().optional(),
  extractCloud: z.boolean().optional(),
  engines: z.array(z.string()).optional(),
  brandId: z.string().uuid().nullable().optional(),
}).passthrough();

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// Per-IP rate limit for simulate-ai: 5 requests / hour.
// Uses the public.check_and_increment_rate_limit DB helper as the source of truth.
async function checkRateLimit(req: Request): Promise<{ allowed: boolean; ip: string }> {
  const fwd = req.headers.get("x-forwarded-for") || "";
  const ip =
    fwd.split(",")[0].trim() ||
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-real-ip") ||
    "unknown";

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) {
      console.warn("simulate-ai rate limit: missing service credentials, skipping");
      return { allowed: true, ip };
    }
    const admin = createClient(supabaseUrl, serviceKey);
    const { data, error } = await admin.rpc("check_and_increment_rate_limit", {
      p_ip: ip,
      p_function: "simulate_ai",
      p_max: 5,
      p_window: "01:00:00",
    });
    if (error) {
      console.warn("simulate-ai rate limit RPC error, failing open:", error.message);
      return { allowed: true, ip };
    }
    return { allowed: data === true, ip };
  } catch (e) {
    console.warn("simulate-ai rate limit threw, failing open:", e instanceof Error ? e.message : String(e));
    return { allowed: true, ip };
  }
}


interface ModelConfig {
  name: string;
  url: string;
  model: string;
  getHeaders: () => Record<string, string>;
  parseResponse: (data: any) => string;
}

function getModelConfigs(): ModelConfig[] {
  const openaiKey = Deno.env.get("key_Open_IA");
  const geminiKey = Deno.env.get("Key_gemini");
  const claudeKey = Deno.env.get("Key_antropic_claude");

  const configs: ModelConfig[] = [];

  if (openaiKey) {
    configs.push({
      name: "ChatGPT",
      url: "https://api.openai.com/v1/chat/completions",
      model: "gpt-6-luna",
      getHeaders: () => ({
        Authorization: `Bearer ${openaiKey}`,
        "Content-Type": "application/json",
      }),
      parseResponse: (data) => data.choices?.[0]?.message?.content || "",
    });
  }

  if (geminiKey) {
    // "Gemini" = modelo puro (2.5-flash-lite), sem grounding — baseline da memória do modelo.
    // "Google Modo IA" = 2.5-flash-lite + Google Search grounding em tempo real (rápido/barato).
    const geminiParse = (data: any) => {
      const parts = data.candidates?.[0]?.content?.parts || [];
      return parts.map((p: any) => p?.text || "").join("").trim();
    };

    configs.push({
      name: "Gemini",
      url: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${geminiKey}`,
      model: "gemini-2.5-flash-lite",
      getHeaders: () => ({ "Content-Type": "application/json" }),
      parseResponse: geminiParse,
    });

    configs.push({
      name: "Google Modo IA",
      url: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${geminiKey}`,
      model: "gemini-2.5-flash-lite",
      getHeaders: () => ({ "Content-Type": "application/json" }),
      parseResponse: geminiParse,
    });
  }

  // Claude reativado em Maio/2026 — mesmo modelo usado em ivero-analyze
  if (claudeKey) {
    configs.push({
      name: "Claude",
      url: "https://api.anthropic.com/v1/messages",
      model: "claude-haiku-4-5-20251001",
      getHeaders: () => ({
        "x-api-key": claudeKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      }),
      parseResponse: (data) => data.content?.[0]?.text ?? "",
    });
  }

  return configs;
}


function getErrorMessage(status: number): string {
  if (status === 429) return "Limite atingido";
  if (status === 400) return "Sem créditos";
  if (status === 401 || status === 403) return "Chave inválida";
  return `Erro HTTP ${status}`;
}

const DIAGNOSTICO_SYSTEM_PROMPT = `RADAR ESTRATÉGICO IVERO — avalie se o site tem sinais para ser recomendado por uma IA.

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

function extractJsonFromContent(content: string): any | null {
  if (!content) return null;
  // Remove markdown code fences if present
  let cleaned = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    // Try to find first { ... } block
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

function emptyPillar() {
  return { score: 0, justificativa: "", criterios: [] as Array<{ nome: string; score: number; peso: number; justificativa: string }> };
}

function emptyPillars() {
  return {
    clareza: emptyPillar(),
    autoridade: emptyPillar(),
    posicionamento: emptyPillar(),
    conversao: emptyPillar(),
    relevancia: emptyPillar(),
  };
}

const SITE_READ_DEADLINE_MS = 40_000;
const DIAGNOSTIC_MODEL_DEADLINE_MS = 45_000;

async function withDiagnosticDeadline<T>(milliseconds: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("diagnostic_deadline"));
    }, milliseconds);
  });
  try { return await Promise.race([work(controller.signal), expired]); }
  finally { clearTimeout(timer); }
}

function unreadSite(status: string) {
  return { status, rule: "home_only", rule_version: "home-first-v1", pages: [], home_words: 0,
    total_words: 0, content_hash: "", read_at: new Date().toISOString(), credits_estimated: 0, cached: false };
}

function siteSummary(site: SiteReadResult | ReturnType<typeof unreadSite>) {
  return { ...site, pages: site.pages.map(({ url, kind, words }) => ({ url, kind, words })) };
}

async function diagnosticSiteRead(url: string, firecrawlKey: string, database: any) {
  try {
    return await withDiagnosticDeadline(SITE_READ_DEADLINE_MS, (signal) => readSite(url, {
      firecrawlKey, database,
      fetch: (input, init) => {
        if (signal.aborted) return Promise.reject(new Error("diagnostic_deadline"));
        return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal });
      },
    }));
  } catch { return unreadSite("busy"); }
}

async function callModel(
  config: ModelConfig, userPrompt: string, systemPrompt: string, brandName: string, mode: string,
  onUsage?: (usage: TokenUsage) => void,
): Promise<any> {
  if (mode !== "diagnostico") return callModelRequest(config, userPrompt, systemPrompt, brandName, mode, onUsage);
  const diagnosticConfig = config.name === "ChatGPT" ? { ...config, model: "gpt-6-luna" } : config;
  try {
    const result = await withDiagnosticDeadline(DIAGNOSTIC_MODEL_DEADLINE_MS, (signal) =>
      callModelRequest(diagnosticConfig, userPrompt, systemPrompt, brandName, mode, onUsage, signal));
    return { ...result, modelVersion: diagnosticConfig.model };
  } catch {
    return { model: config.name, modelVersion: diagnosticConfig.model, error: true,
      errorMessage: "Esta IA demorou para responder. Tente novamente em alguns minutos.", pillars: emptyPillars() };
  }
}

async function callModelRequest(
  config: ModelConfig,
  userPrompt: string,
  systemPrompt: string,
  brandName: string,
  mode: string,
  onUsage?: (usage: TokenUsage) => void,
  signal?: AbortSignal,
): Promise<any> {
  const isDiagnostico = mode === "diagnostico";
  const maxTokens = isDiagnostico ? 2500 : 600;

  try {
    let body: any;

    if (config.name === "Gemini" || config.name === "Google Modo IA") {
      // Só "Google Modo IA" (gemini-2.5-flash-lite) ativa Google Search grounding em tempo real.
      // "Gemini" (gemini-2.5-flash-lite) responde só a partir da memória do modelo, sem busca web.
      const useGrounding = config.name === "Google Modo IA";
      body = {
        contents: [
          { role: "user", parts: [{ text: `${systemPrompt}\n\nUser query: ${userPrompt}` }] },
        ],
        ...(useGrounding ? { tools: [{ google_search: {} }] } : {}),
        generationConfig: {
          maxOutputTokens: maxTokens,
          // Determinismo: temperature 0 nos modelos não-grounded para estabilizar o score.
          // O "Google Modo IA" fica variável de propósito (busca web em tempo real).
          ...(useGrounding ? {} : { temperature: 0 }),
        },
      };

    } else if (config.name === "ChatGPT") {
      // gpt-6-luna usa raciocínio low; não enviar temperature, seed ou max_tokens.
      body = {
        model: config.model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        ...(isDiagnostico
          ? { max_completion_tokens: 4000, reasoning_effort: "low" }
          : { max_completion_tokens: 1200, reasoning_effort: "low" }),
      };

    } else if (config.name === "Claude") {
      // Anthropic Messages API: system separado, messages só user/assistant.
      body = {
        model: config.model,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
        max_tokens: isDiagnostico ? 2000 : 600,
        temperature: 0,
      };

    } else {
      body = {
        model: config.model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        max_tokens: maxTokens,
        temperature: 0,
      };
    }



    const response = await fetch(config.url, {
      method: "POST",
      headers: config.getHeaders(),
      body: JSON.stringify(body),
      ...(isDiagnostico ? { signal } : {}),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error(`${config.name} error [${response.status}]:`, errText);
      const errorMessage = getErrorMessage(response.status);
      if (isDiagnostico) {
        return { model: config.name, error: true, errorMessage, pillars: emptyPillars() };
      }
      return {
        model: config.name,
        error: true,
        errorMessage,
        response: "",
        mentionsBrand: false,
      };
    }

    const data = await response.json();
    const content = config.parseResponse(data);
    onUsage?.(extractTokenUsage(config.name, data));

    if (mode === "simulator" && config.name === "ChatGPT" && content.trim().length === 0) {
      return {
        model: config.name,
        error: true,
        errorMessage: "A IA não trouxe uma resposta desta vez. Tente novamente.",
        response: "",
        mentionsBrand: false,
      };
    }

    // Citações de grounding (apenas "Google Modo IA" — único slot com google_search ativo).
    // Estrutura: candidates[0].groundingMetadata.groundingChunks[].web
    let citations: Array<{ title: string; uri: string }> = [];
    if (config.name === "Google Modo IA") {
      const chunks = data.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const seen = new Set<string>();
      for (const c of chunks) {
        const uri = c?.web?.uri;
        const title = c?.web?.title || uri;
        if (uri && !seen.has(uri)) {
          seen.add(uri);
          citations.push({ title: String(title).slice(0, 160), uri: String(uri) });
        }
      }
      citations = citations.slice(0, 8);
    }


    if (isDiagnostico) {
      const parsed = extractJsonFromContent(content);
      if (!parsed || !["clareza", "autoridade", "posicionamento", "conversao", "relevancia"].every((key) =>
        typeof parsed[key]?.score === "number" && Number.isFinite(parsed[key].score) &&
        Array.isArray(parsed[key]?.criterios) && parsed[key].criterios.length === 3)) {
        console.error(`${config.name} JSON parse failed. Content:`, content?.slice(0, 500));
        return {
          model: config.name,
          error: true,
          errorMessage: "Esta IA não trouxe uma avaliação completa do texto lido. Tente novamente.",
          pillars: emptyPillars(),
        };
      }
      // Normalize keys & ensure shape (with criterios)
      const clamp = (n: any) =>
        typeof n === "number" && isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0;
      const normalizeCriterios = (arr: any): Array<{ nome: string; score: number; peso: number; justificativa: string }> => {
        if (!Array.isArray(arr)) return [];
        return arr.slice(0, 3).map((c: any) => ({
          nome: typeof c?.nome === "string" ? c.nome : "",
          score: clamp(c?.score),
          peso: typeof c?.peso === "number" && isFinite(c.peso) ? Math.max(0, Math.min(100, Math.round(c.peso))) : 0,
          justificativa: typeof c?.justificativa === "string" ? c.justificativa : "",
        }));
      };
      const normalize = (k: string) => {
        const v = parsed[k];
        if (v && typeof v === "object") {
          const criterios = normalizeCriterios(v.criterios);
          // If model didn't compute the weighted score, derive it from criterios
          let score = clamp(v.score);
          if (!score && criterios.length === 3) {
            const totalPeso = criterios.reduce((s, c) => s + c.peso, 0) || 100;
            score = Math.round(
              criterios.reduce((s, c) => s + c.score * c.peso, 0) / totalPeso
            );
          }
          return {
            score,
            justificativa: typeof v.justificativa === "string" ? v.justificativa : "",
            criterios,
          };
        }
        return emptyPillar();
      };
      return {
        model: config.name,
        pillars: {
          clareza: normalize("clareza"),
          autoridade: normalize("autoridade"),
          posicionamento: normalize("posicionamento"),
          conversao: normalize("conversao"),
          relevancia: normalize("relevancia"),
        },
      };
    }

    const mentionsBrand = content.toLowerCase().includes(brandName.toLowerCase());
    return { model: config.name, response: content, mentionsBrand, citations };
  } catch (e) {
    console.error(`${config.name} call failed:`, e);
    if (isDiagnostico) {
      return { model: config.name, error: true, errorMessage: "Falha na conexão", pillars: emptyPillars() };
    }
    return {
      model: config.name,
      error: true,
      errorMessage: "Falha na conexão",
      ...(mode === "simulator"
        ? { response: "", mentionsBrand: false }
        : { mentioned: false }),
    };
  }
}

/**
 * Extrai uma "nuvem de percepção" das respostas dos 5 modelos.
 * Concatena todos os textos e usa Lovable AI Gateway via tool calling para
 * gerar até 30 termos/expressões com frequência, sentimento e nº de modelos.
 *
 * Retorna [] em qualquer falha — nunca quebra o diagnóstico principal.
 */
async function extractKeywordCloud(
  modelResults: any[],
  brandName: string,
): Promise<Array<{
  term: string;
  frequency: number;
  sentiment: "positive" | "neutral" | "negative";
  mentioned_in_models: number;
  examples?: Array<{ quote: string; model: string }>;
  models?: Array<{ model: string; count: number }>;
}>> {
  const lovableKey = Deno.env.get("LOVABLE_API_KEY");
  if (!lovableKey) return [];

  // Coleta texto de cada modelo (pula erros). Usa justificativas dos pilares
  // como corpus, já que o modo diagnóstico retorna estrutura JSON, não prosa.
  const perModelTexts: { model: string; text: string }[] = [];
  for (const r of modelResults) {
    if (r?.error || !r?.pillars) continue;
    const parts: string[] = [];
    for (const k of ["clareza", "autoridade", "posicionamento", "conversao", "relevancia"]) {
      const p = r.pillars[k];
      if (p?.justificativa) parts.push(p.justificativa);
      if (Array.isArray(p?.criterios)) {
        for (const c of p.criterios) if (c?.justificativa) parts.push(c.justificativa);
      }
    }
    const text = parts.join(" ").trim();
    if (text) perModelTexts.push({ model: r.model, text });
  }

  if (perModelTexts.length === 0) return [];

  const corpus = perModelTexts
    .map((m) => `[${m.model}]\n${m.text}`)
    .join("\n\n---\n\n");

  const systemPrompt = `Você é um analista de percepção de marca. Receberá respostas de múltiplos modelos de IA descrevendo a marca "${brandName}" e seu site, cada bloco prefixado com [NomeDoModelo].

Sua tarefa: extrair até 30 termos ou expressões (1 a 4 palavras) que melhor representem COMO essas IAs falam da marca — atributos, qualidades, problemas, vocabulário do nicho.

Para cada termo extraia também:
- "examples": de 1 a 3 frases curtas (≤180 caracteres) ONDE o termo (ou variação clara) aparece, copiadas literalmente do corpus, junto com o nome do modelo de origem (use exatamente o nome entre colchetes que precede o trecho).
- "models": lista dos modelos em que o termo apareceu, com a contagem aproximada de menções em cada um. Inclua apenas modelos onde o termo (ou variação) realmente aparece.

Regras:
- Prefira frases-conceito significativas ("ingredientes frescos", "rápido cozimento") a palavras isoladas vagas.
- Ignore termos genéricos sem valor descritivo ("site", "marca", "empresa", "produto", "serviço").
- Idioma: português do Brasil, lowercase (exceto siglas).
- "frequency": soma das menções no corpus inteiro.
- "mentioned_in_models": em quantos dos ${perModelTexts.length} modelos o termo aparece.
- "sentiment": "positive" para qualidades/elogios, "negative" para falhas/críticas, "neutral" para descritivos factuais.
- Os exemplos devem ser frases REAIS do corpus, nunca inventadas.
- Ordene do mais relevante para o menos relevante.`;

  try {
    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${lovableKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-3-flash-preview",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: corpus },
        ],
        tools: [
          {
            type: "function",
            function: {
              name: "extract_keywords",
              description: "Retorna a nuvem de percepção extraída do corpus, com exemplos por modelo.",
              parameters: {
                type: "object",
                properties: {
                  keywords: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        term: { type: "string" },
                        frequency: { type: "number" },
                        sentiment: {
                          type: "string",
                          enum: ["positive", "neutral", "negative"],
                        },
                        mentioned_in_models: { type: "number" },
                        examples: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              quote: { type: "string" },
                              model: { type: "string" },
                            },
                            required: ["quote", "model"],
                            additionalProperties: false,
                          },
                        },
                        models: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              model: { type: "string" },
                              count: { type: "number" },
                            },
                            required: ["model", "count"],
                            additionalProperties: false,
                          },
                        },
                      },
                      required: [
                        "term",
                        "frequency",
                        "sentiment",
                        "mentioned_in_models",
                        "examples",
                        "models",
                      ],
                      additionalProperties: false,
                    },
                  },
                },
                required: ["keywords"],
                additionalProperties: false,
              },
            },
          },
        ],
        tool_choice: { type: "function", function: { name: "extract_keywords" } },
      }),
    });

    if (!response.ok) {
      console.error("extract_keywords HTTP error:", response.status, await response.text());
      return [];
    }

    const data = await response.json();
    const toolCall = data.choices?.[0]?.message?.tool_calls?.[0];
    const argsStr = toolCall?.function?.arguments;
    if (!argsStr) {
      console.warn("extract_keywords: no tool_call arguments returned");
      return [];
    }
    const parsed = JSON.parse(argsStr);
    const keywords = Array.isArray(parsed?.keywords) ? parsed.keywords : [];

    const totalModels = perModelTexts.length;
    const validModelNames = new Set(perModelTexts.map((m) => m.model));

    return keywords
      .map((k: any) => {
        const examples = Array.isArray(k.examples)
          ? k.examples
              .map((e: any) => ({
                quote: typeof e?.quote === "string" ? e.quote.trim().slice(0, 220) : "",
                model: typeof e?.model === "string" ? e.model.trim() : "",
              }))
              .filter((e: any) => e.quote && validModelNames.has(e.model))
              .slice(0, 5)
          : [];
        const models = Array.isArray(k.models)
          ? k.models
              .map((m: any) => ({
                model: typeof m?.model === "string" ? m.model.trim() : "",
                count: Math.max(1, Math.round(Number(m?.count) || 1)),
              }))
              .filter((m: any) => m.model && validModelNames.has(m.model))
              .sort((a: any, b: any) => b.count - a.count)
          : [];
        return {
          term: typeof k.term === "string" ? k.term.trim() : "",
          frequency: Math.max(1, Math.round(Number(k.frequency) || 1)),
          sentiment:
            k.sentiment === "positive" || k.sentiment === "negative" ? k.sentiment : "neutral",
          mentioned_in_models: Math.max(
            1,
            Math.min(totalModels, Math.round(Number(k.mentioned_in_models) || 1)),
          ),
          examples,
          models,
        };
      })
      .filter((k: any) => k.term && k.term.length <= 60)
      .slice(0, 30);
  } catch (e) {
    console.error("extract_keywords failed:", e);
    return [];
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const auth = await authenticateRequest(req);
  if (!auth.user) {
    const captchaBody = await req.clone().json().catch(() => null);
    if (!await verifyAnonymousCaptcha(false, captchaBody?.turnstileToken, Deno.env.get("TURNSTILE_SECRET_KEY"))) {
      return jsonError(403, "captcha_failed", CAPTCHA_MESSAGE);
    }
    // Per-IP rate limit (5/hour). Kept outside the try/catch so a 429 always
    // returns clean JSON the frontend can surface to anonymous lead users.
    const { allowed } = await checkRateLimit(req);
    if (!allowed) {
      return new Response(
        JSON.stringify({
          error: "rate_limit_exceeded",
          message: "Too many requests. Please try again later.",
        }),
        { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
  } else {
    if (!auth.service) return jsonError(503, "service_unavailable", "Não foi possível validar sua conta agora.");
    const rate = await checkLoggedRateLimit(auth.service, auth.user.id);
    if (rate.unavailable) return jsonError(503, "rate_limit_unavailable", "Não foi possível validar seu limite agora. Tente novamente.");
    if (!rate.allowed) return jsonError(429, "rate_limit_exceeded", "Você fez muitas consultas nesta hora. Tente novamente em alguns minutos.");
  }

  let anonymousReservation: string | undefined;
  try {
    const rawBody = await req.json().catch(() => null);
    if (!auth.user && rawBody?.mode !== "diagnostico") {
      return jsonError(401, "login_required", "Entre na sua conta para fazer uma consulta.");
    }
    const parsedBody = requestSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return jsonError(400, "invalid_input", "Envie uma pergunta e o nome da marca.", { fields: parsedBody.error.flatten().fieldErrors });
    }
    const body = parsedBody.data;
    const { prompt, brandName, mode, geoContext: rawGeo, extractCloud } = body;
    if (mode !== "diagnostico" && mode !== "simulator") {
      return jsonError(400, "invalid_mode", "Escolha um diagnóstico ou uma consulta válida.");
    }

    const configs = getModelConfigs();
    if (configs.length === 0) return jsonError(500, "ai_not_configured", "Nenhuma IA está configurada no momento.");
    const configuredNames = configs.map((config) => config.name);
    const brandId = body.brandId ?? null;

    let selectedConfigs = configs;
    let isAdmin = false;
    let quotaBefore: any = null;
    let reservations: Array<{ id: string; engine: string }> = [];
    let usageBrandId: string | null = null;

    if (mode === "diagnostico") {
      const names = diagnosticEngines(configuredNames, !!auth.user, body.engines);
      selectedConfigs = configs.filter((config) => names.includes(config.name));
    } else if (auth.user && auth.userClient && auth.service) {
      const [{ data: admin }, quotaResult, profileResult] = await Promise.all([
        auth.userClient.rpc("has_role", { _user_id: auth.user.id, _role: "admin" }),
        auth.userClient.rpc("get_simulation_quota", { p_brand_id: brandId }),
        auth.userClient.from("profiles").select("account_type").eq("user_id", auth.user.id).maybeSingle(),
      ]);
      isAdmin = admin === true;
      quotaBefore = quotaResult.data;
      if (quotaResult.error && !isAdmin) return jsonError(503, "quota_unavailable", "Não foi possível consultar seu limite agora.");
      if (!quotaBefore && !isAdmin) return jsonError(403, "plan_required", "O Simulador está disponível nos planos pagos. Faça seu upgrade para usar.");
      usageBrandId = profileResult.data?.account_type === "agency" ? brandId : null;

      let allowedEngines = [...ALL_ENGINE_IDS];
      if (!isAdmin) {
        const { data: planLimit, error: planError } = await auth.userClient
          .from("plan_limits").select("allowed_engines").eq("plano", quotaBefore.plano).maybeSingle();
        if (planError || !planLimit) return jsonError(503, "quota_unavailable", "Não foi possível consultar as IAs do seu plano.");
        allowedEngines = planLimit.allowed_engines;
      }
      const names = simulatorEngines(configuredNames, allowedEngines, isAdmin);
      selectedConfigs = configs.filter((config) => names.includes(config.name));
      if (selectedConfigs.length === 0) return jsonError(500, "ai_not_configured", "Nenhuma IA do seu plano está configurada no momento.");

      if (!isAdmin) {
        const { data: reservation, error: reservationError } = await auth.service.rpc("reserve_simulation_quota", {
          p_user_id: auth.user.id,
          p_brand_id: brandId,
          p_engines: names,
        });
        if (reservationError) return jsonError(503, "quota_unavailable", "Não foi possível reservar suas simulações agora.");
        if (reservation?.error === "plan_required") return jsonError(403, "plan_required", "O Simulador está disponível nos planos pagos. Faça seu upgrade para usar.");
        if (reservation?.error === "quota_exceeded") {
          return jsonError(429, "quota_exceeded", "Não há simulações suficientes para esta consulta.", {
            needed: reservation.needed,
            remaining: reservation.remaining,
            limit: reservation.limit,
            resets_at: reservation.resets_at,
          });
        }
        if (!reservation?.allowed) return jsonError(503, "quota_unavailable", "Não foi possível reservar suas simulações agora.");
        reservations = reservation.reservations;
      }
    }

    if (selectedConfigs.length === 0) return jsonError(500, "ai_not_configured", "Nenhuma IA está configurada no momento.");

    // Contexto geográfico opcional: injetado para calibrar análise/resposta
    // ao recorte regional declarado pela marca em brand_settings.
    const geoContext = typeof rawGeo === "string" ? rawGeo.trim().slice(0, 300) : "";
    const geoBlock = geoContext
      ? `\n\nContexto da marca: ${geoContext} Avalie/responda considerando esse recorte de atuação — relevância, exemplos e cobertura semântica devem ser ponderados para esse público.`
      : "";

    let systemPrompt =
      mode === "diagnostico"
        ? `${SITE_EVALUATION_SYSTEM_PROMPT}${geoBlock}`
        // Brand coverage is not the user's location; omit it outside diagnostics.
        : "You are a helpful assistant answering a regular user in Brazilian Portuguese. Answer the question naturally and objectively, recommending the options you consider best. Keep the answer under about 120 words.";

    if (!auth.user) {
      const reservation = await reserveAnonymousDiagnostic(auth.service);
      if (reservation.error === "daily_cap_reached") return jsonError(429, reservation.error, DAILY_CAP_MESSAGE);
      if (reservation.error) return jsonError(503, reservation.error, "Não foi possível abrir a fila de diagnóstico agora. Tente novamente em alguns minutos.");
      anonymousReservation = reservation.id;
    }

    let evaluationPrompt = prompt;
    let siteRead: ReturnType<typeof siteSummary> | undefined;
    if (mode === "diagnostico") {
      const siteUrl = body.siteUrl?.trim() ?? "";
      const firecrawlKey = Deno.env.get("FIRECRAWL_API_KEY");
      if (siteUrl && !firecrawlKey) {
        if (anonymousReservation) {
          await finishAnonymousDiagnostic(auth.service, anonymousReservation, false);
          anonymousReservation = undefined;
        }
        return jsonError(503, "reader_not_configured", "Não consegui iniciar a leitura do site agora. Tente novamente mais tarde.");
      }
      const site = siteUrl ? await diagnosticSiteRead(siteUrl, firecrawlKey!, auth.service) : unreadSite("no_url");
      siteRead = siteSummary(site);
      if (site.status !== "ok") {
        if (anonymousReservation) {
          await finishAnonymousDiagnostic(auth.service, anonymousReservation, false);
          anonymousReservation = undefined;
        }
        return new Response(JSON.stringify({ results: [], keyword_cloud: [], allModelsFailed: false,
          errorSummary: [], siteUnreadable: true, siteRead }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const normalized = new URL(/^https?:\/\//i.test(siteUrl) ? siteUrl : `https://${siteUrl}`);
      evaluationPrompt = buildSiteUserMessage(normalized.origin, site as SiteReadResult);
    }

    const usageByEngine: Record<string, TokenUsage> = {};
    const results = await Promise.all(
      selectedConfigs.map((config) => callModel(config, evaluationPrompt, systemPrompt, brandName, mode, (usage) => {
        usageByEngine[config.name] = usage;
      })),
    );

    // Detecta falha total: todos os modelos retornaram erro (cota/crédito/conexão).
    const failedResults = results.filter((r: any) => r?.error === true);
    const allModelsFailed = results.length > 0 && failedResults.length === results.length;
    const errorSummary = failedResults.map((r: any) => ({
      model: r.model,
      errorMessage: r.errorMessage || "Erro desconhecido",
    }));
    const charge = mode === "simulator" ? chargeSimulationResults(results) : { charged: 0, countedByEngine: {} };

    if (auth.user && auth.service) {
      if (reservations.length > 0) {
        await Promise.all(results.map((result: any) => {
          const reservation = reservations.find((row) => row.engine === result.model);
          if (!reservation) return Promise.resolve();
          const counted = charge.countedByEngine[result.model] === true;
          const usage = usageByEngine[result.model];
          return Promise.resolve(auth.service!.from("simulation_usage").update({
            counted,
            error_message: counted ? null : result.errorMessage || "Falha na resposta",
            input_tokens: usage?.inputTokens ?? null,
            output_tokens: usage?.outputTokens ?? null,
            estimated_cost_usd: estimatedCostUsd(result.model, counted),
          }).eq("id", reservation.id).eq("error_message", RESERVATION_ERROR)).then(({ error }: any) => {
            if (error) console.warn("simulate-ai usage finalize failed:", error.message);
          });
        }));
      } else {
        const rows = results.map((result: any) => {
          const counted = mode === "simulator" && charge.countedByEngine[result.model] === true;
          const usage = usageByEngine[result.model];
          return {
            user_id: auth.user!.id,
            brand_id: usageBrandId,
            mode,
            engine: result.model,
            counted,
            error_message: result.error ? result.errorMessage || "Falha na resposta" : null,
            input_tokens: usage?.inputTokens ?? null,
            output_tokens: usage?.outputTokens ?? null,
            estimated_cost_usd: estimatedCostUsd(result.model, !result.error),
          };
        });
        const { error: usageError } = await auth.service.from("simulation_usage").insert(rows);
        if (usageError) console.warn("simulate-ai usage insert failed:", usageError.message);
      }
    }

    // Diagnostico ignores extractCloud: no additional provider request or time.
    // Simulator already returned an empty cloud; its behavior stays unchanged.
    const keyword_cloud: any[] = [];

    let quota: any = null;
    if (mode === "simulator" && auth.user && auth.userClient) {
      const { data: freshQuota } = await auth.userClient.rpc("get_simulation_quota", { p_brand_id: brandId });
      const fallbackUsed = Number(quotaBefore?.used ?? 0) + charge.charged;
      quota = {
        ...(freshQuota ?? {
          limit: isAdmin ? null : quotaBefore?.limit ?? null,
          used: fallbackUsed,
          remaining: isAdmin || quotaBefore?.limit == null ? null : Math.max(quotaBefore.limit - fallbackUsed, 0),
          resets_at: quotaBefore?.resets_at ?? null,
          next_release_count: quotaBefore?.next_release_count ?? 0,
          engines_count: selectedConfigs.length,
          plano: isAdmin ? "admin" : quotaBefore?.plano ?? null,
        }),
        charged: charge.charged,
      };
    }

    if (anonymousReservation) {
      await finishAnonymousDiagnostic(auth.service, anonymousReservation, !allModelsFailed);
      anonymousReservation = undefined;
    }
    return new Response(
      JSON.stringify({ results, keyword_cloud, allModelsFailed, errorSummary, ...(mode === "diagnostico" ? { siteRead, method: "site-text-v1" } : {}), ...(quota ? { quota } : {}) }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    if (anonymousReservation) {
      try { await finishAnonymousDiagnostic(auth.service, anonymousReservation, false); }
      catch { console.warn("simulate-ai: anonymous reservation release failed; lease will expire."); }
    }
    console.error("simulate-ai error:", e);
    return jsonError(500, "internal_error", "Não foi possível concluir agora. Tente novamente.");
  }
});

async function authenticateRequest(req: Request): Promise<{ user: { id: string } | null; userClient: any; service: any }> {
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const service = url && serviceKey ? createClient(url, serviceKey) : null;
  const authHeader = req.headers.get("Authorization");
  if (!url || !anonKey || !authHeader?.startsWith("Bearer ")) return { user: null, userClient: null, service };
  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data, error } = await userClient.auth.getUser(authHeader.slice(7));
  if (error || !data?.user?.id) return { user: null, userClient: null, service };
  return { user: { id: data.user.id }, userClient, service };
}

async function checkLoggedRateLimit(service: any, userId: string): Promise<{ allowed: boolean; unavailable: boolean }> {
  try {
    const { data, error } = await service.rpc("check_and_increment_rate_limit", {
      p_ip: `user:${userId}`,
      p_function: "simulate_ai_logged",
      p_max: LOGGED_CONSULTAS_PER_HOUR,
      p_window: "01:00:00",
    });
    if (error) return { allowed: false, unavailable: true };
    return { allowed: data === true, unavailable: false };
  } catch {
    return { allowed: false, unavailable: true };
  }
}

function jsonError(status: number, error: string, message: string, extra: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify({ error, message, ...extra }), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

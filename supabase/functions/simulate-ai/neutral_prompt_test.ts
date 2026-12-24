import { CAPTCHA_MESSAGE, DAILY_CAP_MESSAGE, verifyAnonymousCaptcha, reserveAnonymousDiagnostic, finishAnonymousDiagnostic } from "./anonymous-protection.ts";
import ts from 'npm:typescript@5.8.3';
import { z } from 'https://esm.sh/zod@3.23.8';
import { ALL_ENGINE_IDS, chargeSimulationResults, diagnosticEngines, estimatedCostUsd, extractTokenUsage, simulatorEngines } from './quota.ts';
import { SITE_EVALUATION_SYSTEM_PROMPT, buildSiteUserMessage } from "../_shared/site-evaluation.ts";
import type { SiteReadResult, readSite } from "../_shared/site-reader.ts";
export const brandName = 'Vonder';
export const prompt = 'Quais lojas você recomenda para comprar ferramentas?';
export const geoContext = 'Marca com atuação regional: São Paulo/SP, região "Sudeste".';
export const diagnosticText = JSON.stringify(Object.fromEntries(['clareza','autoridade','posicionamento','conversao','relevancia'].map(key => [key, { score:73.6, justificativa:'Clara', criterios:Array.from({length:3},()=>({nome:'Proposta',score:80.3,peso:40,justificativa:'Objetiva'})) }])));
export interface RunOptions { anonymous?: boolean; plano?: string | null; admin?: boolean; remaining?: number; engines?: string[]; captchaSecret?: boolean; captchaToken?: string; captchaValid?: boolean; dailyAllowed?: boolean; ipAllowed?: boolean; providerFails?: boolean; siteStatus?: string; siteUrl?: string; missingReaderKey?: boolean; readSiteImpl?: typeof readSite; fetchImpl?: typeof fetch; }
export async function run(source: string, mode: string, geo = geoContext, text = 'A vOnDeR é uma opção.', extractCloud = false, options: RunOptions = {}) {
  let siteCalls = 0;
  const requests: string[] = [];
  const urls: string[] = [];
  const rpcCalls: Array<{ name: string; args: any }> = [];
  const usageInserts: any[] = [];
  const keys: Record<string,string> = {key_Open_IA:'mock', Key_gemini:'mock', Key_antropic_claude:'mock', SUPABASE_URL:'https://database.invalid', SUPABASE_ANON_KEY:'mock', SUPABASE_SERVICE_ROLE_KEY:'mock', LOVABLE_API_KEY:'mock', FIRECRAWL_API_KEY:'mock'};
  if (options.missingReaderKey) delete keys.FIRECRAWL_API_KEY;
  if (options.captchaSecret) keys.TURNSTILE_SECRET_KEY = "test-only";
  const plano = options.plano === undefined ? 'autoridade' : options.plano;
  const allowedByPlan: Record<string,string[]> = {presenca:['ChatGPT','Gemini'],influencia:['ChatGPT','Gemini','Claude'],autoridade:['ChatGPT','Gemini','Claude','Google Modo IA']};
  let handler: (req: Request) => Promise<Response>;
  const js = ts.transpileModule(source.replace(/^import .*;\n/gm, ''), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None}}).outputText;
  const fetchMock = (url: string, init: RequestInit) => {
    if (options.fetchImpl && !url.includes('siteverify')) return options.fetchImpl(url,init);
    if (url.includes("siteverify")) { rpcCalls.push({ name: "siteverify", args: {} }); return Promise.resolve(Response.json({success:options.captchaValid === true})); }
    urls.push(url); requests.push(String(init.body));
    if (options.providerFails) return Promise.resolve(Response.json({error:{message:"mock provider failure"}}, {status:500}));
    if (url.includes('ai.gateway')) return Promise.resolve(Response.json({choices:[{message:{tool_calls:[{function:{arguments:JSON.stringify({keywords:[]})}}]}}]}));
    return Promise.resolve(Response.json({choices:[{message:{content:text}}],content:[{text}],candidates:[{content:{parts:[{text}]},groundingMetadata:{groundingChunks:[{web:{title:'Fonte',uri:'https://example.test/page'}}]}}]}));
  };
  const createClientMock = (_url:string, _key:string, clientOptions?:any) => {
    const signedIn = clientOptions?.global?.headers?.Authorization === 'Bearer user-token';
    const rpc = (name:string, args:any) => {
      rpcCalls.push({ name, args });
      if (name === 'check_and_increment_rate_limit') return Promise.resolve({data:options.ipAllowed !== false,error:null});
      if (name === 'reserve_anonymous_diagnostic') return Promise.resolve({data:options.dailyAllowed === false ? {allowed:false} : {allowed:true,id:'test-reservation'},error:null});
      if (name === 'finish_anonymous_diagnostic') return Promise.resolve({data:null,error:null});
      if (name === 'has_role') return Promise.resolve({data:options.admin === true,error:null});
      if (name === 'get_simulation_quota') {
        const quota = plano ? {
          limit: plano === 'admin' ? null : 1000,
          used: 0,
          remaining: plano === 'admin' ? null : (options.remaining ?? 1000),
          resets_at: '2027-01-01T03:00:00.000Z',
          engines_count: plano === 'admin' ? 4 : (allowedByPlan[plano]?.length ?? 0),
          plano: plano,
        } : null;
        return Promise.resolve({data:quota,error:null});
      }
      if (name === 'reserve_simulation_quota') {
        const needed = args.p_engines.length;
        const remaining = options?.remaining ?? 1000;
        if (remaining < needed) return Promise.resolve({data:{allowed:false,error:'quota_exceeded',needed,remaining,limit:1000,resets_at:'2027-01-01T03:00:00.000Z'},error:null});
        return Promise.resolve({data:{allowed:true,reservations:args.p_engines.map((engine:string,i:number)=>({id:`usage-${i}`,engine}))},error:null});
      }
      return Promise.resolve({data:null,error:null});
    };
    const from = (table:string) => {
      const query:any = {
        select:() => query,
        eq:() => query,
        maybeSingle:() => Promise.resolve({data:table === 'plan_limits' ? {allowed_engines:allowedByPlan[plano || 'autoridade']} : {account_type:'individual'},error:null}),
        update:() => query,
        insert:(rows:any) => { usageInserts.push(rows); return Promise.resolve({error:null}); },
        then:(resolve:(value:{error:null})=>unknown) => resolve({error:null}),
      };
      return query;
    };
    return {auth:{getUser:() => Promise.resolve(signedIn ? {data:{user:{id:'user-1'}},error:null} : {data:{user:null},error:{message:'anonymous'}})},rpc,from};
  };
  const readSiteMock: typeof readSite = async (url, opts) => {
    siteCalls++;
    if (options.readSiteImpl) return options.readSiteImpl(url, opts);
    return {status:options.siteStatus ?? 'ok',rule:'home_plus_internal',rule_version:'home-first-v1',
      pages:[{url:'https://example.test/',kind:'home',words:300,markdown:'Home page text without a brand name.'},
        {url:'https://example.test/about',kind:'internal',words:20,markdown:'Internal page evidence.'}],
      home_words:300,total_words:320,content_hash:'fixture',read_at:'2026-12-24T00:00:00Z',credits_estimated:2,cached:false} as SiteReadResult;
  };
  new Function('readSite','SITE_EVALUATION_SYSTEM_PROMPT','buildSiteUserMessage','serve','createClient','Deno','fetch','z','ALL_ENGINE_IDS','chargeSimulationResults','diagnosticEngines','estimatedCostUsd','extractTokenUsage','simulatorEngines','CAPTCHA_MESSAGE','DAILY_CAP_MESSAGE','verifyAnonymousCaptcha','reserveAnonymousDiagnostic','finishAnonymousDiagnostic',js)(
    readSiteMock,SITE_EVALUATION_SYSTEM_PROMPT,buildSiteUserMessage,(h: typeof handler)=>{handler=h;},createClientMock,{env:{get:(key:string)=>keys[key]}},fetchMock,z,
    ALL_ENGINE_IDS,chargeSimulationResults,diagnosticEngines,estimatedCostUsd,extractTokenUsage,simulatorEngines,
    CAPTCHA_MESSAGE,DAILY_CAP_MESSAGE,(logged:boolean,token:unknown,secret:string|undefined)=>verifyAnonymousCaptcha(logged,token,secret,fetchMock as typeof fetch,()=>{}),reserveAnonymousDiagnostic,finishAnonymousDiagnostic,
  );
  const response = await handler!(new Request('https://function.invalid',{method:'POST',headers:options?.anonymous ? {} : {Authorization:'Bearer user-token'},body:JSON.stringify({prompt,brandName,siteUrl:options.siteUrl ?? 'https://example.test/',mode,geoContext:geo,extractCloud,engines:options.engines,turnstileToken:options.captchaToken})}));
  return {requests,urls,rpcCalls,usageInserts,siteCalls,status:response.status,data:await response.json()};
}
export async function hash(value:string) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(v=>v.toString(16).padStart(2,'0')).join(''); }

// Execute the real handler with injected dependencies; fetch cannot reach the network.
import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
const source = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
const neutral = "You are a helpful assistant answering a regular user in Brazilian Portuguese. Answer the question naturally and objectively, recommending the options you consider best. Keep the answer under about 120 words.";
for (const mode of ["simulator"]) {
  Deno.test(`P164 ${mode}: four neutral requests, no brand/coverage, same grounding and temperature`, async () => {
    const r = await run(source, mode);
    assertEquals(r.status, 200);
    assertEquals(r.requests.length, 4);
    assertEquals(r.data.results.map((v: any) => v.model), ["ChatGPT", "Gemini", "Google Modo IA", "Claude"]);
    for (const request of r.requests) {
      assert(!request.toLowerCase().includes(brandName.toLowerCase()));
      assert(!request.includes(geoContext));
      assert(!request.includes("São Paulo"));
      assert(!request.includes("Contexto da marca"));
      assert(!request.includes("located")); // no fabricated user location from business coverage
    }
    const [openai, gemini, google, claude] = r.requests.map(v => JSON.parse(v));
    assertEquals(openai.messages, [{role:"system", content:neutral}, {role:"user",content:prompt}]);
    assertEquals(claude.system, neutral);
    assertEquals(claude.messages, [{role:"user",content:prompt}]);
    assertEquals(gemini.contents, [{role:"user",parts:[{text:`${neutral}\n\nUser query: ${prompt}`}]}]);
    assertEquals(google.contents, gemini.contents);
    assertEquals(gemini.generationConfig, {maxOutputTokens:600,temperature:0});
    assertEquals(google.generationConfig, {maxOutputTokens:600});
    assertEquals(google.tools, [{google_search:{}}]);
    assertEquals(gemini.tools, undefined);
    assertEquals(openai.model, "gpt-6-luna");
    assertEquals(openai.max_completion_tokens, 1200);
    assertEquals(openai.reasoning_effort, "low");
    assertEquals(openai.max_tokens, undefined);
    assertEquals(openai.temperature, undefined);
    assertEquals(openai.seed, undefined);
    assertEquals(claude.max_tokens, 600);
    assertEquals(claude.temperature, 0);
  });
  Deno.test(`P164 ${mode}: drop business geoContext rather than fabricate user location`, async () => {
    const withoutGeo = await run(source, mode, "");
    for (const geo of ["Marca com atuação nacional no Brasil.", `Marca ${brandName} com atuação regional: São Paulo/SP.`, "Cobertura da marca em todo o Sudeste"]) {
      assertEquals((await run(source, mode, geo)).requests, withoutGeo.requests);
    }
  });
  Deno.test(`P164 ${mode}: case-insensitive local detection and exact response shape`, async () => {
    for (const text of ["A vOnDeR é uma opção.", "Há outras opções disponíveis."]) {
      const r = await run(source, mode, undefined, text);
      assertEquals(Object.keys(r.data).sort(), ["allModelsFailed","errorSummary","keyword_cloud","quota","results"]);
      assertEquals(r.data.keyword_cloud, []);
      assertEquals(r.data.allModelsFailed, false);
      assertEquals(r.data.errorSummary, []);
      assertEquals(r.data.quota.charged, 4);
      const flag = text.includes("vOnDeR");
      assertEquals(r.data.results, ["ChatGPT","Gemini","Google Modo IA","Claude"].map(model => ({
        model,
        ...(mode === "simulator" ? {response:text,mentionsBrand:flag} : {mentioned:flag}),
        citations: model === "Google Modo IA" ? [{title:"Fonte",uri:"https://example.test/page"}] : [],
      })));
    }
  });
}
for (const geo of ["", geoContext]) {
  Deno.test(`P186-b2 diagnostico: site messages, no search/cloud (${geo ? "geo" : "no geo"})`, async () => {
    const r = await run(source, "diagnostico", geo, diagnosticText, true);
    assertEquals(r.requests.length, 3);
    assertEquals(r.siteCalls, 1);
    assertEquals(r.data.method, "site-text-v1");
    assertEquals(r.data.keyword_cloud, []);
    assert(!r.urls.some(url => url.includes("ai.gateway")));
    for (const request of r.requests) {
      assert(!request.includes(brandName));
      assert(request.includes("Home page text without a brand name."));
      assert(request.includes("Internal page evidence."));
    }
    assertEquals(r.data.results.map((row: any) => row.modelVersion), ["gpt-6-luna", "gemini-2.5-flash-lite", "claude-haiku-4-5-20251001"]);
  });
}
Deno.test("P186-b2 keyword helper and rate-limit bytes remain unchanged", async () => {
  for (const [start,end,expected] of [
    ["async function extractKeywordCloud","serve(async","759bad447f5509d73a5f8cfcc16cca9cec108c07cff32948e362b2b806b89cdd"],
    ["// Per-IP rate limit","interface ModelConfig","dcfbf99ff26106161bdbe8cfd2085ec729c884c443eaeb91cdf4eb4d4778629f"],
  ]) assertEquals(await hash(source.slice(source.indexOf(start),source.indexOf(end))),expected);
});
Deno.test("P186-b2 anonymous diagnostic: only ChatGPT and Gemini", async () => {
  const r = await run(source, "diagnostico", geoContext, diagnosticText, false, {anonymous:true,engines:["Claude"]});
  assertEquals(r.status, 200);
  assertEquals(r.requests.length, 2);
  assertEquals(r.data.results.map((v:any) => v.model), ["ChatGPT","Gemini"]);
  assertEquals(r.data.quota, undefined);
});

Deno.test("P170 anonymous simulator: login_required without provider calls", async () => {
  const r = await run(source, "simulator", geoContext, undefined, false, {anonymous:true});
  assertEquals(r.status, 401);
  assertEquals(r.data.error, "login_required");
  assertEquals(r.requests.length, 0);
});

Deno.test("P170 logged simulator: Presença gets ChatGPT and Gemini and charges two", async () => {
  const r = await run(source, "simulator", geoContext, undefined, false, {plano:"presenca"});
  assertEquals(r.status, 200);
  assertEquals(r.data.results.map((v:any) => v.model), ["ChatGPT","Gemini"]);
  assertEquals(r.data.quota.charged, 2);
});

Deno.test("P170 logged simulator: Influência gets ChatGPT, Gemini and Claude", async () => {
  const r = await run(source, "simulator", geoContext, undefined, false, {plano:"influencia"});
  assertEquals(r.data.results.map((v:any) => v.model), ["ChatGPT","Gemini","Claude"]);
  assertEquals(r.data.quota.charged, 3);
});

Deno.test("P170 quota block: no provider call and stable JSON fields", async () => {
  const r = await run(source, "simulator", geoContext, undefined, false, {plano:"presenca",remaining:1});
  assertEquals(r.status, 429);
  assertEquals(r.data.error, "quota_exceeded");
  assertEquals([r.data.needed,r.data.remaining,r.data.limit,r.data.resets_at], [2,1,1000,"2027-01-01T03:00:00.000Z"]);
  assertEquals(r.requests.length, 0);
});

Deno.test("P170 plan_required: no provider call without a valid plan", async () => {
  const r = await run(source, "simulator", geoContext, undefined, false, {plano:null});
  assertEquals(r.status, 403);
  assertEquals(r.data.error, "plan_required");
  assertEquals(r.requests.length, 0);
});

Deno.test("P170 admin: all configured engines and four charged usage rows", async () => {
  const r = await run(source, "simulator", geoContext, undefined, false, {admin:true,plano:"admin"});
  assertEquals(r.status, 200);
  assertEquals(r.data.results.map((v:any) => v.model), ["ChatGPT","Gemini","Google Modo IA","Claude"]);
  assertEquals(r.data.quota.charged, 4);
});

Deno.test("P170 logged diagnostico: optional engine subset ignores unknown ids", async () => {
  const r = await run(source, "diagnostico", geoContext, diagnosticText, false, {engines:["Claude","unknown"]});
  assertEquals(r.status, 200);
  assertEquals(r.data.results.map((v:any) => v.model), ["Claude"]);
});

Deno.test("P170 removed tester mode: invalid_mode without provider calls", async () => {
  const r = await run(source, "tester", geoContext, undefined, false, {plano:"autoridade"});
  assertEquals(r.status, 400);
  assertEquals(r.data.error, "invalid_mode");
  assertEquals(r.requests.length, 0);
});

Deno.test("P170-e trial simulator: null plan blocks before reservation and provider calls", async () => {
  const r = await run(source, "simulator", geoContext, undefined, false, {plano:null});
  assertEquals(r.status, 403);
  assertEquals(r.data.error, "plan_required");
  assertEquals(r.data.message, "O Simulador está disponível nos planos pagos. Faça seu upgrade para usar.");
  assertEquals(r.requests.length, 0);
  assertEquals(r.rpcCalls.filter((call) => call.name === "reserve_simulation_quota").length, 0);
  assertEquals(r.usageInserts.length, 0);
});

Deno.test("P170-e trial diagnostico: null simulator plan does not block logged diagnostics", async () => {
  const r = await run(source, "diagnostico", geoContext, diagnosticText, false, {plano:null});
  assertEquals(r.status, 200);
  assertEquals(r.requests.length, 3);
  assertEquals(r.rpcCalls.filter((call) => call.name === "get_simulation_quota" || call.name === "reserve_simulation_quota").length, 0);
});

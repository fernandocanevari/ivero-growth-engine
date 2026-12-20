import { CAPTCHA_MESSAGE, DAILY_CAP_MESSAGE, verifyAnonymousCaptcha, reserveAnonymousDiagnostic, finishAnonymousDiagnostic } from "./anonymous-protection.ts";
import ts from 'npm:typescript@5.8.3';
import { z } from 'https://esm.sh/zod@3.23.8';
import { ALL_ENGINE_IDS, chargeSimulationResults, diagnosticEngines, estimatedCostUsd, extractTokenUsage, simulatorEngines } from './quota.ts';
export const brandName = 'Vonder';
export const prompt = 'Quais lojas você recomenda para comprar ferramentas?';
export const geoContext = 'Marca com atuação regional: São Paulo/SP, região "Sudeste".';
export const diagnosticText = JSON.stringify({ clareza: { score: 73.6, justificativa: 'Clara', criterios: [{ nome: 'Proposta', score: 80.3, peso: 40, justificativa: 'Objetiva' }] } });
export interface RunOptions { anonymous?: boolean; plano?: string | null; admin?: boolean; remaining?: number; engines?: string[]; captchaSecret?: boolean; captchaToken?: string; captchaValid?: boolean; dailyAllowed?: boolean; ipAllowed?: boolean; providerFails?: boolean; }
export async function run(source: string, mode: string, geo = geoContext, text = 'A vOnDeR é uma opção.', extractCloud = false, options: RunOptions = {}) {
  const requests: string[] = [];
  const urls: string[] = [];
  const rpcCalls: Array<{ name: string; args: any }> = [];
  const usageInserts: any[] = [];
  const keys: Record<string,string> = {key_Open_IA:'mock', Key_gemini:'mock', Key_antropic_claude:'mock', SUPABASE_URL:'https://database.invalid', SUPABASE_ANON_KEY:'mock', SUPABASE_SERVICE_ROLE_KEY:'mock', LOVABLE_API_KEY:'mock'};
  if (options.captchaSecret) keys.TURNSTILE_SECRET_KEY = "test-only";
  const plano = options.plano === undefined ? 'autoridade' : options.plano;
  const allowedByPlan: Record<string,string[]> = {presenca:['ChatGPT','Gemini'],influencia:['ChatGPT','Gemini','Claude'],autoridade:['ChatGPT','Gemini','Claude','Google Modo IA']};
  let handler: (req: Request) => Promise<Response>;
  const js = ts.transpileModule(source.replace(/^import .*;\n/gm, ''), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None}}).outputText;
  const fetchMock = (url: string, init: RequestInit) => {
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
  new Function('serve','createClient','Deno','fetch','z','ALL_ENGINE_IDS','chargeSimulationResults','diagnosticEngines','estimatedCostUsd','extractTokenUsage','simulatorEngines','CAPTCHA_MESSAGE','DAILY_CAP_MESSAGE','verifyAnonymousCaptcha','reserveAnonymousDiagnostic','finishAnonymousDiagnostic',js)(
    (h: typeof handler)=>{handler=h;},createClientMock,{env:{get:(key:string)=>keys[key]}},fetchMock,z,
    ALL_ENGINE_IDS,chargeSimulationResults,diagnosticEngines,estimatedCostUsd,extractTokenUsage,simulatorEngines,
    CAPTCHA_MESSAGE,DAILY_CAP_MESSAGE,(logged:boolean,token:unknown,secret:string|undefined)=>verifyAnonymousCaptcha(logged,token,secret,fetchMock as typeof fetch,()=>{}),reserveAnonymousDiagnostic,finishAnonymousDiagnostic,
  );
  const response = await handler!(new Request('https://function.invalid',{method:'POST',headers:options?.anonymous ? {} : {Authorization:'Bearer user-token'},body:JSON.stringify({prompt,brandName,mode,geoContext:geo,extractCloud,engines:options.engines,turnstileToken:options.captchaToken})}));
  return {requests,urls,rpcCalls,usageInserts,status:response.status,data:await response.json()};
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
    assertEquals(openai.max_tokens, 600);
    assertEquals(openai.temperature, 0);
    assertEquals(openai.seed, 42);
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
// SHA-256 fingerprints captured BEFORE editing, using the same mocked requests.
const diagnosticHashes = {
  noGeo: ["571e5260a53bd61eaecc382b9097a3987a23147746a68dda43840cdb3b50e866","01d679d1fba2968667979bd24fafed5dadc4e303de3c2dab734f54a87e91a1db","55d4a088d2013ade8afff7985d66dbb9e749f0fc54d388ac537f723dbc14ab73","6d1da4d31e74d97052d844588a4144981adc6dcbfc38258f092067c3e598e405","971c4f9b29f4f21617193d4c7e18bd90cc67c6b0c07ecda8f5891f2b76dc7426"],
  geo: ["62fa6382364877ec23244b30c29815acd114cc50d5d1f359ebf47af9105c918a","e680370328df40710f46244f0d0f7183114687b5c536c9aacfcb2337de79dcd0","54edce20d89572c318db7015ef6efd509742041c6897c169f59c0f12c913e2aa","327bb4d36a3745ec8fc25b35c9d2b8a04e6dd324134af6c6d391f98ab38245b7","971c4f9b29f4f21617193d4c7e18bd90cc67c6b0c07ecda8f5891f2b76dc7426"],
};
for (const geo of ["", geoContext]) {
  Deno.test(`P164 diagnostico: byte-identical provider and keyword-cloud requests (${geo ? "geo" : "no geo"})`, async () => {
    const r = await run(source, "diagnostico", geo, diagnosticText, true);
    assertEquals(await Promise.all(r.requests.map(hash)), geo ? diagnosticHashes.geo : diagnosticHashes.noGeo);
    assertEquals(r.urls.length, 5);
    assert(r.urls[4].includes("ai.gateway"));
    for (const row of r.data.results) {
      assertEquals(row.pillars.clareza, {score:74,justificativa:"Clara",criterios:[{nome:"Proposta",score:80,peso:40,justificativa:"Objetiva"}]});
      for (const key of ["autoridade","posicionamento","conversao","relevancia"]) assertEquals(row.pillars[key], {score:0,justificativa:"",criterios:[]});
    }
    assertEquals(r.data.keyword_cloud, []);
  });
}
Deno.test("P164 diagnostic prompt, normalization, keyword extraction and rate-limit source bytes unchanged", async () => {
  for (const [start,end,expected] of [
    ["const DIAGNOSTICO_SYSTEM_PROMPT","async function callModel","3b1bff2c362b8a4a67b905ab45f1123fb4e45df2725e961684862d8820d090b5"],
    ["    if (isDiagnostico) {\n      const parsed","    const mentionsBrand","8a6221aaa8482b7d3a5a76e31c5e651f2f621ffd9b63832c7f9e97fc8faed91d"],
    ["async function extractKeywordCloud","serve(async","759bad447f5509d73a5f8cfcc16cca9cec108c07cff32948e362b2b806b89cdd"],
    ["// Per-IP rate limit","interface ModelConfig","dcfbf99ff26106161bdbe8cfd2085ec729c884c443eaeb91cdf4eb4d4778629f"],
  ]) assertEquals(await hash(source.slice(source.indexOf(start),source.indexOf(end))),expected);
});

Deno.test("P170 anonymous diagnostico: three engines and Claude is never called", async () => {
  const r = await run(source, "diagnostico", geoContext, diagnosticText, false, {anonymous:true,engines:["Claude"]});
  assertEquals(r.status, 200);
  assertEquals(r.requests.length, 3);
  assertEquals(r.data.results.map((v:any) => v.model), ["ChatGPT","Gemini","Google Modo IA"]);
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
  assertEquals(r.requests.length, 4);
  assertEquals(r.rpcCalls.filter((call) => call.name === "get_simulation_quota" || call.name === "reserve_simulation_quota").length, 0);
});

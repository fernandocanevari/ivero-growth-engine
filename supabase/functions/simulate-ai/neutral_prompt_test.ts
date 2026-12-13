import ts from 'npm:typescript@5.8.3';
export const brandName = 'Vonder';
export const prompt = 'Quais lojas você recomenda para comprar ferramentas?';
export const geoContext = 'Marca com atuação regional: São Paulo/SP, região "Sudeste".';
export const diagnosticText = JSON.stringify({ clareza: { score: 73.6, justificativa: 'Clara', criterios: [{ nome: 'Proposta', score: 80.3, peso: 40, justificativa: 'Objetiva' }] } });
export async function run(source: string, mode: string, geo = geoContext, text = 'A vOnDeR é uma opção.', extractCloud = false) {
  const requests: string[] = [];
  const urls: string[] = [];
  const keys: Record<string,string> = {key_Open_IA:'mock', Key_gemini:'mock', Key_antropic_claude:'mock', SUPABASE_URL:'https://database.invalid', SUPABASE_SERVICE_ROLE_KEY:'mock', LOVABLE_API_KEY:'mock'};
  let handler: (req: Request) => Promise<Response>;
  const js = ts.transpileModule(source.replace(/^import .*;\n/gm, ''), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None}}).outputText;
  const fetchMock = (url: string, init: RequestInit) => {
    urls.push(url); requests.push(String(init.body));
    if (url.includes('ai.gateway')) return Promise.resolve(Response.json({choices:[{message:{tool_calls:[{function:{arguments:JSON.stringify({keywords:[]})}}]}}]}));
    return Promise.resolve(Response.json({choices:[{message:{content:text}}],content:[{text}],candidates:[{content:{parts:[{text}]},groundingMetadata:{groundingChunks:[{web:{title:'Fonte',uri:'https://example.test/page'}}]}}]}));
  };
  new Function('serve','createClient','Deno','fetch',js)((h: typeof handler)=>{handler=h;},()=>({rpc:()=>Promise.resolve({data:true,error:null})}),{env:{get:(key:string)=>keys[key]}},fetchMock);
  const response = await handler!(new Request('https://function.invalid',{method:'POST',body:JSON.stringify({prompt,brandName,mode,geoContext:geo,extractCloud})}));
  return {requests,urls,status:response.status,data:await response.json()};
}
export async function hash(value:string) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(v=>v.toString(16).padStart(2,'0')).join(''); }

// Execute the real handler with injected dependencies; fetch cannot reach the network.
import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
const source = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
const neutral = "You are a helpful assistant answering a regular user in Brazilian Portuguese. Answer the question naturally and objectively, recommending the options you consider best. Keep the answer under about 120 words.";
for (const mode of ["simulator", "tester"]) {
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
      assertEquals(Object.keys(r.data).sort(), ["allModelsFailed","errorSummary","keyword_cloud","results"]);
      assertEquals(r.data.keyword_cloud, []);
      assertEquals(r.data.allModelsFailed, false);
      assertEquals(r.data.errorSummary, []);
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

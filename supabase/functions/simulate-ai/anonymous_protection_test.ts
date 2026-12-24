import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { verifyAnonymousCaptcha, saoPauloDay, finishAnonymousDiagnostic } from "./anonymous-protection.ts";
import { run, diagnosticText } from "./neutral_prompt_test.ts";
const source = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
for (const token of [undefined, "", "invalid"]) Deno.test(`P172 missing/invalid captcha ${token}`, async () => {
  const r = await run(source, "diagnostico", "", diagnosticText, false, {anonymous:true,captchaSecret:true,captchaToken:token});
  assertEquals(r.status,403); assertEquals(r.data.error,"captcha_failed"); assertEquals(r.requests.length,0);
  assert(!r.rpcCalls.some(r=>r.name === "reserve_anonymous_diagnostic" || r.name === "check_and_increment_rate_limit"));
});
Deno.test("P172 valid token precedes IP, ceiling and AI", async () => {
  const r = await run(source,"diagnostico","",diagnosticText,false,{anonymous:true,captchaSecret:true,captchaToken:"valid",captchaValid:true});
  assertEquals(r.status,200); assertEquals(r.rpcCalls.map(v=>v.name),["siteverify","check_and_increment_rate_limit","reserve_anonymous_diagnostic","finish_anonymous_diagnostic"]);
  assertEquals(r.requests.length,2); assertEquals(r.rpcCalls.at(-1)?.args.p_success,true);
  assert(source.indexOf("const reservation = await reserveAnonymousDiagnostic") < source.indexOf("const usageByEngine: Record"));
});
Deno.test("P172 secret absent skips siteverify, preserving provider payloads", async () => {
  const r=await run(source,"diagnostico","",diagnosticText,false,{anonymous:true});
  assertEquals(r.status,200); assertEquals(r.requests.length,2); assert(!r.rpcCalls.some(v=>v.name==="siteverify"));
});
Deno.test("P172 logged users skip every public check even with secret", async () => {
  const a=await run(source,"diagnostico","",diagnosticText,false,{captchaSecret:true});
  const b=await run(source,"diagnostico","",diagnosticText,false,{});
  assertEquals(a.requests,b.requests); assertEquals(a.data,b.data);
  assert(!a.rpcCalls.some(v=>v.name.includes("anonymous")||v.name==="siteverify"));
});
Deno.test("P172 ceiling reached returns 429 before providers", async () => {
  const r=await run(source,"diagnostico","",diagnosticText,false,{anonymous:true,captchaSecret:true,captchaToken:"valid",captchaValid:true,dailyAllowed:false});
  assertEquals(r.status,429); assertEquals(r.data.error,"daily_cap_reached"); assertEquals(r.requests.length,0);
});
Deno.test("P172 IP limit unchanged and precedes ceiling", async () => {
  const r=await run(source,"diagnostico","",diagnosticText,false,{anonymous:true,ipAllowed:false});
  assertEquals(r.status,429); assertEquals(r.data.error,"rate_limit_exceeded"); assertEquals(r.requests.length,0);
  assert(!r.rpcCalls.some(v=>v.name==="reserve_anonymous_diagnostic"));
});
Deno.test("P172 failed diagnostic releases instead of counting", async () => {
  const r=await run(source,"diagnostico","",diagnosticText,false,{anonymous:true,providerFails:true});
  assertEquals(r.data.allModelsFailed,true); assertEquals(r.rpcCalls.at(-1)?.args,{p_id:"test-reservation",p_success:false});
});
Deno.test("P172 day resets at São Paulo midnight", () => {
  assertEquals(saoPauloDay(new Date("2026-12-21T02:59:59Z")),"2026-12-20");
  assertEquals(saoPauloDay(new Date("2026-12-21T03:00:00Z")),"2026-12-21");
});
Deno.test("P172 captcha network failure fails closed; logged skips fetch", async () => {
  let calls=0;
  const f=(async()=>{calls++;throw new Error("network");}) as typeof fetch;
  assertEquals(await verifyAnonymousCaptcha(false,"valid","test",f),false);
  assertEquals(await verifyAnonymousCaptcha(true,undefined,"test",f),true);
  assertEquals(calls,1);
});
Deno.test("P172 secret absence needs no token or external request", async () => {
  assertEquals(await verifyAnonymousCaptcha(false,undefined,undefined,(()=>{throw new Error("should not fetch");}) as typeof fetch),true);
});
Deno.test("P172 release errors propagate, allowing handler cleanup", async () => {
  let threw=false;
  try { await finishAnonymousDiagnostic({rpc:()=>({error:{message:"mock"}})},"test",false); } catch {threw=true;}
  assertEquals(threw,true);
});
Deno.test("P172 DB definition: atomic default 300, São Paulo day, failed release and private grants", async () => {
  const directory=new URL("../../migrations/",import.meta.url);
  let sql="";
  for await(const entry of Deno.readDir(directory)) if(entry.name.endsWith(".sql")) {
    const text=await Deno.readTextFile(new URL(entry.name,directory));
    if(text.includes("CREATE TABLE public.anonymous_diagnostic_config")) sql=text;
  }
  assert(sql.includes("daily_limit integer NOT NULL DEFAULT 300"));
  assert(sql.includes("AT TIME ZONE 'America/Sao_Paulo'"));
  assert(sql.includes("pg_advisory_xact_lock"));
  assert(sql.indexOf("pg_advisory_xact_lock")<sql.indexOf("SELECT count(*) INTO used"));
  assert(sql.includes("completed OR expires_at>now()"));
  assert(sql.includes("WHERE id=p_id AND NOT completed"));
  assert(sql.includes("REVOKE ALL ON public.anonymous_diagnostic_reservations FROM PUBLIC, anon, authenticated"));
  assert(sql.includes("ENABLE ROW LEVEL SECURITY"));
});

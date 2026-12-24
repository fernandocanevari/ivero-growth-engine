import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { FakeTime } from "https://deno.land/std@0.224.0/testing/time.ts";
import { run, diagnosticText } from "./neutral_prompt_test.ts";
const source = await Deno.readTextFile(new URL("./index.ts",import.meta.url));
for(const status of ["insufficient","inaccessible","busy","invalid_url"]) Deno.test(`P186-b2 unreadable ${status}: no models, usage or successful reservation`,async()=>{
 const r=await run(source,"diagnostico","",diagnosticText,false,{anonymous:true,siteStatus:status});
 assertEquals(r.status,200);assertEquals(r.requests,[]);assertEquals(r.usageInserts,[]);
 assertEquals(r.data.siteUnreadable,true);assertEquals(r.data.siteRead.status,status);
 assertEquals(r.data.results,[]);assertEquals(r.data.keyword_cloud,[]);assertEquals(r.data.allModelsFailed,false);
 assertEquals(r.rpcCalls.at(-1)?.args,{p_id:"test-reservation",p_success:false});
 assert(!JSON.stringify(r.data.siteRead).includes("markdown"));
});
Deno.test("P186-b2 no URL never reads",async()=>{
 const r=await run(source,"diagnostico","",diagnosticText,false,{siteUrl:" "});
 assertEquals(r.siteCalls,0);assertEquals(r.requests,[]);assertEquals(r.usageInserts,[]);assertEquals(r.data.siteRead.status,"no_url");
});
Deno.test("P186-b2 missing Firecrawl key releases anonymous reservation with 503",async()=>{
 const r=await run(source,"diagnostico","",diagnosticText,false,{anonymous:true,missingReaderKey:true});
 assertEquals(r.status,503);assertEquals(r.data.error,"reader_not_configured");assertEquals(r.siteCalls,0);assertEquals(r.requests,[]);
 assertEquals(r.rpcCalls.at(-1)?.args.p_success,false);
});
Deno.test("P186-b2 provider diagnostic shapes and identical site text",async()=>{
 const r=await run(source,"diagnostico","",diagnosticText,true);
 const [luna,gemini,claude]=r.requests.map(value=>JSON.parse(value));
 assertEquals(luna.model,"gpt-6-luna");assertEquals(luna.max_completion_tokens,4000);assertEquals(luna.reasoning_effort,"low");
 assertEquals(luna.temperature,undefined);assertEquals(luna.seed,undefined);assertEquals(luna.max_tokens,undefined);
 assertEquals(gemini.generationConfig,{maxOutputTokens:2500,temperature:0});assertEquals(gemini.tools,undefined);
 assertEquals(claude.max_tokens,2000);assertEquals(claude.temperature,0);
 assertEquals(claude.system,luna.messages[0].content);assertEquals(claude.messages[0].content,luna.messages[1].content);
 assertEquals(gemini.contents[0].parts[0].text,`${luna.messages[0].content}\n\nUser query: ${luna.messages[1].content}`);
 assertEquals(r.data.keyword_cloud,[]);assert(!r.urls.some(url=>url.includes("gateway")));
});
for(const text of ["","not json",JSON.stringify({clareza:{score:20,criterios:[]}})]) Deno.test(`P186-b2 Luna malformed output ${text}: failure, not score`,async()=>{
 const r=await run(source,"diagnostico","",text,false,{engines:["ChatGPT"]});
 assertEquals(r.data.results[0].error,true);assertEquals(r.data.results[0].modelVersion,"gpt-6-luna");assertEquals(r.data.allModelsFailed,true);
 assert(r.data.results[0].errorMessage.length>0);
});
Deno.test("P186-b2 simulator extractCloud true has unchanged requests and response",async()=>{
 const a=await run(source,"simulator","","Some options",false);
 const b=await run(source,"simulator","","Some options",true);
 assertEquals(a.requests,b.requests);assertEquals(a.data,b.data);assertEquals(b.siteCalls,0);
 assert(!b.urls.some(url=>url.includes("gateway")));
});
Deno.test("P186-b2 reader deadline: 40 seconds aborts injected fetch and releases reservation",async()=>{
 const time=new FakeTime();let aborted=false;let began=false;
 try {
  const pending=run(source,"diagnostico","",diagnosticText,false,{anonymous:true,
   readSiteImpl:async(_url,options)=>{began=true;await options!.fetch!("https://api.firecrawl.dev/v2/scrape",{});throw new Error("never");},
   fetchImpl:async(_url,init)=>await new Promise<Response>((_resolve,reject)=>{init?.signal?.addEventListener("abort",()=>{aborted=true;reject(new Error("aborted"));});}),
  });
  for(let i=0;i<30&&!began;i++)await Promise.resolve();assert(began);
  await time.tickAsync(39_999);assertEquals(aborted,false);await time.tickAsync(1);
  const r=await pending;assert(aborted);assertEquals(r.status,200);assertEquals(r.data.siteRead.status,"busy");
  assertEquals(r.data.siteUnreadable,true);assertEquals(r.usageInserts,[]);assertEquals(r.rpcCalls.at(-1)?.args.p_success,false);
 }finally{time.restore();}
});
Deno.test("P186-b2 model deadline: parallel fast engines survive slow Luna at 45 seconds",async()=>{
 const time=new FakeTime();const started:string[]=[];let aborted=false;
 try{
  const pending=run(source,"diagnostico","",diagnosticText,false,{fetchImpl:async(url,init)=>{
   started.push(String(url));if(String(url).includes("openai"))return await new Promise<Response>((_resolve,reject)=>{init?.signal?.addEventListener("abort",()=>{aborted=true;reject(new Error("aborted"));});});
   return Response.json({content:[{text:diagnosticText}],candidates:[{content:{parts:[{text:diagnosticText}]}}]});
  }});
  for(let i=0;i<50&&started.length<3;i++)await Promise.resolve();assertEquals(started.length,3);
  await time.tickAsync(44_999);assertEquals(aborted,false);await time.tickAsync(1);
  const r=await pending;assert(aborted);assertEquals(r.data.results[0].error,true);
  assertEquals(r.data.results.slice(1).map((row:any)=>!!row.error),[false,false]);assertEquals(r.data.allModelsFailed,false);
 }finally{time.restore();}
});

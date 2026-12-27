import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { verifyInterpretation,buildInterpretationPrompt,interpretAnswer,normalizeInterpretation,isAmbiguous,type InterpretationAnswer } from '../_shared/collection-interpretation.ts';
import { runInterpretationBatch,createInterpretationHandler } from './handler.ts';
import { COLLECTION_INTERPRETATION_RESERVED_USD } from '../_shared/collection-config.ts';
const answer=(changes:Partial<InterpretationAnswer>={}):InterpretationAnswer=>({answer_id:crypto.randomUUID(),interpretation_version:1,lease_created_at:'2026-12-26T12:00:00Z',text:'Beta oferece qualidade. Alpha tem preço baixo. Ivero em ivero.com.br oferece ótimo serviço.',brand_name:'Ivero',host:'ivero.com.br',sector:'Marketing',coverage_region:'Sudeste',competitors:[{name:'Beta',url:'beta.com.br'}],brand_in_text:true,domain_in_text:true,domain_in_sources:false,cited_in_text:true,...changes});
const payload=(changes:any={})=>({companies:[{name:'Alpha',quote:'Alpha tem preço baixo'},{name:'Beta',quote:'Beta oferece qualidade'}],tone:'positive',tone_quote:'oferece ótimo serviço',...changes});
const provider=(p:any,usage:any={input_tokens:1000,output_tokens:100})=>Response.json({content:[{type:'text',text:JSON.stringify(p)}],usage});
Deno.test('P191-b verifies order, competitor, tone and excludes brand',()=>{
 const a=answer(),r=verifyInterpretation(JSON.stringify(payload({companies:[...payload().companies,{name:'Ivero',quote:'Ivero'}]})),a);
 assertEquals(r.companies.map(c=>[c.name,c.position,c.is_registered_competitor]),[['Beta',1,true],['Alpha',2,false]]);assertEquals(r.tone,'positive');assertEquals(r.brand_reference,'not_asked');
});
Deno.test('P191-b rejects invented names and unverified quotes including tone',()=>{
 const r=verifyInterpretation(JSON.stringify(payload({companies:[{name:'Inventada',quote:'Beta'},{name:'Beta',quote:'Texto inexistente'}],tone_quote:'Tom inventado'})),answer());assertEquals(r.companies,[]);assertEquals(r.tone,null);assertEquals(r.discarded_unverified,3);
});
for(const brand of ['Casa Verde','Ivero'])for(const ref of ['yes','no','unclear'])Deno.test(`P191-b ambiguous ${brand} ${ref}`,()=>{
 const text=brand==='Casa Verde'?'construa uma casa verde':'Ivero atende clientes';const a=answer({brand_name:brand,text,domain_in_text:false,domain_in_sources:false});assert(isAmbiguous(a));
 const r=verifyInterpretation(JSON.stringify(payload({companies:[],brand_reference:ref,brand_quote:text,tone_quote:text})),a);assertEquals(r.brand_reference,ref);assertEquals(r.tone,ref==='yes'?'positive':null);
});
Deno.test('P191-b unverified brand reference becomes unclear',()=>{const r=verifyInterpretation(JSON.stringify(payload({brand_reference:'yes',brand_quote:'Inventado'})),answer({domain_in_text:false}));assertEquals(r.brand_reference,'unclear');assertEquals(r.tone,null);});
for(const flags of [{domain_in_text:true,domain_in_sources:false},{domain_in_text:false,domain_in_sources:true}])for(const good of [true,false])Deno.test(`P191-b evidenced site ${JSON.stringify(flags)} quote=${good}`,()=>{
 const a=answer(flags),r=verifyInterpretation(JSON.stringify(payload({tone_quote:good?'oferece ótimo serviço':'Inventado'})),a);assertEquals(r.brand_reference,'not_asked');assertEquals(r.tone,good?'positive':null);assert(!buildInterpretationPrompt(a).includes('Informe brand_reference yes'));
});
Deno.test('P191-b no mention means no tone',()=>{assertEquals(verifyInterpretation(JSON.stringify(payload()),answer({brand_in_text:false,domain_in_text:false,cited_in_text:false})).tone,null);});
Deno.test('P191-b company host next to name flags approved competitor',()=>{const a=answer({text:'Outra em beta.com.br oferece qualidade.',competitors:[{name:'Beta',url:'https://beta.com.br'}]});const r=verifyInterpretation(JSON.stringify(payload({companies:[{name:'Outra',quote:a.text}],tone:null})),a);assertEquals(r.companies[0].is_registered_competitor,true);});
Deno.test('P191-b prompt context and neutrality and no favored-brand instruction',async()=>{let calls=0;await interpretAnswer(answer(),'mock',{fetch:async(_u,i)=>{calls++;const p=JSON.parse(String(i?.body));for(const s of ['Ivero','ivero.com.br','Marketing','Sudeste','Beta'])assert(p.messages[0].content.includes(s));assert(p.messages[0].content.includes('Não favoreça nenhuma empresa'));assertEquals(p.model,'claude-haiku-4-5-20251001');return provider(payload());}});assertEquals(calls,1);});
Deno.test('P191-b cost uses usage',async()=>{const r=await interpretAnswer(answer(),'mock',{fetch:async()=>provider(payload())});assertEquals(r.status,'ok');assertEquals(r.cost_usd,.0015);assertEquals(COLLECTION_INTERPRETATION_RESERVED_USD,.05);});
for(const status of [429,500,503,400])Deno.test(`P191-b HTTP ${status} bounded retry`,async()=>{let n=0;const r=await interpretAnswer(answer(),'mock',{fetch:async()=>{n++;return Response.json({usage:{input_tokens:100,output_tokens:0}},{status});}});assertEquals(n,status===400?1:2);assertEquals(r.status,'failed');assertEquals(r.cost_usd,.0001*n);});
for(const raw of ['not json','{}'])Deno.test(`P191-b malformed ${raw} never retries`,async()=>{let n=0;const r=await interpretAnswer(answer(),'mock',{fetch:async()=>{n++;return Response.json({content:[{type:'text',text:raw}]});}});assertEquals(n,1);assertEquals(r.status,'failed');});
Deno.test('P191-b timeout retries exactly once',async()=>{let n=0;const r=await interpretAnswer(answer(),'mock',{timeout:1,fetch:(_u,i)=>{n++;return new Promise((_resolve,reject)=>i!.signal!.addEventListener('abort',()=>reject(new Error('aborted'))));}});assertEquals(n,2);assertEquals(r.error_code,'timeout');});
Deno.test('P191-b retry success accumulates failed request usage',async()=>{let n=0;const r=await interpretAnswer(answer(),'mock',{fetch:async()=>++n===1?Response.json({usage:{input_tokens:1000}},{status:429}):provider(payload())});assertEquals(n,2);assertEquals(r.cost_usd,.0025);});
for(const reason of ['limits_not_set','daily_cap','monthly_cap'])Deno.test(`P191-b ${reason} zero fetch calls`,async()=>{let n=0;const db={rpc:()=>Promise.resolve({data:{answers:[],reason}})};const r=await runInterpretationBatch(db,'mock',{fetch:async()=>{n++;throw new Error('must not call');}});assertEquals(r.reason,reason);assertEquals(n,0);});
Deno.test('P191-b overlapping invocations each answer called once',async()=>{
 const a=answer();let leased=false,calls=0,rows=0;const db={rpc:async(name:string)=>name==='claim_collection_interpretations'?{data:{answers:leased?[]:(leased=true,[a])}}:{data:{recorded:true},...(++rows,{})}};
 await Promise.all([runInterpretationBatch(db,'mock',{fetch:async()=>{calls++;return provider(payload());}}),runInterpretationBatch(db,'mock',{fetch:async()=>{calls++;return provider(payload());}})]);assertEquals(calls,1);assertEquals(rows,1);
});
Deno.test('P191-b batch never exceeds concurrency three',async()=>{const answers=Array.from({length:20},()=>answer());let active=0,max=0,calls=0,rows=0;const db={rpc:async(name:string)=>name==='claim_collection_interpretations'?{data:{answers}}:{data:{recorded:true},...(++rows,{})}};await runInterpretationBatch(db,'mock',{fetch:async()=>{calls++;max=Math.max(max,++active);await Promise.resolve();active--;return provider(payload());}});assertEquals(calls,20);assertEquals(rows,20);assert(max<=3);});
Deno.test('P191-b time budget stops starting new calls',async()=>{let clock=0,calls=0;const db={rpc:async(name:string)=>name==='claim_collection_interpretations'?{data:{answers:Array.from({length:20},()=>answer())}}:{data:{recorded:true}}};await runInterpretationBatch(db,'mock',{now:()=>clock,fetch:async()=>{calls++;clock=100001;return provider(payload());}});assertEquals(calls,1);});
for(const token of [undefined,'wrong','user','admin','service','cron'])Deno.test(`P191-b auth ${token}`,async()=>{
 let work:Promise<unknown>|undefined,calls=0;
 const db={rpc:async(name:string)=>({data:name==='verify_collection_cron_secret'?true:{answers:[],reason:'limits_not_set'}})};
 const caller={auth:{getClaims:async(t:string)=>t==='wrong'?{error:true}:{data:{claims:{sub:t}}}},rpc:async(_n:string,args:any)=>({data:args._user_id==='admin'})};
 const env=(k:string)=>({SUPABASE_URL:'https://mock.invalid',SUPABASE_SERVICE_ROLE_KEY:'service',SUPABASE_ANON_KEY:'anon',ANTHROPIC_API_KEY:'mock'} as any)[k];
 const headers:any=token==='cron'?{'x-collection-cron-secret':'mock'}:token?{Authorization:'Bearer '+token}:{};
 const r=await createInterpretationHandler({env,clientFactory:(_u,k)=>k==='service'?db:caller,waitUntil:p=>{work=p;},fetch:async()=>{calls++;throw new Error('no');}})(new Request('https://mock.invalid',{method:'POST',headers,body:'{}'}));
 assertEquals(r.status,token==='user'?403:token==='wrong'||!token?401:202);await work;assertEquals(calls,0);
});
Deno.test('P191-b missing key never leases or calls',async()=>{let claims=0;await runInterpretationBatch({rpc:()=>{claims++;}},undefined);assertEquals(claims,0);});
const fixtures: [string|null,string|null][] = JSON.parse(await Deno.readTextFile(new URL('./normalize.fixture.json',import.meta.url)));
for(const [s,expected] of fixtures)Deno.test(`P191-b normalize ${JSON.stringify(s)}`,()=>assertEquals(normalizeInterpretation(s),expected));

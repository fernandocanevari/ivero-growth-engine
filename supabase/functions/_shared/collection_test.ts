import { assertEquals, assert } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { runAllEngines, runChatGpt, runGoogleAi, runClaude, type EngineResult } from './vitrine-engines.ts';
import { buildCollectionPrompt, runCollectionCall } from './collection-engine.ts';
import { COLLECTION_CALL_TIMEOUT_MS, COLLECTION_CHUNK_LEASE_SECONDS, estimateCollectionCost } from './collection-config.ts';
import { authorizeCollection } from './collection-auth.ts';
import { createCollectionHandler } from './collection-handler.ts';
import { processCollectionChunk, schedulerTick, collectionStatus } from './collection-work.ts';

const ok = (engine:any='chatgpt'):EngineResult => ({engine,status:'ok',resposta_texto:'Uma resposta direta.',citations:[],custo_usd:0.01,duracao_ms:1,erro_msg:null});
async function mocked(fn:()=>Promise<void>) {
  const fetch=globalThis.fetch;
  const names=['key_Open_IA','Key_gemini','ANTHROPIC_API_KEY'];
  const env=names.map(name=>Deno.env.get(name));
  names.forEach(name=>Deno.env.set(name,'unit-test-only'));
  try {await fn();} finally {globalThis.fetch=fetch;names.forEach((name,i)=>env[i]===undefined?Deno.env.delete(name):Deno.env.set(name,env[i]!));}
}
Deno.test('P189 Vitrine default URLs headers methods and bodies equal pre-edit capture',async()=>{
  await mocked(async()=>{
    const requests:any[]=[];
    globalThis.fetch=async (url,init)=>{assertEquals(init?.signal,undefined);requests.push({url:String(url),method:init?.method,headers:init?.headers,body:JSON.parse(String(init?.body))});return Response.json({});};
    await runAllEngines({pergunta:'Onde comprar um tênis?',pais:'BR',idioma:'pt-BR',regiao:'São Paulo'});
    const expected=JSON.parse(await Deno.readTextFile(new URL('./collection-vitrine-requests.fixture.json',import.meta.url)));
    assertEquals(requests,expected);
  });
});
Deno.test('P189 prompt accepts only neutral question, no injected customer context',()=>{
  const question='Quais empresas ajudam a organizar tarefas de uma equipe?';
  const prompt=buildCollectionPrompt(question);
  for(const name of ['Ivero','Claro','Vivo','Natura','Apple','Magazine Luiza','claro.com.br','vivo.com.br','ivero.com']) assert(!prompt.toLowerCase().includes(name.toLowerCase()));
  assert(prompt.includes(question));assert(prompt.includes('200 palavras'));assert(prompt.includes('busca na web'));assert(prompt.includes('cite as fontes'));
  for(const banned of ['compra online','preço','loja onde comprar']) assert(!prompt.includes(banned));
  assertEquals(buildCollectionPrompt('Outra pergunta?').replace('Outra pergunta?',question),prompt);
});
Deno.test('P189 all engine overrides pass neutral prompt and signal with BR and no city',async()=>{
  await mocked(async()=>{
    const signal=new AbortController().signal;let calls=0;
    globalThis.fetch=async (_url,init)=>{
      calls++;assertEquals(init?.signal,signal);const body=JSON.parse(String(init?.body));
      assert(JSON.stringify(body).includes(buildCollectionPrompt('Pergunta neutra?').replaceAll('\n','\\n')));
      assert(!JSON.stringify(body).includes('city'));assert(!JSON.stringify(body).includes('compra online'));return Response.json({});
    };
    const ctx={pergunta:'Pergunta neutra?',pais:'BR',idioma:'pt-BR'};
    const options={promptOverride:buildCollectionPrompt(ctx.pergunta),signal};
    await runChatGpt(ctx,undefined,options);await runGoogleAi(ctx,options);await runClaude(ctx,options);assertEquals(calls,3);
  });
});
Deno.test('P189 timeout aborts each attempt, retries once, stops after second failure',async()=>{
  await mocked(async()=>{
    let calls=0,aborted=0;
    globalThis.fetch=(_url,init)=>{calls++;return new Promise((_resolve,reject)=>init!.signal!.addEventListener('abort',()=>{aborted++;reject(new DOMException('aborted','AbortError'));},{once:true}));};
    const result=await runCollectionCall('chatgpt','Pergunta neutra?',undefined,{timeoutMs:2});
    assertEquals(calls,2);assertEquals(aborted,2);assertEquals(result.status,'erro');
  });
});
for(const status of [429,500,503,400,401,403,422]) Deno.test(`P189 HTTP ${status} retry classification`,async()=>{
  await mocked(async()=>{
    let calls=0;globalThis.fetch=async()=>{calls++;return new Response('stub',{status});};
    const result=await runCollectionCall('chatgpt','Pergunta neutra?');assertEquals(calls,status===429||status>=500?2:1);assertEquals(result.status,'erro');
  });
});
Deno.test('P189 missing keys never fetch or retry',async()=>{
  await mocked(async()=>{Deno.env.delete('key_Open_IA');let calls=0;globalThis.fetch=async()=>{calls++;throw new Error('unexpected');};const result=await runCollectionCall('chatgpt','Pergunta neutra?');assertEquals(calls,0);assertEquals(result.status,'erro');});
});
Deno.test('P189 cost formula and review constants',()=>{
  assertEquals(COLLECTION_CALL_TIMEOUT_MS,75000);assertEquals(COLLECTION_CHUNK_LEASE_SECONDS,180);
  assertEquals(estimateCollectionCost(['chatgpt','google_ai'],5,3),1.5);
  assertEquals(estimateCollectionCost(['chatgpt','google_ai','claude'],5,3),3.375);
});
Deno.test('P189 actual retry costs are retained',async()=>{
  let calls=0;const result=await runCollectionCall('chatgpt','Pergunta?',undefined,{invoke:async()=>++calls===1?{...ok(),status:'erro',erro_msg:'HTTP 503: stub',custo_usd:0.02}:ok()});assertEquals(result.custo_usd,0.03);assertEquals(calls,2);
});
Deno.test('P189 completion status mapping',()=>{
  assertEquals(collectionStatus([{status:'ok'}]),'completed');assertEquals(collectionStatus([{status:'ok'},{status:'erro'}]),'partial');assertEquals(collectionStatus([{status:'erro'}]),'failed');assertEquals(collectionStatus([]),'failed');
});

// Minimal in-memory PostgREST stand-in: no database connection or real rows.
class MemoryDb {
  tables:Record<string,any[]>={collection_limits:[],collection_readings:[],collection_questions:[],collection_answers:[],collection_citations:[]};
  writes=0;rpcCalls:string[]=[];
  from(table:string) {
    const db=this;let filters:((r:any)=>boolean)[]=[];let operation='select';let payload:any;let options:any;let single=false;let columns='*';let limit=Infinity;let start=0;let end=Infinity;let order:any;
    const q:any={select(c='*'){columns=c;return q;},eq(k:string,v:any){filters.push(r=>r[k]===v);return q;},in(k:string,v:any[]){filters.push(r=>v.includes(r[k]));return q;},not(k:string,_op:string,v:any){filters.push(r=>v===null?r[k]!=null:r[k]!==v);return q;},order(k:string,o:any={}){order={k,...o};return q;},limit(n:number){limit=n;return q;},range(a:number,b:number){start=a;end=b;return q;},single(){single=true;return q;},maybeSingle(){single=true;return q;},update(p:any){operation='update';payload=p;return q;},upsert(p:any,o:any){operation='upsert';payload=p;options=o;return q;},insert(p:any){operation='insert';payload=p;return q;},then(resolve:any,reject:any){try {
      let rows=(db.tables[table]??[]).filter(r=>filters.every(f=>f(r)));
      if(operation==='update'){db.writes++;rows.forEach(r=>Object.assign(r,payload));}
      if(operation==='upsert'){assertEquals(options.ignoreDuplicates,true);assertEquals(options.onConflict,'reading_id,question_id,engine,repetition');const keys=options.onConflict.split(',');const exists=db.tables[table].some(r=>keys.every((k:string)=>r[k]===payload[k]));rows=[];if(!exists){db.writes++;const row={...payload,id:`answer-${db.tables[table].length}`};db.tables[table].push(row);rows=[row];}}
      if(operation==='insert'){db.writes++;db.tables[table].push(...(Array.isArray(payload)?payload:[payload]));rows=[];}
      if(order)rows=[...rows].sort((a,b)=>(String(a[order.k]).localeCompare(String(b[order.k])))*(order.ascending===false?-1:1));
      rows=rows.slice(start,Math.min(end+1,start+limit));
      if(columns!=='*')rows=rows.map(r=>Object.fromEntries(columns.split(',').map(k=>[k,r[k]])));
      return Promise.resolve({data:single?(rows[0]??null):rows,error:null}).then(resolve,reject);
    }catch(error){return Promise.reject(error).then(resolve,reject);}}};return q;
  }
  async rpc(name:string,args:any) {
    this.rpcCalls.push(name);
    const reading=this.tables.collection_readings.find(r=>r.id===args.p_reading_id);
    if(name==='claim_collection_chunk'){
      if(!reading || reading.status!=='running' || (reading.claimed_until && new Date(reading.claimed_until).getTime()>Date.now()))return {data:null,error:null};
      const question=this.tables.collection_questions.find(q=>q.brand_id===reading.brand_id && reading.engines.some((engine:string)=>Array.from({length:reading.repetitions},(_,i)=>i+1).some(repetition=>!this.tables.collection_answers.some(a=>a.reading_id===reading.id&&a.question_id===q.id&&a.engine===engine&&a.repetition===repetition))));
      if(!question)return {data:null,error:null};reading.claimed_until=new Date(Date.now()+180000).toISOString();this.writes++;return {data:question.id,error:null};
    }
    if(name==='finish_collection_reading'){Object.assign(reading,{status:args.p_status,cost_usd:args.p_cost_usd});this.writes++;return {data:null,error:null};}
    throw new Error('unexpected RPC');
  }
}
function seeded() {
  const db=new MemoryDb();db.tables.collection_readings=[{id:'r',brand_id:'b',user_id:'u',status:'running',engines:['chatgpt','google_ai','claude'],repetitions:3,questions_count:1,claimed_until:null,started_at:new Date().toISOString(),reserved_at:new Date().toISOString()}];db.tables.collection_questions=[{id:'q',brand_id:'b',ativo:true,confirmed_at:'confirmed',texto:'Pergunta neutra?'}];return db;
}
Deno.test('P189 chunk stores nine cells, failure isolated, citations mapped, lease cleared, re-run costs unchanged',async()=>{
  const db=seeded();let calls=0;
  const call:any=async(engine:any)=>{calls++;if(engine==='claude')throw new Error('stub failure');return {...ok(engine),model_version:'mock-model',citations:[{dominio:'example.com',url:'https://example.com',url_mascarada:false,posicao:1,produto_nome:'Source title'}]};};
  const progress=await processCollectionChunk(db,'r',call);assertEquals(calls,9);assertEquals(progress.status,'partial');assertEquals(progress.questions_done,1);assertEquals(db.tables.collection_answers.length,9);assertEquals(db.tables.collection_citations.length,6);assertEquals(db.tables.collection_citations[0].titulo,'Source title');assertEquals(db.tables.collection_readings[0].claimed_until,null);assertEquals(db.tables.collection_readings[0].cost_usd,0.06);
  await processCollectionChunk(db,'r',call);assertEquals(calls,9);assertEquals(db.tables.collection_answers.length,9);assertEquals(db.tables.collection_readings[0].cost_usd,0.06);
});
Deno.test('P189 claimed chunk skips pre-existing ok and error cells',async()=>{
  const db=seeded();db.tables.collection_answers=[{reading_id:'r',question_id:'q',engine:'chatgpt',repetition:1,status:'erro',custo_usd:0}];let calls=0;await processCollectionChunk(db,'r',async(engine)=>{calls++;return ok(engine);});assertEquals(calls,8);assertEquals(db.tables.collection_answers.length,9);
});
Deno.test('P189 simultaneous chunks pay once',async()=>{
  const db=seeded();let calls=0;await Promise.all([processCollectionChunk(db,'r',async(engine)=>{calls++;return ok(engine);}),processCollectionChunk(db,'r',async(engine)=>{calls++;return ok(engine);})]);assertEquals(calls,9);assertEquals(db.tables.collection_answers.length,9);
});
Deno.test('P189 NULL caps scheduler does only read and no provider calls',async()=>{
  const db=seeded();db.tables.collection_limits=[{plano:'presenca',daily_cost_cap_usd:null,monthly_cost_cap_usd:null}];let calls=0;assertEquals(await schedulerTick(db,{call:async()=>{calls++;return ok();}}),{reason:'limits_not_set'});assertEquals(db.writes,0);assertEquals(db.rpcCalls,[]);assertEquals(calls,0);
});
for(const hasOk of [true,false])Deno.test(`P189 stale reading closes ${hasOk?'partial':'failed'} without calls`,async()=>{
  const db=seeded();db.tables.collection_limits=[{plano:'presenca',daily_cost_cap_usd:1,monthly_cost_cap_usd:1}];db.tables.collection_readings[0].started_at=db.tables.collection_readings[0].reserved_at=new Date(0).toISOString();if(hasOk)db.tables.collection_answers=[{status:'ok',custo_usd:0.01,executado_em:new Date(0).toISOString(),reading_id:'r'}];let calls=0;const result=await schedulerTick(db,{now:46*60000,call:async()=>{calls++;return ok();}});assertEquals(result.status,hasOk?'partial':'failed');assertEquals(calls,0);
});
Deno.test('P189 auth rejects anonymous wrong token and non-admin; cron only scheduler',async()=>{
  const db={rpc:async(_name:string,args:any)=>({data:args.p_secret==='valid-test-secret',error:null})};
  const caller={auth:{getClaims:async(token:string)=>({data:token==='user'||token==='admin'?{claims:{sub:token}}:null,error:null})},rpc:async(_name:string,args:any)=>({data:args._user_id==='admin',error:null})};
  const request=(headers:any={})=>new Request('http://test',{method:'POST',headers});
  assertEquals(await authorizeCollection(request(),db,caller,'test-service',false),401);
  assertEquals(await authorizeCollection(request({Authorization:'Bearer wrong'}),db,caller,'test-service',false),401);
  assertEquals(await authorizeCollection(request({Authorization:'Bearer user'}),db,caller,'test-service',false),403);
  assertEquals(await authorizeCollection(request({Authorization:'Bearer admin'}),db,caller,'test-service',false),null);
  assertEquals(await authorizeCollection(request({Authorization:'Bearer test-service'}),db,caller,'test-service',false),null);
  assertEquals(await authorizeCollection(request({'x-collection-cron-secret':'valid-test-secret'}),db,caller,'test-service',false),401);
  assertEquals(await authorizeCollection(request({'x-collection-cron-secret':'wrong'}),db,caller,'test-service',true),401);
  assertEquals(await authorizeCollection(request(),db,caller,'test-service',true),401);
  assertEquals(await authorizeCollection(request({'x-collection-cron-secret':'valid-test-secret'}),db,caller,'test-service',true),null);
});
Deno.test('P189 scheduler responds 202 and registers background work, no answer returned',async()=>{
  let tick=0;let background:Promise<unknown>|undefined;
  const handler=createCollectionHandler(true,{env:key=>key==='SUPABASE_URL'?'http://stub':key==='SUPABASE_SERVICE_ROLE_KEY'?'test-service':'test-anon',clientFactory:(()=>({})) as any,tick:async()=>{tick++;return {reason:'limits_not_set'};},waitUntil:p=>{background=p;}});
  const response=await handler(new Request('http://test',{method:'POST',headers:{Authorization:'Bearer test-service'}}));assertEquals(response.status,202);assertEquals(await response.json(),{accepted:true});await background;assertEquals(tick,1);
});

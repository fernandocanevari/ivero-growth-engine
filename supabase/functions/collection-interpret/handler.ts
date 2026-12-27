import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { authorizeCollection } from '../_shared/collection-auth.ts';
import { interpretAnswer, type InterpretationAnswer } from '../_shared/collection-interpretation.ts';
import { COLLECTION_INTERPRETATION_BATCH_SIZE as BATCH, COLLECTION_INTERPRETATION_CONCURRENCY as CONCURRENCY, COLLECTION_INTERPRETATION_BUDGET_MS as BUDGET } from '../_shared/collection-config.ts';
const json=(data:unknown,status:number)=>new Response(JSON.stringify(data),{status,headers:{...corsHeaders,'Content-Type':'application/json'}});
export interface Dependencies {env?:(key:string)=>string|undefined;clientFactory?:(...args:any[])=>any;fetch?:typeof fetch;now?:()=>number;waitUntil?:(p:Promise<unknown>)=>void;timeout?:number;}
export async function runInterpretationBatch(db:any,key:string|undefined,deps:Dependencies={}) {
 const now=deps.now??Date.now,deadline=now()+BUDGET;
 // Check the key before leasing work; an unavailable provider never creates a failed attempt.
 if(!key)return {reason:'provider_unavailable',processed:0};
 const claim=await db.rpc('claim_collection_interpretations',{p_limit:BATCH});if(claim.error)throw new Error('claim_failed');
 const answers:InterpretationAnswer[]=claim.data?.answers??[];if(!answers.length)return {reason:claim.data?.reason,processed:0};
 let index=0,processed=0;
 async function worker(){while(index<answers.length&&now()<deadline){const a=answers[index++];const result=await interpretAnswer(a,key!,{fetch:deps.fetch,now,deadline,timeout:deps.timeout});
 const saved=await db.rpc('record_collection_interpretation',{p_answer_id:a.answer_id,p_version:a.interpretation_version,p_lease_created_at:a.lease_created_at,p_result:result});
 if(!saved.error&&saved.data?.recorded)processed++;
 }}
 await Promise.allSettled(Array.from({length:Math.min(CONCURRENCY,answers.length)},worker));
 // Unstarted leases expire naturally; no invented failed rows or extra provider calls.
 return {processed};
}
export function createInterpretationHandler(deps:Dependencies={}){return async(req:Request)=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:corsHeaders});if(req.method!=='POST')return json({error:'method_not_allowed'},405);
 const env=deps.env??((key:string)=>Deno.env.get(key)),url=env('SUPABASE_URL'),service=env('SUPABASE_SERVICE_ROLE_KEY'),anon=env('SUPABASE_ANON_KEY');
 if(!url||!service||!anon)return json({error:'server_config_missing'},503);
 const factory=deps.clientFactory??createClient,db=factory(url,service),caller=factory(url,anon,{global:{headers:{Authorization:req.headers.get('Authorization')??''}}});
 try{
 const rejected=await authorizeCollection(req,db,caller,service,true);if(rejected)return json({error:rejected===401?'login_required':'admin_required'},rejected);
 const body=await req.json().catch(()=>null);if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length)return json({error:'invalid_body'},400);
 const wait=deps.waitUntil??(globalThis as any).EdgeRuntime?.waitUntil?.bind((globalThis as any).EdgeRuntime);if(!wait)return json({error:'background_unavailable'},503);
 wait(runInterpretationBatch(db,env('ANTHROPIC_API_KEY')??env('Key_antropic_claude'),deps).catch(()=>undefined));return json({accepted:true},202);
 }catch{return json({error:'interpretation_failed'},500);}
};}

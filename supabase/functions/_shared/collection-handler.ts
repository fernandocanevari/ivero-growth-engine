import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'https://esm.sh/zod@3.23.8';
import { authorizeCollection } from './collection-auth.ts';
import { startCollection, processCollectionChunk, schedulerTick } from './collection-work.ts';

const inputSchema = z.discriminatedUnion('action',[
  z.object({action:z.literal('start'),brand_id:z.string().uuid(),trigger:z.literal('manual')}).strict(),
  z.object({action:z.literal('continue'),reading_id:z.string().uuid()}).strict(),
]);
const json = (data: unknown,status=200) => new Response(JSON.stringify(data),{
  status, headers:{...corsHeaders,'Content-Type':'application/json'},
});
type Dependencies = {
  env?: (key:string)=>string|undefined;
  clientFactory?: typeof createClient;
  start?: typeof startCollection;
  chunk?: typeof processCollectionChunk;
  tick?: typeof schedulerTick;
  waitUntil?: (promise:Promise<unknown>)=>void;
};
export function createCollectionHandler(scheduler:boolean,dependencies:Dependencies={}) {
  return async (req:Request):Promise<Response> => {
    if(req.method==='OPTIONS') return new Response('ok',{headers:corsHeaders});
    if(req.method!=='POST') return json({error:'method_not_allowed'},405);
    const env=dependencies.env ?? ((key:string)=>Deno.env.get(key));
    const url=env('SUPABASE_URL'),serviceKey=env('SUPABASE_SERVICE_ROLE_KEY'),anon=env('SUPABASE_ANON_KEY');
    if(!url || !serviceKey || !anon) return json({error:'server_config_missing'},503);
    const factory=dependencies.clientFactory ?? createClient;
    const db=factory(url,serviceKey);
    const caller=factory(url,anon,{global:{headers:{Authorization:req.headers.get('Authorization') ?? ''}}});
    try {
      const rejected=await authorizeCollection(req,db,caller,serviceKey,scheduler);
      if(rejected) return json({error:rejected===401?'login_required':'admin_required'},rejected);
      if(scheduler) {
        const wait=dependencies.waitUntil ?? (globalThis as any).EdgeRuntime?.waitUntil?.bind((globalThis as any).EdgeRuntime);
        if(!wait) return json({error:'background_unavailable'},503);
        wait((dependencies.tick ?? schedulerTick)(db).catch(()=>undefined));
        return json({accepted:true},202);
      }
      const parsed=inputSchema.safeParse(await req.json().catch(()=>null));
      if(!parsed.success) return json({error:'invalid_body'},400);
      const body=parsed.data;
      const result=body.action==='start'
        ? await (dependencies.start ?? startCollection)(db,body.brand_id,body.trigger)
        : await (dependencies.chunk ?? processCollectionChunk)(db,body.reading_id);
      return json(result);
    } catch { return json({error:'collection_failed'},500); }
  };
}

import { beforeEach, expect, it, vi } from "vitest";
const mocks=vi.hoisted(()=>({from:vi.fn(),trigger:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:mocks.from}}));
vi.mock("@/lib/action-plan-trigger",()=>({triggerActionPlanGeneration:mocks.trigger}));
vi.mock("@/lib/brand-scope",()=>({getBrandScope:async()=>null,applyBrandFilter:(q:any)=>q,brandWriteFields:()=>({})}));
import { adoptPreviewSnapshot } from "./existing-diagnostic";
beforeEach(()=>{vi.clearAllMocks();sessionStorage.clear();});
for(const method of ["site-text-v1",undefined])it(`signup adoption preserves ${method ?? "legacy null"} metadata`,async()=>{
 const siteRead={status:"ok",content_hash:"fixture",pages:[]};const inserts:Array<{table:string,row:any}>=[];
 const payload={geoScore:60,siteUrl:"https://example.test",radar:[],pillarDetails:[],...(method?{method,site_read:siteRead}:{})};
 sessionStorage.setItem("ivero:lastDiagnostic",JSON.stringify(payload));
 mocks.from.mockImplementation((table:string)=>{
  const q:any={select:()=>q,eq:()=>q,then:(resolve:any)=>resolve({count:0,error:null}),maybeSingle:async()=>({data:{id:"fake"},error:null}),insert:(row:any)=>{inserts.push({table,row});return q;}};return q;
 });
 expect(await adoptPreviewSnapshot("fake-user")).toEqual({status:"adopted"});
 expect(inserts[0]).toMatchObject({table:"audit_reports",row:{method:method??null,site_read:method?siteRead:null}});
 expect(inserts[1]).toMatchObject({table:"analysis_history",row:{method:method??null}});
});

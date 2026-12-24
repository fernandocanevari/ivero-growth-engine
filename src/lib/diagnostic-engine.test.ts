import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ invoke:vi.fn(), from:vi.fn(), trigger:vi.fn() }));
vi.mock("@/integrations/supabase/client",()=>({supabase:{functions:{invoke:mocks.invoke},from:mocks.from}}));
vi.mock("@/lib/action-plan-trigger",()=>({triggerActionPlanGeneration:mocks.trigger}));
vi.mock("@/lib/brand-scope",()=>({getBrandScope:async()=>null,brandWriteFields:()=>({})}));
import { runDiagnostic, persistDiagnostic, buildAnalysisHistoryRow, siteUnreadableMessage, type DiagnosticSuccess } from "./diagnostic-engine";
const siteRead={status:"ok",rule:"home_only",rule_version:"home-first-v1",pages:[{url:"https://example.test",kind:"home",words:300}],home_words:300,total_words:300,content_hash:"abc",read_at:"2026-12-24T00:00:00Z",credits_estimated:1,cached:false};
const pillars=Object.fromEntries(["clareza","autoridade","conversao","posicionamento","relevancia"].map(key=>[key,{score:60,criterios:[]}]));
beforeEach(()=>{vi.clearAllMocks();sessionStorage.clear();});
describe("site-text diagnostic",()=>{
 it("sends siteUrl and returns method and reading metadata",async()=>{
  mocks.invoke.mockResolvedValue({data:{results:[{model:"ChatGPT",pillars}],method:"site-text-v1",siteRead},error:null});
  const result=await runDiagnostic("Display brand","https://example.test");
  expect(mocks.invoke).toHaveBeenCalledWith("simulate-ai",{body:expect.objectContaining({siteUrl:"https://example.test",brandName:"Display brand",mode:"diagnostico"})});
  expect(result).toMatchObject({ok:true,method:"site-text-v1",siteRead,overallScore:60});
 });
 for(const status of ["busy","invalid_url","insufficient","no_url","inaccessible"])it(`maps unreadable ${status} without retry`,async()=>{
  mocks.invoke.mockResolvedValue({data:{siteUnreadable:true,siteRead:{status},results:[]},error:null});
  expect(await runDiagnostic("Brand","https://example.test")).toEqual({ok:false,reason:"site_unreadable",siteStatus:status,failureSummary:[]});
  expect(mocks.invoke).toHaveBeenCalledTimes(1);
 });
 it("retains one transport retry",async()=>{
  vi.useFakeTimers();try{
   mocks.invoke.mockResolvedValueOnce({data:null,error:{message:"transport"}}).mockResolvedValueOnce({data:{results:[],allModelsFailed:true,errorSummary:[]},error:null});
   const pending=runDiagnostic("Brand","https://example.test");await vi.advanceTimersByTimeAsync(2000);
   expect(await pending).toEqual({ok:false,failureSummary:[]});expect(mocks.invoke).toHaveBeenCalledTimes(2);
  }finally{vi.useRealTimers();}
 });
 it("persists method and site_read in audit, method in history and both in session snapshot",async()=>{
  const inserts:Array<{table:string,row:any}>=[];
  mocks.from.mockImplementation((table:string)=>({insert:(row:any)=>{inserts.push({table,row});return {select:()=>({maybeSingle:async()=>({data:{id:"fake-audit"},error:null})}),then:(resolve:any)=>resolve({error:null})};}}));
  const result:DiagnosticSuccess={ok:true,method:"site-text-v1",siteRead,overallScore:60,radar:[],pillarDetails:[],keywordCloud:[],modelsOk:["ChatGPT"],engines:[],partialFailures:0,totalModels:1};
  await persistDiagnostic({userId:"fake-user",siteUrl:"https://example.test",source:"reanalise",result,writeAnalysisHistory:true});
  expect(inserts[0]).toMatchObject({table:"audit_reports",row:{method:"site-text-v1",site_read:siteRead}});
  expect(inserts[1]).toMatchObject({table:"analysis_history",row:{method:"site-text-v1"}});
  expect(JSON.parse(sessionStorage.getItem("ivero:lastDiagnostic")!)).toMatchObject({method:"site-text-v1",site_read:siteRead});
 });
 it("legacy history keeps null method",()=>{
  expect(buildAnalysisHistoryRow({userId:"fake",source:"preview",overallScore:60,radar:[]})).toHaveProperty("method",null);
 });
 it("returns warm guidance for each reader status",()=>{
  expect(siteUnreadableMessage("busy")).toContain("ocupado agora");
  expect(siteUnreadableMessage("insufficient")).toContain("pouco texto");
  for(const status of ["no_url","invalid_url","inaccessible"])expect(siteUnreadableMessage(status)).toContain("Perfil da marca");
 });
});

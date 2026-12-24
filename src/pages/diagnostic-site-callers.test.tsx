import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const mocks=vi.hoisted(()=>({run:vi.fn(),persist:vi.fn(),toast:vi.fn(),invoke:vi.fn(),insert:vi.fn(),from:vi.fn()}));
vi.mock("@/lib/diagnostic-engine",async(importOriginal)=>({...await importOriginal<any>(),runDiagnostic:mocks.run,persistDiagnostic:mocks.persist}));
vi.mock("sonner",()=>({toast:{error:mocks.toast,success:vi.fn()}}));
vi.mock("@/hooks/useBrandSettings",()=>({useBrandSettings:()=>({data:{brand_name:"Display brand",website:"https://example.test"},isLoading:false})}));
vi.mock("@/hooks/useAnalysisHistory",()=>({useAnalysisHistory:()=>({history:[],canReanalyze:true,daysRemaining:0,daysSinceLast:null})}));
vi.mock("@/hooks/useAuditReports",()=>({useAuditReports:()=>({reports:[],isLoading:false})}));
vi.mock("@/hooks/useAuthUserId",()=>({useAuthUserId:()=>({userId:"fake-user"})}));
vi.mock("@/hooks/useOnboardingResponses",()=>({useOnboardingResponses:()=>({data:{p3_maior_risco:"unknown"},isLoading:false})}));
vi.mock("@/hooks/useAccountType",()=>({useAccountType:()=>({isAgency:false})}));
vi.mock("@/lib/existing-diagnostic",()=>({resolveExistingDiagnostic:async()=>null,readSessionSnapshot:()=>null}));
vi.mock("@/lib/brand-scope",()=>({getBrandScope:async()=>null,brandWriteFields:()=>({})}));
vi.mock("@/hooks/usePublicBotCheck",()=>({usePublicBotCheck:()=>({isLoggedIn:true,token:null,reset:vi.fn()})}));
vi.mock("@/lib/analytics",()=>({track:vi.fn(),identifyLead:vi.fn()}));
vi.mock("@/components/ui/search-scan",()=>({SearchScan:()=>null}));
vi.mock("framer-motion",()=>({motion:new Proxy({},{get:(_target,tag)=>({children,...props}:any)=>React.createElement(String(tag),Object.fromEntries(Object.entries(props).filter(([key])=>!["initial","animate","exit","transition","whileHover","whileInView","viewport"].includes(key))),children)}),AnimatePresence:({children}:any)=>children,useInView:()=>true}));
vi.mock("recharts",()=>({ResponsiveContainer:()=>null,RadarChart:()=>null,PolarGrid:()=>null,PolarAngleAxis:()=>null,PolarRadiusAxis:()=>null,Radar:()=>null,LineChart:()=>null,Line:()=>null,XAxis:()=>null,YAxis:()=>null,CartesianGrid:()=>null,Tooltip:()=>null}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{auth:{getUser:async()=>({data:{user:{id:"fake-user"}}})},from:(table:string)=>mocks.from(table),functions:{invoke:mocks.invoke}}}));
import { ReanalyzeCard } from "@/components/dashboard/ReanalyzeCard";
import DiagnosticoPage from "./dashboard/DiagnosticoPage";
import OnboardingDiagnosticoPlaceholderPage from "./OnboardingDiagnosticoPlaceholderPage";
import PreviewPage from "./PreviewPage";
function mount(children:React.ReactNode,path="/dashboard"){
 return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter initialEntries={[path]}>{children}</MemoryRouter></QueryClientProvider>);
}
beforeEach(()=>{
 vi.clearAllMocks();sessionStorage.clear();
 mocks.run.mockResolvedValue({ok:false,reason:"site_unreadable",siteStatus:"busy",failureSummary:[]});
 mocks.invoke.mockResolvedValue({data:{siteUnreadable:true,siteRead:{status:"busy"},results:[]},error:null});
 mocks.from.mockImplementation(()=>{const q:any={select:()=>q,eq:()=>q,update:()=>q,maybeSingle:async()=>({data:{brand_name:"Display brand",website:"https://example.test"},error:null}),then:(resolve:any)=>resolve({error:null}),insert:mocks.insert};return q;});
});
afterEach(()=>{cleanup();vi.useRealTimers();});
it("ReanalyzeCard passes saved website and shows site guidance without persistence",async()=>{
 mount(<ReanalyzeCard/>);fireEvent.click(screen.getByRole("button",{name:"Realizar nova análise"}));
 await waitFor(()=>expect(mocks.toast).toHaveBeenCalledWith("O leitor de sites está ocupado agora. Tente de novo em alguns minutos."));
 expect(mocks.run).toHaveBeenCalledWith("Display brand","https://example.test");expect(mocks.persist).not.toHaveBeenCalled();expect(mocks.insert).not.toHaveBeenCalled();
});
it("DiagnosticoPage reanalysis handles unreadable site without a new history row",async()=>{
 mount(<DiagnosticoPage snapshotOverride={{pillarDetails:[],radar:[{subject:"Clareza",value:60,fullMark:100}],overallScore:60}}/>);
 fireEvent.click(screen.getByRole("button",{name:"Realizar nova análise"}));
 await waitFor(()=>expect(mocks.toast).toHaveBeenCalledWith("O leitor de sites está ocupado agora. Tente de novo em alguns minutos."));
 expect(mocks.run).toHaveBeenCalledWith("Display brand","https://example.test");expect(mocks.persist).not.toHaveBeenCalled();expect(mocks.insert).not.toHaveBeenCalled();
});
it("onboarding renders site error, correction link and retry without saving diagnostic",async()=>{
 vi.useFakeTimers();mount(<OnboardingDiagnosticoPlaceholderPage/>);
 await act(async()=>{await vi.advanceTimersByTimeAsync(4500);});
 expect(screen.getByText("O leitor de sites está ocupado agora. Tente de novo em alguns minutos.")).toBeInTheDocument();
 expect(screen.getByRole("link",{name:"Corrigir endereço do site"})).toHaveAttribute("href","/dashboard/configuracoes");
 expect(screen.getByRole("button",{name:"Tentar novamente"})).toBeInTheDocument();
 expect(mocks.run).toHaveBeenCalledWith("Display brand","https://example.test");expect(mocks.persist).not.toHaveBeenCalled();expect(mocks.insert).not.toHaveBeenCalled();
});
it("Preview uses query website, renders unreadable guidance and saves no snapshot or audit",async()=>{
 vi.useFakeTimers();mount(<PreviewPage/>,"/preview?url=https%3A%2F%2Fexample.test");
 await act(async()=>{await vi.advanceTimersByTimeAsync(10_500);});
 expect(screen.getByText("O leitor de sites está ocupado agora. Tente de novo em alguns minutos.")).toBeInTheDocument();
 expect(screen.getByRole("link",{name:"Corrigir endereço do site"})).toHaveAttribute("href","/dashboard/configuracoes");
 expect(mocks.invoke).toHaveBeenCalledWith("simulate-ai",{body:expect.objectContaining({siteUrl:"https://example.test",mode:"diagnostico"})});
 expect(sessionStorage.getItem("ivero:lastDiagnostic")).toBeNull();expect(mocks.insert).not.toHaveBeenCalled();
});

import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
const state=vi.hoisted(()=>({reports:[] as any[],history:[] as any[],invoke:vi.fn(),from:vi.fn()}));
vi.mock("@/hooks/useBrandSettings",()=>({useBrandSettings:()=>({data:{brand_name:"Example",website:"https://example.test"},isLoading:false})}));
vi.mock("@/hooks/useAuditReports",()=>({useAuditReports:()=>({reports:state.reports,isLoading:false})}));
vi.mock("@/hooks/useAnalysisHistory",()=>({useAnalysisHistory:()=>({history:state.history,canReanalyze:true,daysRemaining:0,daysSinceLast:null,isLoading:false})}));
vi.mock("@/hooks/useAuthUserId",()=>({useAuthUserId:()=>({userId:"fake"})}));
vi.mock("@/lib/analytics",()=>({track:vi.fn(),identifyLead:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{functions:{invoke:state.invoke},from:state.from}}));
vi.mock("framer-motion",()=>({motion:new Proxy({},{get:(_t,tag)=>React.forwardRef(({children,...props}:any,ref:any)=>React.createElement(String(tag),{...Object.fromEntries(Object.entries(props).filter(([k])=>!["initial","animate","exit","transition","whileHover","whileInView","viewport"].includes(k))),ref},children))}),AnimatePresence:({children}:any)=>children,useInView:()=>true}));
vi.mock("recharts",()=>({ResponsiveContainer:({children}:any)=><div>{children}</div>,RadarChart:({children}:any)=><div>{children}</div>,PolarGrid:()=>null,PolarAngleAxis:()=>null,PolarRadiusAxis:()=>null,Radar:()=>null,LineChart:({children}:any)=><div>{children}</div>,Line:()=>null,XAxis:()=>null,YAxis:()=>null,CartesianGrid:()=>null,Tooltip:()=>null,Legend:()=>null,ReferenceLine:({x,strokeDasharray,label}:any)=><div data-testid="method-reference" data-x={x} data-dash={strokeDasharray}>{label.value}</div>}));
import { DiagnosticReport, getScoreBand as previewBand, getScoreLevel as previewLevel } from "./PreviewPage";
import DiagnosticoPage, { getScoreBand as dashboardBand, getScoreLevel as dashboardLevel } from "./dashboard/DiagnosticoPage";
import PilaresPage from "./dashboard/PilaresPage";
import { buildPillarDetails, type PillarAnalysis } from "@/lib/diagnostic-engine";
import { AUTHORITY_EXPLANATION, METHOD_MARKER, METHOD_NOTE } from "@/lib/diagnostic-copy";
const site={status:"ok",rule:"home",rule_version:"home-first-v1",pages:[{url:"https://example.test",kind:"home",words:500}],home_words:500,total_words:500,content_hash:"hash",read_at:"2026-12-24T12:00:00Z",credits_estimated:1,cached:false};
const analysis:PillarAnalysis[]=["Clareza","Autoridade","Conversão","Posicionamento","Relevância"].map((name,i)=>({name,score:60+i,radarValue:60+i,mentions:0,hasData:true,criterios:[{nome:"Prova",score:75,peso:1,justificativa:`Texto real ${name}`}],aiDetails:[]}));
const details=buildPillarDetails(analysis),radar=analysis.map(p=>({subject:p.name,value:p.score,fullMark:100}));
const report={id:"fake",created_at:"2026-12-24T12:00:00Z",overall_score:62,pillar_details:details,radar_data:radar,site_read:site};
function mount(child:React.ReactNode,path="/dashboard") {return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter initialEntries={[path]}>{child}</MemoryRouter></QueryClientProvider>);}
beforeEach(()=>{vi.clearAllMocks();sessionStorage.clear();state.reports=[report];state.history=[];state.from.mockImplementation(()=>{throw Error("No database requests permitted in copy tests");});state.invoke.mockImplementation(()=>{throw Error("No diagnostic runs permitted in copy tests");});});
afterEach(cleanup);
it("badge and level use the same labels and boundaries for all 0–100 scores in both screens",()=>{
 for(let score=0;score<=100;score++){expect(previewLevel(score)).toMatchObject(previewBand(score));expect(dashboardLevel(score)).toMatchObject(dashboardBand(score));expect(previewLevel(score).message).not.toMatch(/recomend|competitiv|cita/);expect(dashboardLevel(score).message).not.toMatch(/recomend|competitiv|cita/);}
 expect([39,40,59,60,79,80].map(previewBand).map(b=>b.label)).toEqual(["Crítico","Insuficiente","Insuficiente","Sólido","Sólido","Referência"]);
 expect([59,60,74,75,89,90].map(dashboardBand).map(b=>b.label)).toEqual(["Insuficiente","Moderado","Moderado","Sólido","Sólido","Referência"]);
});
it("Preview uses the exact engine pillar builder instead of a drifting duplicate",()=>{
 const source=readFileSync("src/pages/PreviewPage.tsx","utf8");expect(source).toMatch(/import \{[^}]*buildPillarDetails[^}]*\} from "@\/lib\/diagnostic-engine"/);expect(source).not.toMatch(/function buildPillarDetails|const pillarConfig/);
 mount(<DiagnosticReport siteUrl="example.test" geoScore={62} aiEngines={[{name:"ChatGPT",found:false}]} dynamicRadarData={radar} dynamicPillarDetails={details}/>);
 expect(screen.getByText(details[0].summary,{exact:true})).toBeInTheDocument();expect(state.invoke).not.toHaveBeenCalled();expect(state.from).not.toHaveBeenCalled();
});
it("Preview chips use neutral evaluation checks, display errors and never use found as presence",()=>{
 mount(<DiagnosticReport siteUrl="example.test" geoScore={62} siteRead={site} aiEngines={[{name:"ChatGPT",found:false},{name:"Gemini",found:true,error:true},{name:["Google","Modo","IA"].join(" "),found:true}]} dynamicRadarData={radar} dynamicPillarDetails={details}/>);
 const title=screen.getByText("IAs que avaliaram o texto",{exact:true});const row=title.parentElement!;
 expect(within(row).getByText("ChatGPT",{exact:true})).toBeInTheDocument();expect(within(row).getByLabelText("avaliou")).toBeInTheDocument();expect(within(row).getByText("não respondeu",{exact:true})).toBeInTheDocument();expect(row.textContent).not.toMatch(/presença|mencion|recomend|Google/);
 expect(screen.getByText("Li o seu site e 1 IA avaliou o texto. Veja como ele está preparado para elas.",{exact:true})).toBeInTheDocument();expect(screen.getByText("Leitura de 24/12/2026 · 1 página · 500 palavras",{exact:true})).toBeInTheDocument();expect(screen.getByText("0 pontos críticos",{exact:true})).toBeInTheDocument();
});
it("renders Autoridade provisional explanation in locked Preview",()=>{
 mount(<DiagnosticReport siteUrl="example.test" geoScore={62} aiEngines={[{name:"ChatGPT",found:false}]} dynamicRadarData={radar} dynamicPillarDetails={details}/>);expect(screen.getByText(AUTHORITY_EXPLANATION,{exact:true})).toBeInTheDocument();
});
it("renders Autoridade provisional explanation and real criterion in dashboard",()=>{
 mount(<DiagnosticoPage/>);expect(screen.getByText(AUTHORITY_EXPLANATION,{exact:true})).toBeInTheDocument();expect(screen.getAllByText("Texto real Autoridade",{exact:true})).toHaveLength(2);expect(screen.getByText(/Os pilares que mais seguram a nota são Clareza e Autoridade/)).toBeInTheDocument();expect(state.invoke).not.toHaveBeenCalled();expect(state.from).not.toHaveBeenCalled();
});
for(const mixed of [true,false]) for(const Page of [DiagnosticoPage,PilaresPage]) it(`${Page.name} renders dashed chart marker only for ${mixed?"mixed":"single"} methods`,()=>{
 state.history=[{id:"1",created_at:"2026-11-24T12:00:00Z",overall_score:60,clarity_score:60,authority_score:60,conversion_score:60,positioning_score:60,experience_score:60,method:mixed?null:"site-text-v1"},{id:"2",created_at:"2026-12-24T12:00:00Z",overall_score:62,clarity_score:62,authority_score:62,conversion_score:62,positioning_score:62,experience_score:62,method:"site-text-v1"}];
 mount(<Page/>);
 if(mixed){expect(screen.getByTestId("method-reference")).toHaveAttribute("data-dash","5 5");expect(screen.getByText(METHOD_MARKER,{exact:true})).toBeInTheDocument();expect(screen.getByText(METHOD_NOTE,{exact:true})).toBeInTheDocument();}else{expect(screen.queryByTestId("method-reference")).not.toBeInTheDocument();expect(screen.queryByText(METHOD_NOTE,{exact:true})).not.toBeInTheDocument();}
});

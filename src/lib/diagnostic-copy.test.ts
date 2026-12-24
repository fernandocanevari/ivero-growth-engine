import { describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { buildPillarDetails, type PillarAnalysis, type DiagnosticSiteRead } from "./diagnostic-engine";
import { pillarSignals, pillarStatus, friendlyEvidence, mainEvidence, finalDiagnostic, diagnosticIntro, evaluatedEngines, siteReadLine, firstSiteMethodIndex, actionDescription } from "./diagnostic-copy";
export const site: DiagnosticSiteRead = { status:"ok", rule:"home_only",rule_version:"home-first-v1",pages:[{url:"https://example.test",kind:"home",words:500}],home_words:500,total_words:500,content_hash:"hash",read_at:"2026-12-24T12:00:00Z",credits_estimated:1,cached:false };
const pillar = (score=60, criterios: PillarAnalysis["criterios"]=[], name="Clareza"): PillarAnalysis => ({ name,score,radarValue:score,mentions:0,hasData:true,criterios,aiDetails:[] });
function files(dir:string):string[] { return readdirSync(dir,{withFileTypes:true}).flatMap(e => e.isDirectory() ? files(join(dir,e.name)) : [join(dir,e.name)]); }
describe("diagnostic honest copy",()=>{
 it("guards prohibited claims in every non-test src file",()=>{
  const banned=["Média do setor","Sentimento Misto","ignoram completamente","Reduz taxa de conversão em 40%","backlinks de alta qualidade"];
  const found=files("src").filter(p=>!/\.(test|spec)\./.test(p)).flatMap(p=>banned.filter(text=>readFileSync(p,"utf8").includes(text)).map(text=>`${p}: ${text}`));
  expect(found).toEqual([]);
 });
 it("takes strengths and weaknesses only from qualified real criterion evidence",()=>{
  const criterios=[{nome:"good",score:70,peso:1,justificativa:"Prova real"},{nome:"middle",score:50,peso:2,justificativa:"Não deve entrar"},{nome:"bad",score:49,peso:3,justificativa:"Detalhe ausente"}];
  const [detail]=buildPillarDetails([pillar(60,criterios)]);
  expect(detail.strengths).toEqual(["Prova real"]);expect(detail.weaknesses).toEqual(["Detalhe ausente"]);expect(detail.criterios).toBe(criterios);
 });
 it("returns empty lists instead of filler and preserves no-data branch",()=>{
  const [detail]=buildPillarDetails([pillar(60,[{nome:"middle",score:60,peso:1,justificativa:"Real"}])]);
  expect(detail.strengths).toEqual([]);expect(detail.weaknesses).toEqual([]);
  const [empty]=buildPillarDetails([{...pillar(),hasData:false}]);expect(empty).toMatchObject({score:null,status:"Sem dados",strengths:[],weaknesses:undefined});
 });
 it("makes missing evidence friendly without inventing blank evidence",()=>{
  const [detail]=buildPillarDetails([pillar(20,[{nome:"proof",score:0,peso:1,justificativa:"Sem evidência no texto lido"},{nome:"blank",score:0,peso:1}])]);
  expect(detail.weaknesses).toEqual(["Não encontrei isso no texto do seu site."]);
  expect(friendlyEvidence(undefined)).toBe("");
 });
 it("uses the highest-weight criterion as main text, not the strongest score",()=>{
  expect(mainEvidence([{nome:"one",peso:1,score:99,justificativa:"Low weight"},{nome:"two",peso:3,score:10,justificativa:"Sem evidência no texto lido"}])).toBe("Não encontrei isso no texto do seu site.");
 });
 it("uses the same status boundaries for counters and red labels at every score",()=>{
  for(let score=0;score<=100;score++) {
   const [detail]=buildPillarDetails([pillar(score)]);const signals=pillarSignals([detail]);
   expect(detail.status).toBe(pillarStatus(score));expect(signals.strong).toBe(score>=70?1:0);expect(signals.critical).toBe(score<40?1:0);expect(signals.red).toEqual(score<40?["Clareza"]:[]);
  }
 });
 it("highlights only the two weakest in amber when none is critical",()=>{
  expect(pillarSignals([{name:"a",score:40},{name:"b",score:69},{name:"c",score:70},{name:"d",score:null,hasData:false}])).toMatchObject({strong:1,critical:0,red:[],amber:["a","b"]});
  expect(pillarSignals([{name:"a",score:39},{name:"b",score:40}])).toMatchObject({critical:1,red:["a"],amber:[]});
 });
 it("builds final copy from weakest, strongest, pages and words",()=>{
  const data=[{subject:"Clareza",value:80},{subject:"Autoridade",value:20},{subject:"Conversão",value:35}];
  for(const score of [20,65,90]){ const text=finalDiagnostic(score,data,site);expect(text).toContain("Autoridade");expect(text).toContain("Clareza");expect(text).toContain("1 página");expect(text).toContain("500 palavras"); }
  const changed=finalDiagnostic(65,[{subject:"Clareza",value:10},{subject:"Autoridade",value:90},{subject:"Conversão",value:35}],{...site,pages:[...site.pages,...site.pages],total_words:900});
  expect(changed).toContain("Clareza e Conversão");expect(changed).toContain("2 páginas e 900 palavras");expect(changed).not.toBe(finalDiagnostic(65,data,site));
 });
 it("omits reading counts for legacy snapshots rather than fabricating them",()=>{
  expect(siteReadLine(null)).toBe("");expect(finalDiagnostic(65,[{subject:"Clareza",value:60}])).not.toMatch(/palavras|página/);
  expect(siteReadLine(site)).toBe("Leitura de 24/12/2026 · 1 página · 500 palavras");
 });
 it("counts responders independently of the stored found field and excludes search engine",()=>{
  const engines=[{name:"ChatGPT",found:false},{name:"Gemini",found:true,error:true},{name:"Google Modo IA",found:true}];
  expect(evaluatedEngines(engines).map(e=>e.name)).toEqual(["ChatGPT","Gemini"]);expect(diagnosticIntro(engines)).toBe("Li o seu site e 1 IA avaliou o texto. Veja como ele está preparado para elas.");
  expect(diagnosticIntro([{name:"ChatGPT",found:false},{name:"Gemini",found:false}])).toContain("2 IAs avaliaram");
 });
 it("adds action evidence only when given",()=>{
  expect(actionDescription("Ação.",[])).toBe("Ação.");expect(actionDescription("Ação.",[{nome:"a",score:20,peso:1,justificativa:"Prova real"}])).toBe("Ação. O que encontrei: Prova real");
 });
 it.each([[[{method:null},{method:"site-text-v1"}],1],[[{method:null},{method:null}],-1],[[{method:"site-text-v1"},{method:"site-text-v1"}],-1],[[], -1],[[{}, {method:"site-text-v1"},{method:null}],1]] as const)("locates method transition only for mixed methods %j",(rows,index)=>{expect(firstSiteMethodIndex([...rows])).toBe(index);});
});

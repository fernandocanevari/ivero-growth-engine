import type { DiagnosticSiteRead, AIEngineResult, PillarCriterion } from "./diagnostic-engine";

export const AUTHORITY_EXPLANATION = "O que este pilar mede: os sinais de autoridade que aparecem no seu site, como números, prêmios, depoimentos e certificações. Ele não mede o que as IAs dizem sobre você. Isso vem na leitura das IAs.";
export const METHOD_MARKER = "Novo método: leitura do site";
export const METHOD_NOTE = "As notas anteriores foram feitas só pelo nome da marca. Não compare direto.";

export function friendlyEvidence(text?: string): string {
  const value = text?.trim() || "";
  return value === "Sem evidência no texto lido" ? "Não encontrei isso no texto do seu site." : value;
}
export function mainEvidence(criterios: PillarCriterion[] = []): string {
  return friendlyEvidence([...criterios].sort((a, b) => (b.peso || 0) - (a.peso || 0))[0]?.justificativa);
}
export function pillarStatus(score: number) {
  return score >= 70 ? "Forte" : score >= 40 ? "Moderado" : "Crítico";
}
export function pillarSignals(pillars: Array<{ name: string; score: number | null; hasData?: boolean }>) {
  const scored = pillars.filter(p => p.hasData !== false && typeof p.score === "number");
  const red = scored.filter(p => pillarStatus(p.score!) === "Crítico").map(p => p.name);
  return {
    strong: scored.filter(p => pillarStatus(p.score!) === "Forte").length,
    critical: red.length,
    red,
    amber: red.length ? [] : [...scored].sort((a, b) => a.score! - b.score!).slice(0, 2).map(p => p.name),
  };
}
// Each screen keeps its existing band boundaries; the box derives from its badge.
export function scoreLevel(band: { label: string; color: string }) {
  const messages: Record<string, string> = {
    Crítico: "O texto do seu site ainda deixa pouco claro o que você faz e para quem. Comece pelas informações básicas do seu negócio.",
    Insuficiente: "Seu site explica parte do seu negócio, mas faltam informações importantes para as IAs entenderem o que você oferece.",
    Moderado: "Seu site explica o básico, mas ainda deixa de fora provas e detalhes que ajudam as IAs a entender o seu negócio.",
    Sólido: "Seu site explica o básico, mas ainda deixa de fora provas e detalhes que ajudam as IAs a entender o seu negócio.",
    Referência: "O texto do seu site explica com clareza o que você faz e para quem, com detalhes e provas que ajudam as IAs a entender o seu negócio.",
  };
  return { ...band, emoji: band.color === "red" ? "🔴" : ["amber", "orange"].includes(band.color) ? "🟡" : band.color === "blue" ? "🔵" : "🟢", message: messages[band.label] };
}
export function evaluatedEngines(engines: AIEngineResult[]) {
  return engines.filter(e => e.name !== "Google Modo IA");
}
export function diagnosticIntro(engines: AIEngineResult[]) {
  const n = evaluatedEngines(engines).filter(e => !e.error).length;
  return `Li o seu site e ${n} ${n === 1 ? "IA avaliou" : "IAs avaliaram"} o texto. Veja como ele está preparado para elas.`;
}
export function siteReadLine(site?: DiagnosticSiteRead | null) {
  if (!site) return "";
  const p = site.pages.length;
  return `Leitura de ${new Date(site.read_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })} · ${p} ${p === 1 ? "página" : "páginas"} · ${site.total_words} palavras`;
}
export function finalDiagnostic(score: number, pillars: Array<{ subject: string; value: number }>, site?: DiagnosticSiteRead | null) {
  const sorted = [...pillars].sort((a, b) => a.value - b.value);
  if (!sorted.length) return "";
  const a = sorted[0].subject, b = sorted[1]?.subject;
  const weakest = b ? `${a} e ${b}` : a;
  const strongest = sorted[sorted.length - 1].subject;
  const pages = site ? `${site.pages.length} ${site.pages.length === 1 ? "página" : "páginas"}` : "";
  const reading = site ? ` Li ${pages} e ${site.total_words} palavras.` : "";
  if (score < 40) return `${site ? `Li ${pages} do seu site e, pelo que está escrito nelas,` : "Pelo texto avaliado,"} as IAs ainda têm pouco para entender e explicar o seu negócio. Os pilares que mais seguram a nota são ${weakest}. O pilar mais bem resolvido é ${strongest}.${site ? ` Ao todo, li ${site.total_words} palavras.` : ""}`;
  if (score < 80) return `Seu site já explica boa parte do que você faz, mas ainda deixa de fora provas e detalhes que ajudam uma IA a entender o seu negócio. Os pilares que mais seguram a nota são ${weakest}. O pilar mais bem resolvido é ${strongest}.${reading}`;
  return `Seu site está bem preparado: o texto explica com clareza o que você faz e para quem. O ponto de atenção para subir mais é ${a}. O pilar mais bem resolvido é ${strongest}.${reading}`;
}
export function weakestPillarPhrase(data: Array<{ subject: string; value: number }>) {
  const weakest = [...data].sort((a, b) => a.value - b.value)[0];
  return weakest ? `O ponto que mais precisa de atenção no texto do seu site é ${weakest.subject}.` : "";
}
export function actionDescription(recommendation: string, criterios: PillarCriterion[] = []) {
  const evidence = mainEvidence(criterios);
  return recommendation + (evidence ? ` O que encontrei: ${evidence}` : "");
}
export function firstSiteMethodIndex(rows: Array<{ method?: string | null }>) {
  return rows.some(r => r.method == null) && rows.some(r => r.method === "site-text-v1")
    ? rows.findIndex(r => r.method === "site-text-v1") : -1;
}

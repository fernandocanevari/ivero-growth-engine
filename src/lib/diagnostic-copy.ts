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
export type ScoreBandColor = "red" | "orange" | "amber" | "blue" | "emerald";

export function scoreBandTone(color: ScoreBandColor) {
  const tones = {
    red: {
      badge: "bg-red-50 text-red-700 border-red-200/60 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800/60",
      box: "bg-red-50/80 border-red-200/60 dark:bg-red-950/30 dark:border-red-800/60",
      title: "text-red-700 dark:text-red-300",
      message: "text-red-600/80 dark:text-red-300/80",
      icon: "🔴",
    },
    orange: {
      badge: "bg-orange-50 text-orange-700 border-orange-200/60 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800/60",
      box: "bg-orange-50/80 border-orange-200/60 dark:bg-orange-950/30 dark:border-orange-800/60",
      title: "text-orange-700 dark:text-orange-300",
      message: "text-orange-600/80 dark:text-orange-300/80",
      icon: "🟡",
    },
    amber: {
      badge: "bg-amber-50 text-amber-700 border-amber-200/60 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60",
      box: "bg-amber-50/80 border-amber-200/60 dark:bg-amber-950/30 dark:border-amber-800/60",
      title: "text-amber-700 dark:text-amber-300",
      message: "text-amber-600/80 dark:text-amber-300/80",
      icon: "🟡",
    },
    blue: {
      badge: "bg-sky-50 text-sky-700 border-sky-200/60 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60",
      box: "bg-sky-50/80 border-sky-200/60 dark:bg-sky-950/30 dark:border-sky-800/60",
      title: "text-sky-700 dark:text-sky-300",
      message: "text-sky-600/80 dark:text-sky-300/80",
      icon: "🔵",
    },
    emerald: {
      badge: "bg-emerald-50 text-emerald-700 border-emerald-200/60 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60",
      box: "bg-emerald-50/80 border-emerald-200/60 dark:bg-emerald-950/30 dark:border-emerald-800/60",
      title: "text-emerald-700 dark:text-emerald-300",
      message: "text-emerald-600/80 dark:text-emerald-300/80",
      icon: "🟢",
    },
  } as const;
  return { key: color, ...tones[color] };
}

export function scoreLevel(band: { label: string; color: ScoreBandColor }) {
  const messages: Record<string, string> = {
    Crítico: "O texto do seu site ainda deixa pouco claro o que você faz e para quem. Comece pelas informações básicas do seu negócio.",
    Insuficiente: "Seu site explica parte do seu negócio, mas faltam informações importantes para as IAs entenderem o que você oferece.",
    Moderado: "Seu site explica o básico, mas ainda deixa de fora provas e detalhes que ajudam as IAs a entender o seu negócio.",
    Sólido: "Seu site explica o básico, mas ainda deixa de fora provas e detalhes que ajudam as IAs a entender o seu negócio.",
    Referência: "O texto do seu site explica com clareza o que você faz e para quem, com detalhes e provas que ajudam as IAs a entender o seu negócio.",
  };
  const tone = scoreBandTone(band.color);
  return { ...band, emoji: tone.icon, tone, message: messages[band.label] };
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

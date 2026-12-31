import { questionDate } from "../monitoramento/questions-copy";
import { formatPercent } from "../monitoramento/results-model";
import type { DominancePosition } from "./dominance-model";

export const joinList = (items: string[]) => items.length <= 1 ? items[0] ?? "" : `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`;

export const dominanceCopy = {
  title: "Dominância por Modelo",
  subtitle: "Em quantas respostas de cada IA a sua marca aparece, ao lado dos concorrentes.",
  tooltip: "Mostra em quantas respostas de cada IA a sua marca aparece, ao lado das empresas que as IAs citaram. Use para ver em quais IAs você lidera e em quais um concorrente leva vantagem.",
  noBrandTitle: "Nenhum dado de dominância disponível ainda",
  noBrand: "Configure sua marca nas configurações para começar.",
  summaryTitle: "Quem mais aparece nas respostas",
  ringCaption: (brand: string, engines: number) => `${brand}, nas ${engines === 2 ? "duas" : engines} IAs`,
  ringLabel: (brand: string, pct: number | null, engines: string[]) => `${brand} aparece em ${formatPercent(pct)} das respostas somando ${joinList(engines)}.`,
  summaryTotal: (engines: string[], total: number) => `Somando ${joinList(engines)}: ${total} respostas.`,
  you: "Você",
  rowLabel: (name: string, count: number, total: number, rank: number) => `${rank}º, ${name}: ${count} de ${total} respostas`,
  showAll: (count: number) => `Mostrar o restante do ranking (${count})`,
  registeredTitle: "Seus concorrentes cadastrados",
  registeredItem: (name: string, rank: number, pct: number | null) => `${name} ${rank}º (${formatPercent(pct)})`,
  showLess: "Mostrar menos",
  chip: (position: DominancePosition) => {
    switch (position.kind) {
      case "absent": return "fora do ranking";
      case "tied": return position.tiedCount > 1 || !position.leader ? "1º empatado" : `1º empatado com ${position.leader.name}`;
      case "close-lead": return "1º, por pouco";
      case "lead": return "1º lugar";
      case "close-behind": return `${position.rank}º, perto do líder`;
      case "behind": return `${position.rank}º lugar`;
    }
  },
  sentence: (position: DominancePosition, brand: string, pct: number | null, _engine: string) => {
    const leader = position.leader, mine = formatPercent(pct);
    if (position.kind === "absent") return "Não apareceu nas respostas desta IA.";
    if (!leader) return `${brand} aparece em ${mine} das respostas.`;
    switch (position.kind) {
      case "tied": return "Uma resposta a mais muda o líder.";
      case "close-lead": return "Diferença pequena, vale acompanhar.";
      case "lead": return `Folga boa sobre ${leader.name}.`;
      case "close-behind": return "Diferença pequena para o líder.";
      default: return `${leader.name} aparece mais nesta IA.`;
    }
  },
  footer: (date: string, next: string | undefined, min: number, max: number) =>
    `Verificação de ${questionDate(date)}${next ? ` · a próxima vem a partir de ${questionDate(next)}` : ""}. Cada IA respondeu ${min === max ? min : `entre ${min} e ${max}`} vezes, então diferenças de 1 ou 2 respostas são pequenas.`,
  noCompetitorsTitle: "Você ainda não cadastrou concorrentes",
  noCompetitorsText: "Mostramos as empresas que as IAs citaram. Para acompanhar as suas, cadastre os concorrentes nas configurações.",
  noCompetitorsButton: "Cadastrar concorrentes",
  pending: (n: number) => `${n} respostas ainda estão sendo conferidas.`,
  emptyTitle: "Sua primeira verificação ainda não aconteceu",
  emptyText: "Assim que ela acontecer, a comparação com os concorrentes aparece aqui.",
  monitor: "Ir para o Monitoramento",
  error: "Não conseguimos carregar a dominância agora.",
  addLabel: (name: string) => `Adicionar ${name} aos seus concorrentes`,
  addTitle: "Adicionar aos concorrentes",
  removeLabel: (name: string) => `Tirar ${name} dos seus concorrentes`,
  removeTitle: "Tirar dos concorrentes",
  lockLabel: "Seu plano já chegou ao limite de concorrentes",
  lockTitle: "Limite de concorrentes do plano",
  noticeAdded: (name: string, count: number, limit: number | null) => `${name} entrou nos seus concorrentes${limit === null ? "" : ` (${count} de ${limit})`}.`,
  noticeRemoved: (name: string, count: number, limit: number | null) => `${name} saiu dos seus concorrentes${limit === null ? "" : ` (${count} de ${limit})`}.`,
  legendAdd: { before: "Clique em", after: "para adicionar a empresa aos seus concorrentes. Só vale depois de confirmar." },
  legendLimit: (limit: number) => ({ start: `Seu plano já chegou ao limite de ${limit} concorrentes. Clique em`, end: "para tirar um e abrir espaço." }),
  actionErrorTitle: "Não conseguimos atualizar seus concorrentes",
  actionErrorText: "Confira a lista e tente de novo.",
  competitorsTitle: "Seus concorrentes",
  competitorsCount: (count: number, limit: number | null) => limit === null ? `${count} ${count === 1 ? "concorrente" : "concorrentes"}` : `${count} de ${limit}`,
  competitorsTags: { kept: "mantido", remove: "vai sair", add: "vai entrar" },
  competitorsCellRank: (rank: number, pct: number | null) => `${rank}º (${formatPercent(pct)})`,
  competitorsCellAbsent: "não apareceu",
  competitorsPreviewAdded: (name: string, count: number, limit: number | null) => `${name} vai entrar nos seus concorrentes${limit === null ? "" : ` (${count} de ${limit})`}.`,
  competitorsPreviewRemoved: (name: string, count: number, limit: number | null) => `${name} vai sair dos seus concorrentes${limit === null ? "" : ` (${count} de ${limit})`}.`,
  competitorsPreviewAddedLine: (name: string) => `${name} vai entrar nos seus concorrentes.`,
  competitorsPreviewRemovedLine: (name: string) => `${name} vai sair dos seus concorrentes.`,
  competitorsPreviewCount: (count: number, limit: number | null) => limit === null ? `Depois de confirmar, você fica com ${count} ${count === 1 ? "concorrente" : "concorrentes"}.` : `Depois de confirmar, você fica com ${count} de ${limit}.`,
  competitorsResultAddedLine: (name: string) => `${name} entrou nos seus concorrentes.`,
  competitorsResultRemovedLine: (name: string) => `${name} saiu dos seus concorrentes.`,
  competitorsResultCount: (count: number, limit: number | null) => limit === null ? `Agora você tem ${count} ${count === 1 ? "concorrente" : "concorrentes"}.` : `Agora você tem ${count} de ${limit}.`,
  competitorsHelp: "Você tem mudanças ainda não confirmadas. Elas só valem depois de confirmar; para desmarcar, clique de novo no botão redondo.",
  competitorsConfirm: (count: number) => count === 1 ? "Confirmar mudança" : "Confirmar mudanças",
  competitorsSaving: "Salvando…",
  competitorsPendingHint: (count: number) => `Você marcou ${count} ${count === 1 ? "mudança" : "mudanças"}. Falta confirmar.`,
  competitorsReview: "Revisar e confirmar",
};

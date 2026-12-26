import type { QuestionRefusal, QuestionsStatus } from "@/lib/collection-questions-client";
export const questionCopy = {
  planTitle: "Disponível ao assinar",
  planText: "As 5 perguntas que acompanhamos para a sua marca são escolhidas depois que você assina um plano.",
  startTitle: "Vamos escolher as 5 perguntas",
  startText: "São as perguntas que um cliente seu faria a uma IA, sem citar o nome da sua marca. Nós sugerimos, você revisa e confirma.",
  preparing: "Estamos preparando as suas perguntas. Pode levar um ou dois minutos.",
  rateLimited: "Você já pediu três sugestões nas últimas 24 horas. Tente novamente mais tarde.",
  registration: "Não consegui ler o seu site agora; estas perguntas vêm do seu cadastro. Confira com atenção.",
  firstConfirmation: "Você ainda pode ajustar até começarmos a perguntar às IAs. Depois disso, as perguntas ficam fixas por 100 dias, para podermos comparar uma vez com a outra.",
  confirmation: "Depois de confirmadas, as perguntas ficam fixas por 100 dias, para podermos comparar uma vez com a outra.",
  replace: "Trocar o que você escreveu por novas sugestões?",
  discard: "Descartar as alterações?",
  discardText: "O que você escreveu não será salvo. Quer voltar sem essas alterações?",
  adjustable: "Você ainda pode ajustar estas perguntas até começarmos a perguntar às IAs.",
  noProgress: "Ainda não fizemos as perguntas às IAs. Assim que começarmos, o andamento aparece aqui.",
  reserved: "Estamos nos preparando para perguntar às IAs.",
  partial: "Desta vez só conseguimos concluir parte das perguntas.",
  failed: "A última tentativa de perguntar às IAs não foi concluída.",
  review: "Já são 100 dias acompanhando estas perguntas. Quer revê-las?",
  network: "Não conseguimos falar com o servidor agora. Tente de novo em instantes.",
};
export const questionErrors: Record<string, string> = {
  too_short: "Está curta demais. Escreva pelo menos 8 caracteres.",
  too_long: "Está longa demais. Use no máximo 300 caracteres.",
  has_url: "Tire o link da pergunta.",
  has_brand: "Tire o nome da marca: perguntamos como um cliente, sem citar a marca.",
  has_domain: "Tire o endereço do site da pergunta.",
  has_line_break: "Escreva a pergunta numa linha só.",
  duplicate: "Esta pergunta está repetida.",
};
export const questionError = (reason: string) => questionErrors[reason] ?? "Ajuste esta pergunta e tente de novo.";
export function refusalMessage(result: QuestionRefusal): string {
  if (result.reason === "plan_not_allowed") return "Seu plano atual não inclui estas perguntas.";
  if (result.reason === "reading_in_progress") return "Estamos perguntando às IAs agora. Aguarde a conclusão para mudar as perguntas.";
  return result.message ?? questionCopy.network;
}
export function questionDate(value?: string | null): string {
  if (!value || Number.isNaN(new Date(value).getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(value));
}
export function progressCopy(status: QuestionsStatus, now = Date.now()): string[] {
  const current = status.latest_reading;
  if (!current) return [questionCopy.noProgress];
  const lines = current.status === "reserved" ? [questionCopy.reserved]
    : current.status === "running" ? [`Perguntando às IAs agora: ${current.questions_done ?? 0} de ${current.questions_total ?? 5} perguntas respondidas.`]
    : current.status === "failed" ? [questionCopy.failed]
    : [`Última vez que perguntamos às IAs: ${questionDate(current.finished_at ?? current.started_at)}.`, ...(current.status === "partial" ? [questionCopy.partial] : [])];
  if (status.next_reading_not_before && new Date(status.next_reading_not_before).getTime() > now) lines.push(`A próxima pode ser a partir de ${questionDate(status.next_reading_not_before)}.`);
  return lines;
}

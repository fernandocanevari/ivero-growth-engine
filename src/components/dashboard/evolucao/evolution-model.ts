import { ENGINES, group, type ResultRow } from "../monitoramento/results-model";

export type EvolutionReading = { id: string; status: string; started_at: string; finished_at: string | null };
export type EvolutionRow = ResultRow & { reading_id: string };
export type EvolutionQuestion = { id: string; texto: string; created_at: string };
export function buildEvolution(readings: EvolutionReading[], rows: EvolutionRow[], questions: EvolutionQuestion[]) {
  const orderedQuestions = [...questions].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  return [...readings].sort((a, b) => a.started_at.localeCompare(b.started_at) || a.id.localeCompare(b.id)).map(reading => {
    const items = rows.filter(row => row.reading_id === reading.id && ENGINES.some(engine => engine.id === row.engine));
    const questionIds = new Set(items.map(row => row.question_id));
    return { id: reading.id, date: reading.finished_at ?? reading.started_at, overall: group(items),
      engines: ENGINES.filter(engine => items.some(row => row.engine === engine.id)).map(engine => ({ ...engine, ...group(items.filter(row => row.engine === engine.id)) })),
      questions: orderedQuestions.filter(question => questionIds.has(question.id)).map(question => ({ ...question, ...group(items.filter(row => row.question_id === question.id)) })),
      questionIds };
  });
}
export type EvolutionPoint = ReturnType<typeof buildEvolution>[number];
export function comparable(a: Pick<EvolutionPoint, "questionIds">, b: Pick<EvolutionPoint, "questionIds">) {
  return a.questionIds.size === b.questionIds.size && [...a.questionIds].every(id => b.questionIds.has(id));
}
export function changePoints(before: number | null, after: number | null): number | null {
  return before === null || after === null ? null : Math.round(after) - Math.round(before);
}
export function direction(change: number | null): "up" | "down" | "same" {
  return change !== null && change > 0 ? "up" : change !== null && change < 0 ? "down" : "same";
}
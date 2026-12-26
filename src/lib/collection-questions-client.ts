import { supabase } from "@/integrations/supabase/client";

export interface QuestionFailure { index: number; reason: string }
export interface QuestionRefusal { ok: false; reason: string; message?: string; failures?: QuestionFailure[] }
export interface QuestionSuggestion { questions: string[]; source: "site" | "cadastro"; site_read_at: string | null; created_at?: string }
export interface QuestionsStatus {
  ok: true;
  questions: { id: string; texto: string; origem: string }[];
  locked_until: string | null;
  adjustable: boolean;
  can_change: boolean;
  review_due: boolean;
  suggestions_left_today: number;
  latest_suggestion: QuestionSuggestion | null;
  latest_reading: { status: string; started_at: string | null; finished_at: string | null; questions_done?: number; questions_total?: number } | null;
  next_reading_not_before: string | null;
  plan_allowed: boolean;
}
export type QuestionsRequest = { action: "status" | "suggest"; brand_id: string } | { action: "confirm"; brand_id: string; questions: string[] };
export class QuestionsRequestError extends Error {
  constructor(public refusal: QuestionRefusal) { super(refusal.message ?? refusal.reason); }
}
// Non-2xx function responses carry their structured refusal in the Response context.
export async function requestCollectionQuestions<T extends { ok: true }>(body: QuestionsRequest): Promise<T | QuestionRefusal> {
  const { data, error } = await supabase.functions.invoke("collection-questions", { body });
  if (error) {
    const context = (error as { context?: Response }).context;
    if (context && typeof context.json === "function") {
      try {
        const refusal = await context.clone().json();
        if (refusal?.ok === false && typeof refusal.reason === "string") return refusal as QuestionRefusal;
      } catch { /* An unreadable response is a connection failure, not a fabricated refusal. */ }
    }
    throw error;
  }
  if (!data || typeof data.ok !== "boolean") throw new Error("invalid_function_response");
  return data as T | QuestionRefusal;
}

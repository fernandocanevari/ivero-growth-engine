/**
 * Mensagem para o cliente a partir da resposta de uma edge function.
 * Nunca devolve texto técnico do SDK ("Edge Function returned a non-2xx…").
 */
const TECHNICAL = /edge function|non-2xx|failed to send|fetch|network|status code/i;

const pick = (body: unknown): string | null => {
  if (!body || typeof body !== "object") return null;
  const b = body as { message?: unknown; error?: unknown };
  for (const v of [b.message, b.error]) {
    if (typeof v === "string" && v.trim() && !TECHNICAL.test(v)) return v;
  }
  return null;
};

export async function readFunctionErrorMessage(error: unknown, data: unknown, fallback: string): Promise<string> {
  const fromData = pick(data);
  if (fromData) return fromData;
  // Resposta non-2xx: o corpo vem em error.context (FunctionsHttpError).
  const ctx = (error as { context?: Response } | null)?.context;
  if (ctx && typeof ctx.json === "function") {
    try {
      const body = await (typeof ctx.clone === "function" ? ctx.clone() : ctx).json();
      const fromBody = pick(body);
      if (fromBody) return fromBody;
    } catch { /* corpo não-JSON */ }
  }
  return fallback;
}

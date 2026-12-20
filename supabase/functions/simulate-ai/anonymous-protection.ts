export const CAPTCHA_MESSAGE = "Não conseguimos confirmar que você é uma pessoa. Atualize a página e tente de novo.";
export const DAILY_CAP_MESSAGE = "Hoje já recebemos muitos pedidos de diagnóstico grátis e fechamos a fila do dia. Volte amanhã, ou crie sua conta e a gente continua daqui.";
let warned = false;
export async function verifyAnonymousCaptcha(loggedIn: boolean, token: unknown, secret: string | undefined, fetcher: typeof fetch = fetch, warn: (message: string) => void = console.warn): Promise<boolean> {
  if (loggedIn) return true;
  if (!secret) {
    if (!warned) { warn("simulate-ai: TURNSTILE_SECRET_KEY absent; captcha check skipped. Set before publication."); warned = true; }
    return true;
  }
  if (typeof token !== "string" || !token.trim() || token.length > 2048) return false;
  try {
    const response = await fetcher("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token }), signal: AbortSignal.timeout(10000),
    });
    const data = await response.json();
    return response.ok && data.success === true;
  } catch { return false; }
}
export function saoPauloDay(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
export async function reserveAnonymousDiagnostic(service: any): Promise<{ id?: string; error?: "daily_cap_reached" | "daily_cap_unavailable" }> {
  if (!service) return { error: "daily_cap_unavailable" };
  try {
    const { data, error } = await service.rpc("reserve_anonymous_diagnostic");
    if (error || !data || (data.allowed && !data.id)) return { error: "daily_cap_unavailable" };
    return data.allowed ? { id: data.id } : { error: "daily_cap_reached" };
  } catch { return { error: "daily_cap_unavailable" }; }
}
export async function finishAnonymousDiagnostic(service: any, id: string, success: boolean): Promise<void> {
  const { error } = await service.rpc("finish_anonymous_diagnostic", { p_id: id, p_success: success });
  if (error) throw new Error("Anonymous diagnostic finalization failed");
}

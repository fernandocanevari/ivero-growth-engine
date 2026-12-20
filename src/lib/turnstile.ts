export const TURNSTILE_SITE_KEY = "0x4AAAAAAG5LxsGeErHYKX5L";
export const CAPTCHA_MESSAGE = "Não conseguimos confirmar que você é uma pessoa. Atualize a página e tente de novo.";
export const DAILY_CAP_MESSAGE = "Hoje já recebemos muitos pedidos de diagnóstico grátis e fechamos a fila do dia. Volte amanhã, ou crie sua conta e a gente continua daqui.";
export const TURNSTILE_SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
export type PublicDiagnosticIssue = { code: string; message: string };
export async function publicDiagnosticIssue(data: any, error: any): Promise<PublicDiagnosticIssue | null> {
  let payload = data;
  if (!payload?.error && error?.context instanceof Response) {
    payload = await error.context.clone().json().catch(() => null);
  }
  if (payload?.error === "captcha_failed") return { code: payload.error, message: CAPTCHA_MESSAGE };
  if (payload?.error === "daily_cap_reached") return { code: payload.error, message: DAILY_CAP_MESSAGE };
  return null;
}

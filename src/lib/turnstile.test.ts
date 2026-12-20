import { describe, it, expect } from "vitest";
import { CAPTCHA_MESSAGE, DAILY_CAP_MESSAGE, publicDiagnosticIssue } from "./turnstile";
describe("P172 public messages", () => {
  it("recognizes both stable codes and ignores raw errors", async () => {
    expect(await publicDiagnosticIssue({error:"captcha_failed"},null)).toEqual({code:"captcha_failed",message:CAPTCHA_MESSAGE});
    expect(await publicDiagnosticIssue({error:"daily_cap_reached"},null)).toEqual({code:"daily_cap_reached",message:DAILY_CAP_MESSAGE});
    expect(await publicDiagnosticIssue(null,{message:"raw"})).toBeNull();
  });
  it("reads Supabase error responses without losing the original body", async () => {
    const response=new Response(JSON.stringify({error:"daily_cap_reached"}),{status:429});
    expect((await publicDiagnosticIssue(null,{context:response}))?.message).toBe(DAILY_CAP_MESSAGE);
    expect(response.bodyUsed).toBe(false);
  });
  it("keeps exact approved human copy and excludes forbidden words", () => {
    expect(CAPTCHA_MESSAGE).toBe("Não conseguimos confirmar que você é uma pessoa. Atualize a página e tente de novo.");
    expect(DAILY_CAP_MESSAGE).toBe("Hoje já recebemos muitos pedidos de diagnóstico grátis e fechamos a fila do dia. Volte amanhã, ou crie sua conta e a gente continua daqui.");
    expect(CAPTCHA_MESSAGE+DAILY_CAP_MESSAGE).not.toMatch(/bordo|multa|voo/i);
  });
});

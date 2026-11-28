import { describe, it, expect } from "vitest";
import { readFunctionErrorMessage } from "./function-error";

const FB = "Tente de novo.";
const httpError = (body: string) => ({ message: "Edge Function returned a non-2xx status code", context: new Response(body, { status: 409 }) });

describe("readFunctionErrorMessage", () => {
  it("usa data.message", async () => {
    expect(await readFunctionErrorMessage(null, { message: "Mensagem A", error: "B" }, FB)).toBe("Mensagem A");
  });
  it("usa data.error sem message", async () => {
    expect(await readFunctionErrorMessage(null, { error: "Erro B" }, FB)).toBe("Erro B");
  });
  it("lê o corpo JSON do FunctionsHttpError", async () => {
    expect(await readFunctionErrorMessage(httpError(JSON.stringify({ error: "Há uma mensalidade vencida." })), null, FB)).toBe("Há uma mensalidade vencida.");
  });
  it("corpo não-JSON cai no fallback", async () => {
    expect(await readFunctionErrorMessage(httpError("<html>oops</html>"), null, FB)).toBe(FB);
  });
  it("texto técnico padrão nunca aparece", async () => {
    expect(await readFunctionErrorMessage({ message: "Edge Function returned a non-2xx status code" }, null, FB)).toBe(FB);
    expect(await readFunctionErrorMessage(null, { error: "Edge Function returned a non-2xx status code" }, FB)).toBe(FB);
  });
});

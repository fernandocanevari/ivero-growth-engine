import { expect, it } from "vitest";
import { post as score } from "./ai-influence-score";
import { post as monitoring } from "./monitorar-ias-vs-google";

it("FAQ informa os limites por plano sem alterar os pilares ou modelos", () => {
  expect(JSON.stringify(score)).not.toContain("até 4 concorrentes");
  expect(score.faq.some(item => item.a.includes("A Ivero permite cadastrar concorrentes diretos (até 5 no plano Presença, até 10 no Influência e sem limite no Autoridade) e gera um comparativo lado a lado nos 5 pilares e nos 5 modelos."))).toBe(true);
});
it("parágrafo informa os limites por plano", () => {
  expect(JSON.stringify(monitoring)).not.toContain("até 4 concorrentes");
  expect(monitoring.blocks.some(block => "text" in block && block.text.includes("e mostra um comparativo direto com os concorrentes que você cadastrar (até 5 no plano Presença, até 10 no Influência e sem limite no Autoridade)."))).toBe(true);
});
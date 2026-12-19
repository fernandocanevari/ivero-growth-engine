import { describe, expect, it } from "vitest";
import { getRecommendedTool } from "./onboarding-recommendation";

describe("onboarding recommendation", () => {
  it("recommends the Simulador for low-maturity technical-quality responses", () => {
    expect(getRecommendedTool({
      p1: "ainda_nao_aparecemos",
      p2: "qualidade_tecnica",
      plano: "presenca",
      isPaid: true,
      isAdmin: false,
      isTrial: false,
    })).toMatchObject({
      key: "simulador",
      name: "Simulador de Influência",
      path: "/dashboard/simulador",
    });
  });

  it("falls back instead of recommending the Simulador during trial", () => {
    expect(getRecommendedTool({
      p1: "ainda_nao_aparecemos",
      p2: "qualidade_tecnica",
      plano: "autoridade",
      isPaid: false,
      isAdmin: false,
      isTrial: true,
    })?.path).toBe("/dashboard/comparativo");
  });

  it("keeps the existing high-maturity technical-quality recommendation", () => {
    expect(getRecommendedTool({
      p1: "aparecemos_com_destaque",
      p2: "qualidade_tecnica",
      plano: "autoridade",
      isPaid: true,
      isAdmin: false,
      isTrial: false,
    })?.path).toBe("/dashboard/conteudo");
  });
});

import { describe, expect, it } from "vitest";
import { getRecommendedTool } from "./onboarding-recommendation";

describe("onboarding recommendation after the feature removal", () => {
  it("returns no tool for the removed low-maturity technical-quality recommendation", () => {
    expect(getRecommendedTool({
      p1: "ainda_nao_aparecemos",
      p2: "qualidade_tecnica",
      plano: "presenca",
      isPaid: true,
      isAdmin: false,
      isTrial: false,
    })).toBeNull();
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

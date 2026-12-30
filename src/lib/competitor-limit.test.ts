import { describe, expect, it } from "vitest";
import { COMPETITOR_LIMITS, competitorLimitFor, competitorLimitState, competitorCounter, competitorAtLimitMessage, competitorOverLimitMessage, ONBOARDING_COMPETITOR_LIMIT, competitorOnboardingMessage } from "./competitor-limit";
import { competitorPlanFor } from "./competitor-limit";

describe("limites de concorrentes", () => {
  it.each([["presenca", 5], ["influencia", 10], ["autoridade", null]] as const)("%s permite %s", (plan, limit) => {
    expect(COMPETITOR_LIMITS[plan]).toBe(limit);
    expect(competitorLimitFor(plan)).toBe(limit);
  });
  it.each([null, undefined, "desconhecido", "trial"])("%s usa Presença", plan => expect(competitorLimitFor(plan)).toBe(5));
  it.each(["presenca", "influencia", "autoridade", null])("admin ignora %s", plan => expect(competitorLimitFor(plan, true)).toBeNull());
  it.each([[0, 5, "free"], [4, 5, "free"], [5, 5, "at-limit"], [6, 5, "over-limit"], [10, 10, "at-limit"], [10, 5, "over-limit"], [0, null, "free"], [10, null, "free"]] as const)("estado %s/%s", (count, limit, state) => expect(competitorLimitState(count, limit)).toBe(state));
  it("contador exato com limite e sem limite, incluindo singular", () => {
    expect(competitorCounter(4, 5)).toBe("4 de 5 concorrentes");
    expect(competitorCounter(10, 10)).toBe("10 de 10 concorrentes");
    expect(competitorCounter(0, null)).toBe("0 concorrentes cadastrados");
    expect(competitorCounter(1, null)).toBe("1 concorrente cadastrado");
    expect(competitorCounter(15, null)).toBe("15 concorrentes cadastrados");
  });
  it.each(["presenca", null, undefined, "trial", "desconhecido"])("mensagem Presença para %s", plan => {
    expect(competitorAtLimitMessage(plan)).toBe("Você chegou ao limite de 5 concorrentes do plano Presença. O plano Influência permite até 10.");
  });
  it("mensagem Influência exata", () => expect(competitorAtLimitMessage("influencia")).toBe("Você chegou ao limite de 10 concorrentes do plano Influência. O plano Autoridade não tem limite."));
  it("preserva concorrentes acima do limite", () => expect(competitorOverLimitMessage(7, 5)).toBe("Você tem 7 concorrentes e o seu plano permite 5. Os atuais continuam sendo acompanhados; para incluir outro, remova algum ou mude de plano."));
  it("mensagem onboarding exata", () => {
    expect(ONBOARDING_COMPETITOR_LIMIT).toBe(5);
    expect(competitorOnboardingMessage()).toBe("Para começar, até 5 concorrentes. Depois você pode ajustar isso nas configurações.");
  });
});

describe("plano usado para o limite de concorrentes", () => {
  it.each(["presenca", "influencia", "autoridade"])("plano confirmado %s prevalece mesmo no trial", plan => {
    expect(competitorPlanFor(plan, plan === "autoridade" ? "presenca" : "autoridade", true)).toBe(plan);
  });
  it.each([["presenca", 5], ["influencia", 10], ["autoridade", null]] as const)("trial usa a escolha %s e seu limite", (plan, limit) => {
    expect(competitorPlanFor(null, plan, true)).toBe(plan);
    expect(competitorLimitFor(competitorPlanFor(null, plan, true))).toBe(limit);
  });
  it.each([null, undefined, "desconhecido"])("trial sem escolha válida (%s) mantém o limite padrão", chosen => {
    expect(competitorPlanFor(null, chosen, true)).toBeNull();
    expect(competitorLimitFor(competitorPlanFor(null, chosen, true))).toBe(5);
  });
  it.each([false, undefined])("fora do trial (%s) nunca usa o plano pretendido", trial => {
    expect(competitorPlanFor(null, "autoridade", trial)).toBeNull();
  });
  it("cliente pagante Presença não recebe o limite de uma mudança solicitada", () => {
    expect(competitorPlanFor("presenca", "autoridade", false)).toBe("presenca");
    expect(competitorLimitFor(competitorPlanFor("presenca", "autoridade", false))).toBe(5);
  });
  it("plano desconhecido ou ausente só usa escolha válida durante o trial", () => {
    expect(competitorPlanFor("desconhecido", "influencia", true)).toBe("influencia");
    expect(competitorPlanFor(undefined, "autoridade", true)).toBe("autoridade");
    expect(competitorPlanFor("desconhecido", "influencia", false)).toBeNull();
  });
});
import { describe, expect, it } from "vitest";
import { consultedSites, simuladorScenario, type SimuladorAnswer } from "./simulador-scenario";
const row = (answered: boolean, mentioned: boolean): SimuladorAnswer => ({ name: "AI", answered, mentioned, text: "Resposta" });
describe("simulation scenario", () => {
  it("all answered and cited", () => expect(simuladorScenario([row(true, true), row(true, true), row(true, true)]).scenario).toBe("all"));
  it("some cited", () => expect(simuladorScenario([row(true, true), row(true, false)]).scenario).toBe("some"));
  it("none cited", () => expect(simuladorScenario([row(true, false), row(true, false)]).scenario).toBe("none"));
  it("one response is insufficient even if cited", () => expect(simuladorScenario([row(true, true), row(false, true)] )).toEqual({ scenario: "few", total: 2, answered: 1, cited: 1, missing: 1 }));
  it("zero responses", () => expect(simuladorScenario([row(false, true), row(false, false)]).scenario).toBe("few"));
  it("two responses meet the boundary", () => expect(simuladorScenario([row(true, true), row(true, true)]).scenario).toBe("all"));
  it("one failed AI does not prevent all responders citing", () => expect(simuladorScenario([row(true, true), row(true, true), row(false, true)])).toEqual({ scenario: "all", total: 3, answered: 2, cited: 2, missing: 1 }));
  it("groups real domains, and never invents a redirect destination", () => expect(consultedSites([
    { title: "A", uri: "https://www.example.com/a" }, { title: "B", uri: "https://example.com/b" },
    { title: "https://sonhart.com.br/produto", uri: "https://vertexaisearch.cloud.google.com/redirect/1" },
    { title: "Unknown", uri: "https://vertexaisearch.cloud.google.com/redirect/2" },
  ])).toEqual([{ domain: "example.com", count: 2 }, { domain: "sonhart.com.br", count: 1 }]));
});

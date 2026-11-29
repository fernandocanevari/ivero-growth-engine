import { describe, it, expect } from "vitest";
import { nextCycleSummary } from "./agency-next-cycle";
import { quoteAgency } from "./agency-pricing";

const p = (plano: string, extra = {}) => ({ plano, ...extra });

describe("nextCycleSummary", () => {
  it("no schedule -> null", () => {
    expect(nextCycleSummary([p("presenca"), p("presenca")])).toBeNull();
  });
  it("removal of 1 of 3 presenca", () => {
    expect(nextCycleSummary([p("presenca"), p("presenca"), p("presenca", { saidaAgendadaEm: "2026-12-26" })]))
      .toEqual({ date: "2026-12-26", valor: 994, brandsCount: 2 });
  });
  it("lower plan only", () => {
    const r = nextCycleSummary([p("influencia", { planoAgendado: "presenca", planoAgendadoEm: "2026-12-20" }), p("presenca")]);
    expect(r).toEqual({ date: "2026-12-20", valor: quoteAgency(["presenca", "presenca"], "mensal").total, brandsCount: 2 });
  });
  it("removal + lower plan -> earliest date", () => {
    const r = nextCycleSummary([
      p("presenca", { saidaAgendadaEm: "2026-12-26" }),
      p("influencia", { planoAgendado: "presenca", planoAgendadoEm: "2026-12-20" }),
      p("presenca"),
    ]);
    expect(r?.date).toBe("2026-12-20");
    expect(r?.brandsCount).toBe(2);
  });
  it("all leaving -> null", () => {
    expect(nextCycleSummary([p("presenca", { saidaAgendadaEm: "2026-12-26" })])).toBeNull();
  });
  it("4 brands, one leaving -> 3 with 10% discount", () => {
    const r = nextCycleSummary([p("presenca"), p("presenca"), p("influencia"), p("presenca", { saidaAgendadaEm: "2026-12-26" })]);
    const q = quoteAgency(["presenca", "presenca", "influencia"], "mensal");
    expect(q.discountPct).toBe(10);
    expect(r).toEqual({ date: "2026-12-26", valor: q.total, brandsCount: 3 });
  });
});

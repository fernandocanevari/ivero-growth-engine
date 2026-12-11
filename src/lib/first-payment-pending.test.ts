import { describe, it, expect } from "vitest";
import { isAwaitingFirstPayment } from "@/lib/first-payment-pending";
import { overdueFirstPaymentText } from "@/lib/overdue-copy";

describe("P157 isAwaitingFirstPayment", () => {
  it("true for inadimplente, 0 cycles, no counted payments", () => {
    expect(isAwaitingFirstPayment({ effectiveStatus: "inadimplente", ciclosPagos: 0, countedPaymentIds: [] })).toBe(true);
  });
  it.each(["ativo", "trial", "cancelado"])("false for %s", (st) => {
    expect(isAwaitingFirstPayment({ effectiveStatus: st, ciclosPagos: 0, countedPaymentIds: [] })).toBe(false);
  });
  it("false when a cycle was paid", () => {
    expect(isAwaitingFirstPayment({ effectiveStatus: "inadimplente", ciclosPagos: 1, countedPaymentIds: [] })).toBe(false);
  });
  it("false with one counted payment id", () => {
    expect(isAwaitingFirstPayment({ effectiveStatus: "inadimplente", ciclosPagos: 0, countedPaymentIds: ["pay_1"] })).toBe(false);
  });
  it("false when ciclosPagos is undefined", () => {
    expect(isAwaitingFirstPayment({ effectiveStatus: "inadimplente", countedPaymentIds: [] })).toBe(false);
  });
  it("overdueFirstPaymentText exact copy", () => {
    expect(overdueFirstPaymentText(497, "2026-12-08")).toBe(
      "Não conseguimos cobrar sua primeira mensalidade de R$ 497, que venceu em 08/12. Suas marcas serão liberadas assim que o pagamento for confirmado. Atualize o pagamento agora e a gente libera tudo.",
    );
  });
});

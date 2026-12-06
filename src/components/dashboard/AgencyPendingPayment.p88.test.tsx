import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { AgencyPendingPayment } from "./AgencyPendingPayment";

const amount = () => (screen.getByTestId("agency-pending-amount").textContent ?? "").replace(/\u00a0/g, " ");
const p = (diferenca: number | null) => ({ plano: "influencia", invoiceUrl: "https://x", diferenca });

describe("P88 raise text names brand and plan", () => {
  it("raise with brand and plan", () => {
    render(<AgencyPendingPayment pendente={p(360)} kind="raise" brandName="Bacio di Latte" newPlanName="Influência" />);
    expect(amount()).toBe("Falta só o pagamento de R$ 360* para Bacio di Latte passar para o plano Influência.");
  });
  it("raise without brandName keeps old text", () => {
    render(<AgencyPendingPayment pendente={p(360)} kind="raise" newPlanName="Influência" />);
    expect(amount()).toBe("Falta só o pagamento de R$ 360*");
  });
  it("new keeps old text", () => {
    render(<AgencyPendingPayment pendente={p(360)} kind="new" brandName="Bacio di Latte" newPlanName="Influência" />);
    expect(amount()).toBe("Falta só o pagamento de R$ 360*");
  });
  it("valor null", () => {
    render(<AgencyPendingPayment pendente={p(null)} kind="raise" brandName="Bacio di Latte" newPlanName="Influência" />);
    expect(amount()).toBe("Falta só o pagamento");
  });
  it("help unchanged for raise", () => {
    render(<AgencyPendingPayment pendente={p(360)} kind="raise" brandName="Bacio di Latte" newPlanName="Influência" />);
    expect(screen.getByTestId("agency-pending-help").textContent).toBe("* É a diferença proporcional até o fim do ciclo. Assim que for confirmado, o novo plano passa a valer.");
  });
});

describe("P135 asterisco", () => {
  it("new com URL e valor: asterisco no valor e na ajuda", () => {
    render(<AgencyPendingPayment pendente={{ plano: "presenca", invoiceUrl: "https://x", diferenca: 447.3 }} kind="new" />);
    expect(amount()).toBe("Falta só o pagamento de R$ 447,30*");
    expect(screen.getByTestId("agency-pending-help").textContent).toBe("* É a parte proporcional até o fim do ciclo. Assim que for confirmado, a marca entra na assinatura.");
  });
  it("com valor e sem URL: sem asterisco", () => {
    render(<AgencyPendingPayment pendente={{ plano: "presenca", invoiceUrl: null, diferenca: 447.3 }} kind="new" />);
    expect(amount()).toBe("Falta só o pagamento de R$ 447,30");
    expect(screen.getByTestId("agency-pending-help").textContent).toBe("Abra o Histórico de faturas, logo abaixo, para pagar.");
  });
  it("sem valor: sem asterisco", () => {
    render(<AgencyPendingPayment pendente={{ plano: "presenca", invoiceUrl: "https://x", diferenca: null }} kind="new" />);
    expect(amount()).toBe("Falta só o pagamento");
  });
});

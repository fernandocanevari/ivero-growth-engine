import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { AgencyPendingAction, AgencyPendingPayment } from "./AgencyPendingPayment";

const amount = () => (screen.getByTestId("agency-pending-amount").textContent ?? "").replace(/\u00a0/g, " ");
const p = (diferenca: number | null) => ({ plano: "influencia", invoiceUrl: "https://x", diferenca });

describe("P88 raise text names brand and plan", () => {
  it("raise with brand and plan", () => {
    render(<AgencyPendingPayment pendente={p(360)} kind="raise" brandName="Bacio di Latte" newPlanName="Influência" />);
    expect(amount()).toBe("Falta só o pagamento para Bacio di Latte passar para o plano Influência.");
    expect((screen.getByTestId("agency-pending-value").textContent ?? "").replace(/\u00a0/g, " ")).toBe("R$ 360*");
  });
  it("raise without brandName keeps old text", () => {
    render(<AgencyPendingPayment pendente={p(360)} kind="raise" newPlanName="Influência" />);
    expect(screen.queryByTestId("agency-pending-amount")).toBeNull();
    expect((screen.getByTestId("agency-pending-value").textContent ?? "").replace(/\u00a0/g, " ")).toBe("R$ 360*");
  });
  it("new keeps old text", () => {
    render(<AgencyPendingPayment pendente={p(360)} kind="new" brandName="Bacio di Latte" newPlanName="Influência" />);
    expect(screen.queryByTestId("agency-pending-amount")).toBeNull();
    expect((screen.getByTestId("agency-pending-value").textContent ?? "").replace(/\u00a0/g, " ")).toBe("R$ 360*");
  });
  it("valor null", () => {
    render(<AgencyPendingPayment pendente={p(null)} kind="raise" brandName="Bacio di Latte" newPlanName="Influência" />);
    expect(screen.queryByTestId("agency-pending-amount")).toBeNull();
  });
  it("help unchanged for raise", () => {
    render(<AgencyPendingPayment pendente={p(360)} kind="raise" brandName="Bacio di Latte" newPlanName="Influência" />);
    expect(screen.getByTestId("agency-pending-help").textContent).toBe("* É a diferença proporcional até o fim do ciclo. Assim que for confirmado, o novo plano passa a valer.");
  });
});

describe("P135 asterisco", () => {
  it("new com URL e valor: asterisco no valor e na ajuda", () => {
    render(<AgencyPendingPayment pendente={{ plano: "presenca", invoiceUrl: "https://x", diferenca: 447.3 }} kind="new" />);
    expect(screen.queryByTestId("agency-pending-amount")).toBeNull();
    expect((screen.getByTestId("agency-pending-value").textContent ?? "").replace(/\u00a0/g, " ")).toBe("R$ 447,30*");
    expect(screen.getByTestId("agency-pending-help").textContent).toBe("* É a parte proporcional até o fim do ciclo. Assim que for confirmado, a marca entra na assinatura.");
  });
  it("com valor e sem URL: sem asterisco", () => {
    render(<AgencyPendingPayment pendente={{ plano: "presenca", invoiceUrl: null, diferenca: 447.3 }} kind="new" />);
    expect(amount()).toBe("Falta só o pagamento de R$ 447,30");
    expect(screen.getByTestId("agency-pending-help").textContent).toBe("Abra o Histórico de faturas, logo abaixo, para pagar.");
  });
  it("sem valor: sem asterisco", () => {
    render(<AgencyPendingPayment pendente={{ plano: "presenca", invoiceUrl: "https://x", diferenca: null }} kind="new" />);
    expect(screen.queryByTestId("agency-pending-amount")).toBeNull();
  });
});

describe("P135b valor abaixo do botão", () => {
  const val = () => (screen.getByTestId("agency-pending-value").textContent ?? "").replace(/\u00a0/g, " ");
  it("new com URL e valor: valor no mesmo container, depois do botão", () => {
    render(<AgencyPendingPayment pendente={{ plano: "presenca", invoiceUrl: "https://x", diferenca: 447.3 }} kind="new" />);
    expect(screen.queryByTestId("agency-pending-amount")).toBeNull();
    expect(val()).toBe("R$ 447,30*");
    const action = screen.getByTestId("agency-pending-action");
    const btn = screen.getByTestId("agency-pay-now");
    const v = screen.getByTestId("agency-pending-value");
    expect(btn.parentElement).toBe(action);
    expect(v.parentElement).toBe(action);
    expect(btn.compareDocumentPosition(v) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it("valor sem URL: sem ação e sem valor separado", () => {
    render(<AgencyPendingPayment pendente={{ plano: "presenca", invoiceUrl: null, diferenca: 447.3 }} kind="new" />);
    expect(screen.queryByTestId("agency-pending-value")).toBeNull();
    expect(screen.queryByTestId("agency-pending-action")).toBeNull();
    expect(amount()).toBe("Falta só o pagamento de R$ 447,30");
  });
  it("raise com marca e plano", () => {
    render(<AgencyPendingPayment pendente={p(360)} kind="raise" brandName="Bacio di Latte" newPlanName="Influência" />);
    expect(amount()).toBe("Falta só o pagamento para Bacio di Latte passar para o plano Influência.");
    expect(val()).toBe("R$ 360*");
  });
  it("bloco âmbar", () => {
    render(<AgencyPendingPayment pendente={p(360)} kind="new" />);
    expect(screen.getByTestId("agency-pending-block").className).toContain("bg-[#FAEEDA]");
  });
  it("actionInRow: só o texto", () => {
    render(<AgencyPendingPayment pendente={{ plano: "presenca", invoiceUrl: "https://x", diferenca: 447.3 }} kind="new" actionInRow />);
    expect(screen.queryByTestId("agency-pay-now")).toBeNull();
    expect(screen.queryByTestId("agency-pending-value")).toBeNull();
    expect(screen.queryByTestId("agency-pending-amount")).toBeNull();
    expect(screen.getByTestId("agency-pending-help").textContent?.startsWith("* ")).toBe(true);
  });
  it("AgencyPendingAction sem URL retorna null", () => {
    const { container } = render(<AgencyPendingAction pendente={{ plano: "presenca", invoiceUrl: null, diferenca: 10 }} />);
    expect(container.innerHTML).toBe("");
  });
});

import { AgencyInvoicesContext } from "./AgencySubscriptionOverview";
import type { BillingInvoice } from "@/hooks/useBillingInvoices";

describe("P136 prazo da cobrança", () => {
  const DL = "Pague até 09/12. Se passar do prazo, o pedido expira e você pode pedir de novo.";
  const invs = (over: Partial<BillingInvoice> = {}) => [{ id: "pay_1", dueDate: "2026-12-09", value: 447.3, status: "PENDING", invoiceUrl: "https://x", receiptUrl: null, billingType: "CREDIT_CARD", ...over }] as BillingInvoice[];
  const pend = (over: Record<string, unknown> = {}) => ({ plano: "presenca", invoiceUrl: "https://x", diferenca: 447.3, paymentId: "pay_1", ...over });
  const withCtx = (ui: JSX.Element, list = invs()) => render(<AgencyInvoicesContext.Provider value={list}>{ui}</AgencyInvoicesContext.Provider>);
  it("new: exact copy, between amount and help", () => {
    withCtx(<AgencyPendingPayment pendente={pend()} kind="new" />);
    const dl = screen.getByTestId("agency-pending-deadline");
    expect(dl.textContent).toBe(DL);
    const help = screen.getByTestId("agency-pending-help");
    expect(dl.compareDocumentPosition(help) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it("raise shows line", () => {
    withCtx(<AgencyPendingPayment pendente={pend()} kind="raise" brandName="Marca" newPlanName="Influência" />);
    expect(screen.getByTestId("agency-pending-deadline").textContent).toBe(DL);
  });
  it("actionInRow shows line", () => {
    withCtx(<AgencyPendingPayment pendente={pend()} kind="new" actionInRow />);
    expect(screen.getByTestId("agency-pending-deadline").textContent).toBe(DL);
  });
  it("no provider: no line", () => {
    render(<AgencyPendingPayment pendente={pend()} kind="new" />);
    expect(screen.queryByTestId("agency-pending-deadline")).toBeNull();
  });
  it("paymentId not in list: no line", () => {
    withCtx(<AgencyPendingPayment pendente={pend({ paymentId: "pay_x" })} kind="new" />);
    expect(screen.queryByTestId("agency-pending-deadline")).toBeNull();
  });
  it("OVERDUE: no line", () => {
    withCtx(<AgencyPendingPayment pendente={pend()} kind="new" />, invs({ status: "OVERDUE" }));
    expect(screen.queryByTestId("agency-pending-deadline")).toBeNull();
  });
  it("no invoiceUrl: no line", () => {
    withCtx(<AgencyPendingPayment pendente={pend({ invoiceUrl: null })} kind="new" />);
    expect(screen.queryByTestId("agency-pending-deadline")).toBeNull();
  });
  it("no paymentId: no line", () => {
    withCtx(<AgencyPendingPayment pendente={pend({ paymentId: undefined })} kind="new" />);
    expect(screen.queryByTestId("agency-pending-deadline")).toBeNull();
  });
  it("2027-01-05 shows 05/01", () => {
    withCtx(<AgencyPendingPayment pendente={pend()} kind="new" />, invs({ dueDate: "2027-01-05" }));
    expect(screen.getByTestId("agency-pending-deadline").textContent).toBe("Pague até 05/01. Se passar do prazo, o pedido expira e você pode pedir de novo.");
  });
});

describe("P142 sem a frase solta", () => {
  it("new com URL e valor: sem a frase solta, bloco e ajuda intactos", () => {
    render(<AgencyPendingPayment pendente={{ plano: "presenca", invoiceUrl: "https://x", diferenca: 447.3 }} kind="new" />);
    expect(screen.queryByTestId("agency-pending-amount")).toBeNull();
    expect(screen.getByTestId("agency-pending-block")).toBeInTheDocument();
    expect(screen.getByTestId("agency-pending-help").textContent).toBe("* É a parte proporcional até o fim do ciclo. Assim que for confirmado, a marca entra na assinatura.");
  });
  it("valor sem URL: a frase com o valor continua", () => {
    render(<AgencyPendingPayment pendente={{ plano: "presenca", invoiceUrl: null, diferenca: 447.3 }} kind="new" />);
    expect((screen.getByTestId("agency-pending-amount").textContent ?? "").replace(/\u00a0/g, " ")).toBe("Falta só o pagamento de R$ 447,30");
  });
  it("raise com marca e plano: a frase completa continua", () => {
    render(<AgencyPendingPayment pendente={p(360)} kind="raise" brandName="Bacio di Latte" newPlanName="Influência" />);
    expect((screen.getByTestId("agency-pending-amount").textContent ?? "").replace(/\u00a0/g, " ")).toBe("Falta só o pagamento para Bacio di Latte passar para o plano Influência.");
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let subRow: Record<string, unknown> | null = null;
let status: Record<string, unknown> = {};
let brands: Record<string, unknown>[] = [];
const invoke = vi.fn();

vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/access-cache", () => ({ invalidateAccessCache: () => {} }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit", "in"]) q[m] = () => q;
  q.maybeSingle = async () => ({ data: subRow, error: null });
  return {
    supabase: {
      from: () => q,
      functions: { invoke: (...a: unknown[]) => invoke(...a) },
      auth: {
        getUser: async () => ({ data: { user: { id: "u1" } } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
    },
  };
});
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn(), Navigate: () => null }));
vi.mock("@/hooks/useAuthUserId", () => ({ useAuthUserId: () => ({ userId: "u1" }) }));
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => ({ isAgency: true, isLoading: false }) }));
vi.mock("@/hooks/useAgencyBrands", () => ({ useAgencyBrands: () => ({ data: brands, isLoading: false }) }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => status }));

import AgencyBillingPage from "./AgencyBillingPage";
import { brandInitials, STATUS_PILL } from "@/components/dashboard/agency-billing-theme";
import { AgencyCancelledFrame } from "@/components/dashboard/AgencySubscriptionOverview";
import { INVOICE_STATUS_LABEL } from "@/hooks/useBillingInvoices";

const brand = (id: string, plano: string | null) => ({ id, brand_name: `Marca ${id}`, plano, plano_pretendido: plano ? null : "presenca", pendente: null });
const renderPage = () => render(<QueryClientProvider client={new QueryClient()}><AgencyBillingPage /></QueryClientProvider>);
const txt = (el: HTMLElement) => (el.textContent ?? "").replace(/\u00a0/g, " ");
const URL_PAY = "https://sandbox.asaas.com/i/abc";
const paidSetup = () => {
  subRow = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 497, desconto_volume_pct: 0 };
  status = { effectiveStatus: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null };
};
const rowsReady = async () => { await screen.findByTestId("agency-current-card"); return screen.getAllByTestId("agency-billing-row"); };
const listCalls = () => invoke.mock.calls.filter((c) => !(c[0] === "manage-subscription" && (c[1] as { body?: { action?: string } })?.body?.action === "list_invoices"));

const inv = (id: string, status: string) => ({ id, value: 497, dueDate: "2026-11-10", status, billingType: "CREDIT_CARD", invoiceUrl: "https://x/" + id, receiptUrl: null });
beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { success: true, invoices: [], next: null, overdue: null }, error: null });
});

describe("AgencyBillingPage P74: visual", () => {
  it("a. três cabeçalhos de seção", async () => {
    paidSetup(); brands = [brand("b1", "presenca")];
    renderPage();
    await rowsReady();
    for (const id of ["agency-section-payment", "agency-section-brands", "agency-section-history"]) expect(screen.getByTestId(id)).toBeInTheDocument();
  });

  it("b. conta paga: sem o card RESUMO MENSAL (o total fica no card Assinatura atual)", async () => {
    paidSetup(); brands = [brand("b1", "presenca")];
    renderPage();
    await rowsReady();
    expect(screen.queryByTestId("agency-quote")).toBeNull();
    expect(screen.queryByText("RESUMO MENSAL")).toBeNull();
  });

  it("c. pílulas do histórico: mesmos rótulos, classes diferentes", async () => {
    paidSetup(); brands = [brand("b1", "presenca")];
    invoke.mockResolvedValue({ data: { success: true, invoices: [inv("i1", "RECEIVED"), inv("i2", "PENDING"), inv("i3", "OVERDUE")], next: null, overdue: null }, error: null });
    renderPage();
    const rows = await screen.findAllByTestId("agency-invoice-row");
    const cell = (i: number) => rows[i].querySelectorAll("td")[2].querySelector("span") as HTMLElement;
    expect(txt(cell(0))).toBe(INVOICE_STATUS_LABEL.RECEIVED);
    expect(txt(cell(1))).toBe(INVOICE_STATUS_LABEL.PENDING);
    expect(txt(cell(2))).toBe(INVOICE_STATUS_LABEL.OVERDUE);
    expect(cell(0).className).toBe(STATUS_PILL.green);
    expect(cell(1).className).toBe(STATUS_PILL.amber);
    expect(cell(2).className).toBe(STATUS_PILL.softRed);
  });

  it("d. linha pendente: marca nova e subida de plano", async () => {
    paidSetup();
    brands = [{ ...brand("b1", "presenca"), pendente: { plano: "influencia", invoiceUrl: URL_PAY, diferenca: 133.33 } }, { ...brand("b2", null), pendente: { plano: "presenca", invoiceUrl: URL_PAY, diferenca: 402.57 } }];
    renderPage();
    const [r1, r2] = await rowsReady();
    for (const r of [r1, r2]) {
      expect(txt(within(r).getByTestId("agency-pending-label"))).toBe("Aguardando pagamento");
      expect(within(r).getByRole("button", { name: "Pagar agora" })).toBeInTheDocument();
      expect(within(r).queryByRole("combobox")).toBeNull();
    }
    expect(txt(within(r1).getByTestId("agency-pending-amount"))).toBe("Falta só o pagamento para Marca b1 passar para o plano Influência.");
    expect(txt(within(r1).getByTestId("agency-pending-value"))).toBe("R$ 133,33*");
    expect(txt(r1)).toContain("Plano Presença · contratado");
    expect(txt(within(r1).getByTestId("agency-pending-help"))).toBe("* É a diferença proporcional até o fim do ciclo. Assim que for confirmado, o novo plano passa a valer.");
    expect(txt(within(r2).getByTestId("agency-pending-amount"))).toBe("Falta só o pagamento");
    expect(txt(within(r2).getByTestId("agency-pending-value"))).toBe("R$ 402,57*");
    expect(txt(within(r2).getByTestId("agency-pending-help"))).toBe("* É a parte proporcional até o fim do ciclo. Assim que for confirmado, a marca entra na assinatura.");
  });

  it("e. Próxima cobrança: Status e Forma de pagamento inalterados", async () => {
    paidSetup(); brands = [brand("b1", "presenca")];
    const next = { ...inv("n1", "PENDING"), dueDate: "2020-01-01" };
    invoke.mockResolvedValue({ data: { success: true, invoices: [next], next, overdue: null }, error: null });
    renderPage();
    const card = await screen.findByTestId("agency-next-charge");
    await within(card).findByText("Status");
    expect(within(card).getByText("Forma de pagamento")).toBeInTheDocument();
    expect(within(card).getByText("Aguardando pagamento").className).toBe(STATUS_PILL.green);
    expect(within(card).getByText("Cartão de crédito").className).toBe(STATUS_PILL.neutral);
  });

  it("f. brandInitials", () => {
    expect(brandInitials("Bacio di Latte")).toBe("BL");
    expect(brandInitials("ibis")).toBe("IB");
    expect(brandInitials("Atacadão")).toBe("AT");
    expect(brandInitials("")).toBe("?");
    expect(brandInitials("  Selmi  ")).toBe("SE");
  });

  it("g. AgencyCancelledFrame mantém textos", () => {
    render(<QueryClientProvider client={new QueryClient()}><AgencyCancelledFrame brandsCount={2} acessoAte="2026-12-10T12:00:00Z"><div /></AgencyCancelledFrame></QueryClientProvider>);
    for (const t of ["Seu acesso vai até", "Cancelada", "2 marcas", "Cobrança encerrada", "Não haverá novas cobranças.", "Depois dessa data, é só voltar aqui para reativar. Suas marcas e planos continuam guardados."]) expect(screen.getByText(t)).toBeInTheDocument();
  });
});

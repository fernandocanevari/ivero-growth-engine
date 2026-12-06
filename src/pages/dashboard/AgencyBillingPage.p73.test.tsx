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

beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { success: true, invoices: [], next: null, overdue: null }, error: null });
});

describe("AgencyBillingPage P73: Pagar agora persistente", () => {
  it("1. marca nova pendente: valor, ajuda, botão, Select desabilitado com plano da cobrança, sem Incluir", async () => {
    paidSetup();
    brands = [brand("b1", "presenca"), { ...brand("b2", null), plano_pretendido: "autoridade", pendente: { plano: "presenca", invoiceUrl: URL_PAY, diferenca: 402.57 } }];
    renderPage();
    const r = (await rowsReady())[1];
    expect(txt(within(r).getByTestId("agency-pending-label"))).toBe("Aguardando pagamento");
    expect(txt(within(r).getByTestId("agency-pending-amount"))).toBe("Falta só o pagamento");
    expect(txt(within(r).getByTestId("agency-pending-value"))).toBe("R$ 402,57*");
    expect(within(r).getByTestId("agency-pending-help")).toHaveTextContent("* É a parte proporcional até o fim do ciclo. Assim que for confirmado, a marca entra na assinatura.");
    expect(within(r).getByRole("button", { name: "Pagar agora" })).toBeInTheDocument();
    expect(within(r).queryByRole("combobox")).toBeNull();
    expect(txt(r)).toContain("Plano Presença · R$ 497 por mês");
    expect(within(r).queryByRole("button", { name: "Incluir" })).toBeNull();
  });

  it("2. clique abre a fatura e não chama função", async () => {
    paidSetup();
    brands = [brand("b1", "presenca"), { ...brand("b2", null), pendente: { plano: "presenca", invoiceUrl: URL_PAY, diferenca: 402.57 } }];
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderPage();
    const r = (await rowsReady())[1];
    await screen.findByTestId("agency-invoice-history");
    const before = listCalls().length;
    fireEvent.click(within(r).getByTestId("agency-pay-now"));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(URL_PAY, "_blank", "noopener,noreferrer");
    expect(listCalls().length).toBe(before);
    expect(before).toBe(0);
    open.mockRestore();
  });

  it("3. render novo, sem toast: botão continua", async () => {
    paidSetup();
    brands = [brand("b1", "presenca"), { ...brand("b2", null), pendente: { plano: "presenca", invoiceUrl: URL_PAY, diferenca: 10 } }];
    const { toast } = await import("@/hooks/use-toast");
    renderPage();
    const r = (await rowsReady())[1];
    expect(within(r).getByTestId("agency-pay-now")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
  });

  it("4. contratada com subida pendente: status, botão, ajuda de plano, sem Gerenciar", async () => {
    paidSetup();
    brands = [{ ...brand("b1", "presenca"), pendente: { plano: "influencia", invoiceUrl: URL_PAY, diferenca: 133.33 } }];
    renderPage();
    const r = (await rowsReady())[0];
    expect(txt(within(r).getByTestId("agency-pending-label"))).toBe("Aguardando pagamento");
    expect(txt(within(r).getByTestId("agency-pending-amount"))).toBe("Falta só o pagamento para Marca b1 passar para o plano Influência.");
    expect(txt(within(r).getByTestId("agency-pending-value"))).toBe("R$ 133,33*");
    expect(within(r).getByTestId("agency-pay-now")).toBeInTheDocument();
    expect(within(r).getByTestId("agency-pending-help")).toHaveTextContent("* É a diferença proporcional até o fim do ciclo. Assim que for confirmado, o novo plano passa a valer.");
    expect(within(r).queryByRole("button", { name: /Gerenciar/ })).toBeNull();
  });

  it("5. sem invoiceUrl: sem botão, texto de fallback", async () => {
    paidSetup();
    brands = [brand("b1", "presenca"), { ...brand("b2", null), pendente: { plano: "presenca", invoiceUrl: null, diferenca: 50 } }];
    renderPage();
    const r = (await rowsReady())[1];
    expect(within(r).queryByTestId("agency-pay-now")).toBeNull();
    expect(txt(within(r).getByTestId("agency-pending-help"))).toBe("Abra o Histórico de faturas, logo abaixo, para pagar.");
  });

  it("6. sem diferenca: só 'Aguardando pagamento' e botão presente", async () => {
    paidSetup();
    brands = [brand("b1", "presenca"), { ...brand("b2", null), pendente: { plano: "presenca", invoiceUrl: URL_PAY } }];
    renderPage();
    const r = (await rowsReady())[1];
    expect(txt(within(r).getByTestId("agency-pending-amount"))).toBe("Falta só o pagamento");
    expect(within(r).getByTestId("agency-pay-now")).toBeInTheDocument();
  });

  it("7. sem pendente: sem Pagar agora, Select habilitado, Incluir presente", async () => {
    paidSetup();
    brands = [brand("b1", "presenca"), brand("b2", null)];
    renderPage();
    const r = (await rowsReady())[1];
    expect(within(r).queryByTestId("agency-pay-now")).toBeNull();
    expect(within(r).getByRole("combobox", { name: "Plano de Marca b2" })).not.toBeDisabled();
    expect(within(r).getByRole("button", { name: "Incluir" })).toBeInTheDocument();
  });
});

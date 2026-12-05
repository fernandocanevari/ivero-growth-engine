import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let subRow: Record<string, unknown> | null = null;
let status: Record<string, unknown> = {};
let brands: Record<string, unknown>[] = [];
const invoke = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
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
vi.mock("@/components/checkout/CpfCnpjDialog", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/checkout/CpfCnpjDialog")>()),
  loadOwnDocument: async () => [],
  CpfCnpjDialog: () => null,
}));
vi.mock("@/hooks/useAuthUserId", () => ({ useAuthUserId: () => ({ userId: "u1" }) }));
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => ({ isAgency: true, isLoading: false }) }));
vi.mock("@/hooks/useAgencyBrands", () => ({ useAgencyBrands: () => ({ data: brands, isLoading: false }) }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => status }));

import AgencyBillingPage from "./AgencyBillingPage";

const brand = (id: string, plano: string | null, extra: Record<string, unknown> = {}) =>
  ({ id, brand_name: `Marca ${id}`, plano, plano_pretendido: null, pendente: null, ...extra });
const renderPage = () => render(<QueryClientProvider client={new QueryClient()}><AgencyBillingPage /></QueryClientProvider>);
const txt = (el: HTMLElement) => (el.textContent ?? "").replace(/\u00a0/g, " ");
const running = { effectiveStatus: "cancelado", status: "cancelado", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null, ciclosPagos: 2, dataVencimento: "2099-01-15T15:00:00Z", canceladoAcessoAte: "2099-01-15T15:00:00Z" };
const invoicesOk = { data: { success: true, invoices: [], next: null, overdue: null }, error: null };
const checkoutCalls = () => invoke.mock.calls.filter((c) => c[0] === "create-checkout");
const clickReactivate = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Reativar assinatura" }));
  await waitFor(() => expect(checkoutCalls().length).toBe(1));
  return (checkoutCalls()[0][1] as { body: { agency: { brands: unknown[] } } }).body.agency.brands;
};

beforeEach(() => {
  invoke.mockReset();
  invoke.mockImplementation(async (fn: string) => fn === "create-checkout"
    ? { data: { success: true, checkoutUrl: "https://checkout.invalid/x", retomaAcesso: true }, error: null } : invoicesOk);
  Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, set href(_v: string) {}, get href() { return "http://localhost/"; } } });
  subRow = { status: "cancelado", ciclo_contratado: "mensal", asaas_subscription_id: null, valor_consolidado: 1, desconto_volume_pct: 0 };
  status = running;
});

const quoteText = async () => txt(await screen.findByTestId("agency-quote"));
const paidSub = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 2061.9, desconto_volume_pct: 10 };
const paidStatus = { effectiveStatus: "ativo", status: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null, ciclosPagos: 2, dataVencimento: "2099-01-15T15:00:00Z" };

describe("AgencyBillingPage P106: resumo mensal da cancelada com acesso = valor da retomada", () => {
  it("(a) Presença saindo → Subtotal (2 marcas), desconto 0%, total R$ 1.794", async () => {
    brands = [brand("b1", "influencia"), brand("b2", "influencia"), brand("b3", "presenca", { saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    const q = await quoteText();
    expect(q).toContain("Subtotal (2 marcas)R$ 1.794");
    expect(q).toContain("Desconto por volume (0%)");
    expect(q).toContain("Total mensalR$ 1.794");
    expect(q).not.toContain("2.061,90");
  });

  it("(b) plano menor agendado → resumo usa o plano menor", async () => {
    brands = [brand("b1", "influencia", { planoAgendado: "presenca", planoAgendadoEm: "2099-01-15" }), brand("b2", "influencia")];
    renderPage();
    const q = await quoteText();
    expect(q).toContain("Subtotal (2 marcas)R$ 1.394");
    expect(q).toContain("Total mensalR$ 1.394");
  });

  it("(c) sem agendamentos, 3 marcas → igual a hoje", async () => {
    brands = [brand("b1", "influencia"), brand("b2", "influencia"), brand("b3", "presenca")];
    renderPage();
    const q = await quoteText();
    expect(q).toContain("Subtotal (3 marcas)R$ 2.291");
    expect(q).toContain("Desconto por volume (10%)");
    expect(q).toContain("Total mensalR$ 2.061,90");
  });

  it("(d) agência paga ativa com saída agendada → sem card de resumo; o card Assinatura atual mostra as 3 contratadas", async () => {
    subRow = paidSub; status = paidStatus;
    brands = [brand("b1", "influencia"), brand("b2", "influencia"), brand("b3", "presenca", { saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    expect(screen.queryByTestId("agency-quote")).toBeNull();
    expect(txt(await screen.findByTestId("agency-current-card"))).toContain("3 marcas na assinatura");
  });
});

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
const _unused = async () => {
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

const NEW = "A marca ibis continua com você até 26/01. Depois disso, a mensalidade passa para R$ 1.794, com 2 marcas.";
const paidSub = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 2061.9, desconto_volume_pct: 10 };
const paidStatus = { effectiveStatus: "ativo", status: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null, ciclosPagos: 2, dataVencimento: "2099-01-26T15:00:00Z" };

describe("AgencyBillingPage P107: frase da marca de saída", () => {
  it("(e) cancelada com acesso, uma marca 'ibis' saindo → frase nova", async () => {
    brands = [brand("b1", "influencia"), brand("b2", "influencia"), brand("b3", "presenca", { brand_name: "ibis", saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    expect(txt(await screen.findByTestId("agency-current-next-change"))).toBe(NEW);
  });
  it("(f) duas marcas saindo → frase antiga", async () => {
    brands = [brand("b1", "influencia"), brand("b2", "presenca", { saidaAgendadaEm: "2099-01-26" }), brand("b3", "presenca", { saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    expect(txt(await screen.findByTestId("agency-current-next-change"))).toBe("Em 26/01 passa para R$ 897, com 1 marca.");
  });
  it("(g) só downgrade → frase antiga", async () => {
    brands = [brand("b1", "influencia", { planoAgendado: "presenca", planoAgendadoEm: "2099-01-26" }), brand("b2", "influencia")];
    renderPage();
    expect(txt(await screen.findByTestId("agency-current-next-change"))).toBe("Em 26/01 passa para R$ 1.394, com 2 marcas.");
  });
  it("(h) agência ativa paga com uma marca saindo → frase nova e título com ' na assinatura'", async () => {
    subRow = paidSub; status = paidStatus;
    brands = [brand("b1", "influencia"), brand("b2", "influencia"), brand("b3", "presenca", { brand_name: "ibis", saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    expect(txt(await screen.findByTestId("agency-brand-schedule"))).toContain(NEW);
    expect(screen.queryByTestId("agency-current-next-change")).toBeNull();
    expect(txt(screen.getByText("3 marcas"))).toBe("3 marcas na assinatura");
  });
});

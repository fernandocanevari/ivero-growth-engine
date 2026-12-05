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

const brand = (id: string, plano: string | null, pretendido: string | null = null, extra: Record<string, unknown> = {}) =>
  ({ id, brand_name: `Marca ${id}`, plano, plano_pretendido: pretendido, pendente: null, ...extra });
const renderPage = () => render(<QueryClientProvider client={new QueryClient()}><AgencyBillingPage /></QueryClientProvider>);
const txt = (el: HTMLElement) => (el.textContent ?? "").replace(/\u00a0/g, " ");
const running = { effectiveStatus: "cancelado", status: "cancelado", isLoading: false, isPaid: false, plano: null, trialEndsAt: "2099-01-15T15:00:00Z", carenciaAte: null, ciclosPagos: 0, dataVencimento: "2099-01-15T15:00:00Z", canceladoAcessoAte: "2099-01-15T15:00:00Z" };
const invoicesOk = { data: { success: true, invoices: [], next: null, overdue: null }, error: null };
const checkoutCalls = () => invoke.mock.calls.filter((c) => c[0] === "create-checkout");
const NEW = "Depois dessa data, é só voltar aqui para reativar. Suas marcas e planos continuam guardados.";
const quoteText = async () => txt(await screen.findByTestId("agency-quote"));
const rowsText = async () => (await screen.findAllByTestId("agency-billing-row")).map(txt);

beforeEach(() => {
  invoke.mockReset();
  invoke.mockImplementation(async (fn: string) => fn === "create-checkout"
    ? { data: { success: true, checkoutUrl: "https://checkout.invalid/x", retomaAcesso: true }, error: null } : invoicesOk);
  Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, set href(_v: string) {}, get href() { return "http://localhost/"; } } });
  subRow = { status: "cancelado", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: null, desconto_volume_pct: null };
  status = running;
});

describe("AgencyBillingPage P109: cancelada com acesso conta plano ?? plano_pretendido", () => {
  it("(a) trial cancelado, 1 marca só com plano_pretendido → 1 marca, R$ 497, botão e body", async () => {
    brands = [brand("b1", null, "presenca")];
    renderPage();
    const card = txt(await screen.findByTestId("agency-current-card"));
    expect(card).toContain("1 marca na assinatura");
    const q = await quoteText();
    expect(q).toContain("Subtotal (1 marca)R$ 497");
    expect(q).toContain("Total mensalR$ 497");
    const rows = await rowsText();
    expect(rows[0]).toContain("Plano Presença");
    expect(rows[0]).toContain("R$ 497");
    expect(rows[0]).not.toContain("Sem plano contratado");
    expect(screen.queryByText(NEW)).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Reativar assinatura" }));
    await waitFor(() => expect(checkoutCalls().length).toBe(1));
    expect((checkoutCalls()[0][1] as { body: { agency: { brands: unknown[] } } }).body.agency.brands).toEqual([{ brand_id: "b1", plano: "presenca" }]);
  });

  it("(b) cancelamento pago com plano definido → igual ao P106", async () => {
    status = { ...running, isPaid: true, ciclosPagos: 2, trialEndsAt: null };
    brands = [brand("b1", "influencia"), brand("b2", "influencia"), brand("b3", "presenca", null, { saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    const q = await quoteText();
    expect(q).toContain("Subtotal (2 marcas)R$ 1.794");
    expect(q).toContain("Total mensalR$ 1.794");
    expect(txt(await screen.findByTestId("agency-current-card"))).toContain("3 marcas na assinatura");
    fireEvent.click(await screen.findByRole("button", { name: "Reativar assinatura" }));
    await waitFor(() => expect(checkoutCalls().length).toBe(1));
    expect((checkoutCalls()[0][1] as { body: { agency: { brands: unknown[] } } }).body.agency.brands)
      .toEqual([{ brand_id: "b1", plano: "influencia" }, { brand_id: "b2", plano: "influencia" }]);
  });

  it("(c) sem plano nem plano_pretendido → não conta, sem botão, frase nova", async () => {
    brands = [brand("b1", null, null)];
    renderPage();
    expect(txt(await screen.findByTestId("agency-current-card"))).toContain("0 marcas na assinatura");
    expect(await screen.findByText(NEW)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reativar assinatura" })).toBeNull();
    expect((await rowsText())[0]).toContain("Sem plano contratado");
  });

  it("(d) agência paga ativa com marca só com plano_pretendido → não conta", async () => {
    subRow = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 497, desconto_volume_pct: 0 };
    status = { effectiveStatus: "ativo", status: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null, ciclosPagos: 2, dataVencimento: "2099-01-15T15:00:00Z", canceladoAcessoAte: null };
    brands = [brand("b1", "presenca"), brand("b2", null, "influencia")];
    renderPage();
    expect(screen.queryByTestId("agency-quote")).toBeNull();
    expect(txt(await screen.findByTestId("agency-current-card"))).toContain("1 marca na assinatura");
    expect((await rowsText())[1]).toContain("Sem plano contratado");
    expect(txt(await screen.findByTestId("agency-current-card"))).not.toContain("1.394");
  });

  it("(e) trial com cartão continua contando como hoje (plano ?? plano_pretendido)", async () => {
    subRow = { status: "trial", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: null, desconto_volume_pct: null };
    status = { effectiveStatus: "trial", isLoading: false, isPaid: false, plano: null, trialEndsAt: "2099-01-15T15:00:00Z", carenciaAte: null };
    brands = [brand("b1", null, "presenca"), brand("b2", null, null)];
    renderPage();
    expect(txt(await screen.findByTestId("agency-current-card"))).toContain("1 marca na assinatura");
    expect(screen.queryByRole("button", { name: "Reativar assinatura" })).toBeNull();
  });
});

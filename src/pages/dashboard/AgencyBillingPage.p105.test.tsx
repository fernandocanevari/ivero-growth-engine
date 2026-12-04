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

describe("AgencyBillingPage P105: retomada respeita agendamentos", () => {
  it("marca de saída fica fora do body; linha mostra 'Termina em'; card mostra nextChange; sem botões de ação", async () => {
    brands = [brand("b1", "influencia"), brand("b2", "influencia"), brand("b3", "presenca", { saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    const pill = await screen.findByTestId("agency-cancelled-schedule");
    expect(txt(pill)).toBe("Termina em 26/01");
    expect(txt(screen.getByTestId("agency-current-next-change"))).toBe("A marca Marca b3 continua com você até 26/01. Depois disso, a mensalidade passa para R$ 1.794, com 2 marcas.");
    expect(screen.queryByRole("button", { name: "Manter marca" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Manter o plano atual" })).toBeNull();
    expect(await clickReactivate()).toEqual([{ brand_id: "b1", plano: "influencia" }, { brand_id: "b2", plano: "influencia" }]);
    expect(invoke.mock.calls.some((c) => c[0] === "agency-manage-brand")).toBe(false);
  });

  it("plano menor agendado → body leva o plano menor e a linha mostra 'Plano X inicia em'", async () => {
    brands = [brand("b1", "influencia", { planoAgendado: "presenca", planoAgendadoEm: "2099-01-15" }), brand("b2", "influencia")];
    renderPage();
    expect(txt(await screen.findByTestId("agency-cancelled-schedule"))).toBe("Plano Presença inicia em 15/01");
    expect(await clickReactivate()).toEqual([{ brand_id: "b1", plano: "presenca" }, { brand_id: "b2", plano: "influencia" }]);
  });

  it("todas as marcas saindo → sem botão de reativar", async () => {
    brands = [brand("b1", "influencia", { saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    await screen.findByTestId("agency-cancelled-summary");
    expect(screen.queryByRole("button", { name: "Reativar assinatura" })).toBeNull();
  });

  it("sem agendamentos → body igual ao P103b, sem linha de agendamento nem nextChange", async () => {
    brands = [brand("b1", "presenca"), brand("b2", "influencia"), brand("b3", "autoridade"), brand("b4", null)];
    renderPage();
    await screen.findByTestId("agency-reactivate-note");
    expect(screen.queryByTestId("agency-cancelled-schedule")).toBeNull();
    expect(screen.queryByTestId("agency-current-next-change")).toBeNull();
    expect(await clickReactivate()).toEqual([{ brand_id: "b1", plano: "presenca" }, { brand_id: "b2", plano: "influencia" }, { brand_id: "b3", plano: "autoridade" }]);
  });
});

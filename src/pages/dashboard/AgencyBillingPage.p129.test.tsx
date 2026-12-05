import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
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
import { PLANOS } from "@/lib/pricing-rules";

const brand = (id: string, plano: string | null, extra: Record<string, unknown> = {}) =>
  ({ id, brand_name: `Marca ${id}`, plano, plano_pretendido: null, pendente: null, ...extra });
const renderPage = () => render(<QueryClientProvider client={new QueryClient()}><AgencyBillingPage /></QueryClientProvider>);
const txt = (el: HTMLElement) => (el.textContent ?? "").replace(/\u00a0/g, " ");
const running = { effectiveStatus: "cancelado", status: "cancelado", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null, ciclosPagos: 2, dataVencimento: "2099-01-15T15:00:00Z", canceladoAcessoAte: "2099-01-15T15:00:00Z" };
const invoicesOk = { data: { success: true, invoices: [], next: null, overdue: null }, error: null };
const NEW = "A marca ibis continua com você até 26/01. Depois disso, a mensalidade passa para R$ 1.794, com 2 marcas.";
const paidSub = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 2061.9, desconto_volume_pct: 10 };
const paidStatus = { effectiveStatus: "ativo", status: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null, ciclosPagos: 2, dataVencimento: "2099-01-26T15:00:00Z" };

beforeEach(() => {
  invoke.mockReset();
  invoke.mockImplementation(async (name: string) =>
    name === "agency-manage-brand" ? { data: { ok: true, after: { total: 1794 } }, error: null } : invoicesOk);
  subRow = { status: "cancelado", ciclo_contratado: "mensal", asaas_subscription_id: null, valor_consolidado: 1, desconto_volume_pct: 0 };
  status = running;
});
const paid = () => { subRow = paidSub; status = paidStatus; };

describe("AgencyBillingPage P129 — sem faixa superior no estado pago", () => {
  it("1. plano menor agendado: sem faixa superior; faixa de agendamento e pílula continuam", async () => {
    paid();
    brands = [brand("b1", "influencia", { planoAgendado: "presenca", planoAgendadoEm: "2099-01-26" }), brand("b2", "presenca")];
    renderPage();
    await screen.findByTestId("agency-schedule-band");
    expect(screen.getAllByTestId("agency-brand-schedule-pill").length).toBeGreaterThan(0);
    expect(screen.queryByTestId("agency-next-change-band")).toBeNull();
    expect(screen.queryByTestId("agency-current-next-change")).toBeNull();
  });
  it("2. uma marca saindo: sem faixa superior; card Próxima cobrança presente", async () => {
    paid();
    brands = [brand("b1", "influencia"), brand("b2", "influencia"), brand("b3", "presenca", { brand_name: "ibis", saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    await screen.findByTestId("agency-schedule-band");
    expect(screen.getByTestId("agency-next-charge")).toBeInTheDocument();
    expect(screen.queryByTestId("agency-next-change-band")).toBeNull();
  });
  it("3. três marcas saindo de quatro: sem faixa superior; três linhas na faixa", async () => {
    paid();
    brands = [brand("b1", "influencia"), ...["b2", "b3", "b4"].map((id) => brand(id, "presenca", { saidaAgendadaEm: "2099-01-26" }))];
    renderPage();
    expect(await screen.findAllByTestId("agency-schedule-band-row")).toHaveLength(3);
    expect(screen.queryByTestId("agency-next-change-band")).toBeNull();
  });
  it("4. inadimplente (AgencyBillingFrame, não pago) com marca saindo: faixa superior continua", async () => {
    subRow = { ...paidSub, status: "inadimplente" };
    status = { ...paidStatus, effectiveStatus: "inadimplente", status: "inadimplente" };
    brands = [brand("b1", "influencia"), brand("b2", "presenca", { saidaAgendadaEm: "2099-01-26" }), brand("b3", "presenca", { saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    const band = await screen.findByTestId("agency-next-change-band");
    expect(within(band).getByTestId("agency-current-next-change")).toBeInTheDocument();
  });
});

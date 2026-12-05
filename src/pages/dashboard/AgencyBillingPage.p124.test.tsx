import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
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
const NEW = "A marca ibis continua com você até 26/01. Depois disso, a mensalidade passa para R$ 1.794, com 2 marcas.";
const paidSub = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 2061.9, desconto_volume_pct: 10 };
const paidStatus = { effectiveStatus: "ativo", status: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null, ciclosPagos: 2, dataVencimento: "2099-01-26T15:00:00Z" };

beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue(invoicesOk);
  subRow = { status: "cancelado", ciclo_contratado: "mensal", asaas_subscription_id: null, valor_consolidado: 1, desconto_volume_pct: 0 };
  status = running;
});

describe("AgencyBillingPage P124", () => {
  it("(1) paid, one leaving brand: merged text in the band under the list, no top band", async () => {
    subRow = paidSub; status = paidStatus;
    brands = [brand("b1", "influencia"), brand("b2", "influencia"), brand("b3", "presenca", { brand_name: "ibis", saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    const box = await screen.findByTestId("agency-schedule-band");
    expect(txt(box)).toContain(NEW);
    expect(txt(box)).toContain("R$ 1.794, com 2 marcas.");
    expect(screen.queryByTestId("agency-next-change-band")).toBeNull();
    expect(screen.queryByTestId("agency-current-next-change")).toBeNull();
    expect(screen.queryByTestId("agency-brand-schedule")).toBeNull();
  });

  it("(2) paid, two leaving brands: not-merged text in the band rows, top band shows the line", async () => {
    subRow = paidSub; status = paidStatus;
    brands = [brand("b1", "influencia"), brand("b2", "presenca", { saidaAgendadaEm: "2099-01-26" }), brand("b3", "presenca", { saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    const band = await screen.findByTestId("agency-next-change-band");
    const boxes = screen.getAllByTestId("agency-schedule-band-row");
    expect(boxes).toHaveLength(2);
    for (const b of boxes) expect(txt(b)).toContain("Na próxima mensalidade ela não entra mais.");
    expect(txt(within(band).getByTestId("agency-current-next-change"))).toBe("Em 26/01 passa para R$ 897, com 1 marca.");
  });

  it("(3) cancelled with access: line inside the current card, no band", async () => {
    brands = [brand("b1", "influencia"), brand("b2", "influencia"), brand("b3", "presenca", { brand_name: "ibis", saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    const line = await screen.findByTestId("agency-current-next-change");
    expect(screen.getByTestId("agency-current-card")).toContainElement(line);
    expect(screen.queryByTestId("agency-next-change-band")).toBeNull();
  });
});

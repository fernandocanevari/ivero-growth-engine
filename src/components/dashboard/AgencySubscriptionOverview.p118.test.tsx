import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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

import AgencyBillingPage from "@/pages/dashboard/AgencyBillingPage";
import { AgencySubscriptionOverview, type AgencyOverviewProps } from "./AgencySubscriptionOverview";
import { formatBRL } from "@/lib/pricing-rules";

const base: AgencyOverviewProps = {
  effectiveStatus: "ativo",
  plano: "presenca",
  trialEndsAt: null,
  carenciaAte: null,
  isPaid: true,
  statusLoading: false,
  brandsCount: 3,
  valorTotal: 2061.9,
  descontoPct: 10,
  invoices: [],
  next: null,
  overdue: null,
  invoicesLoading: false,
};
const brand = (id: string, plano: string | null) => ({ id, brand_name: `Marca ${id}`, plano, plano_pretendido: plano ? null : "presenca", pendente: null });
const renderPage = () => render(<QueryClientProvider client={new QueryClient()}><AgencyBillingPage /></QueryClientProvider>);
const txt = (el: HTMLElement) => (el.textContent ?? "").replace(/\u00a0/g, " ");

beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { success: true, invoices: [], next: null, overdue: null }, error: null });
});

describe("Agency subscription summary (P118)", () => {
  it("shows the discount detail in the current subscription card", () => {
    render(<AgencySubscriptionOverview {...base} subtotal={2291} descontoValor={229.1} />);
    expect(txt(screen.getByTestId("agency-current-discount-detail"))).toBe(`${formatBRL(2291)} das marcas, menos ${formatBRL(229.1)} de desconto.`.replace(/\u00a0/g, " "));
  });

  it("omits the discount detail with 0% or without both amounts", () => {
    const { rerender } = render(<AgencySubscriptionOverview {...base} descontoPct={0} subtotal={2291} descontoValor={229.1} />);
    expect(screen.queryByTestId("agency-current-discount-detail")).toBeNull();
    rerender(<AgencySubscriptionOverview {...base} />);
    expect(screen.queryByTestId("agency-current-discount-detail")).toBeNull();
  });

  it("removes the monthly summary for a paid account", async () => {
    subRow = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 497, desconto_volume_pct: 0 };
    status = { effectiveStatus: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null };
    brands = [brand("b1", "presenca")];
    renderPage();
    expect(await screen.findByTestId("agency-current-card")).toBeInTheDocument();
    expect(screen.queryByTestId("agency-quote")).toBeNull();
    expect(screen.queryByText("RESUMO MENSAL")).toBeNull();
  });

  it("keeps the monthly summary and activation button before subscribing", async () => {
    subRow = null;
    status = { effectiveStatus: "trial_expirado", isLoading: false, isPaid: false, plano: null, trialEndsAt: null, carenciaAte: null };
    brands = [brand("b1", null)];
    renderPage();
    expect(await screen.findByRole("button", { name: "Ativar assinatura da agência" })).toBeInTheDocument();
    expect(screen.getByTestId("agency-quote")).toBeInTheDocument();
  });

  it("keeps the monthly summary and first-charge banner for a trial with card", async () => {
    subRow = { status: "trial", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: null, desconto_volume_pct: 0 };
    status = { effectiveStatus: "trial", isLoading: false, isPaid: false, plano: "presenca", trialEndsAt: "2099-12-20T12:00:00Z", carenciaAte: null };
    brands = [brand("b1", null)];
    renderPage();
    expect(await screen.findByTestId("agency-trial-firstcharge")).toBeInTheDocument();
    expect(screen.getByTestId("agency-quote")).toBeInTheDocument();
  });
});

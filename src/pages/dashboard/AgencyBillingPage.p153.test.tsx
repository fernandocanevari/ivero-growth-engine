import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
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
  return { supabase: {
    from: () => q,
    functions: { invoke: (...a: unknown[]) => invoke(...a) },
    auth: {
      getUser: async () => ({ data: { user: { id: "u1" } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  } };
});
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn(), Navigate: () => null }));
vi.mock("@/hooks/useAuthUserId", () => ({ useAuthUserId: () => ({ userId: "u1" }) }));
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => ({ isAgency: true, isLoading: false }) }));
vi.mock("@/hooks/useAgencyBrands", () => ({ useAgencyBrands: () => ({ data: brands, isLoading: false }) }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => status }));

import AgencyBillingPage from "./AgencyBillingPage";

const renderPage = () => render(<QueryClientProvider client={new QueryClient()}><AgencyBillingPage /></QueryClientProvider>);
const txt = (el: HTMLElement) => (el.textContent ?? "").replace(/\u00a0/g, " ");
const oneBrand = () => [{ id: "b1", brand_name: "Marca b1", plano: null, plano_pretendido: "presenca", pendente: null }];
const overdue = (ciclosPagos?: number) => {
  subRow = { status: "inadimplente", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: null, desconto_volume_pct: null };
  status = { effectiveStatus: "inadimplente", isLoading: false, isPaid: false, plano: "presenca", trialEndsAt: null, carenciaAte: null };
  if (ciclosPagos !== undefined) status.ciclosPagos = ciclosPagos;
};

beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { success: true, invoices: [], next: null, overdue: null }, error: null });
});

describe("AgencyBillingPage P153 overdue before first payment", () => {
  it("a. ciclosPagos 0, 1 brand presenca pretendida: card 1 marca R$ 497; row Plano Presença R$ 497", async () => {
    brands = oneBrand();
    overdue(0);
    renderPage();
    const card = await screen.findByTestId("agency-current-card");
    expect(txt(card)).toContain("1 marca na assinatura");
    expect(txt(card)).toContain("R$ 497");
    expect(txt(card)).not.toContain("0 marcas");
    const row = screen.getByTestId("agency-billing-row");
    expect(within(row).getByText("Plano Presença")).toBeInTheDocument();
    expect(txt(row)).toContain("R$ 497");
    expect(txt(row)).not.toContain("Sem plano contratado");
  });

  it("b. ciclosPagos 0, 2 brands (influencia 897 + presenca 497): card 2 marcas R$ 1.394", async () => {
    brands = [
      { id: "b1", brand_name: "Marca b1", plano: null, plano_pretendido: "influencia", pendente: null },
      { id: "b2", brand_name: "Marca b2", plano: null, plano_pretendido: "presenca", pendente: null },
    ];
    overdue(0);
    renderPage();
    const card = await screen.findByTestId("agency-current-card");
    expect(txt(card)).toContain("2 marcas na assinatura");
    expect(txt(card)).toContain("R$ 1.394");
    const rows = screen.getAllByTestId("agency-billing-row");
    expect(within(rows[0]).getByText("Plano Influência")).toBeInTheDocument();
    expect(txt(rows[0])).toContain("R$ 897");
    expect(within(rows[1]).getByText("Plano Presença")).toBeInTheDocument();
    expect(txt(rows[1])).toContain("R$ 497");
  });

  it("c. ciclosPagos 2 (paid before): 0 marcas, row Sem plano contratado (P92 kept)", async () => {
    brands = oneBrand();
    overdue(2);
    renderPage();
    const card = await screen.findByTestId("agency-current-card");
    expect(txt(card)).toContain("0 marcas na assinatura");
    expect(txt(screen.getByTestId("agency-billing-row"))).toContain("Sem plano contratado");
  });

  it("d. ciclosPagos undefined: 0 marcas, row Sem plano contratado", async () => {
    brands = oneBrand();
    overdue();
    renderPage();
    const card = await screen.findByTestId("agency-current-card");
    expect(txt(card)).toContain("0 marcas na assinatura");
    expect(txt(screen.getByTestId("agency-billing-row"))).toContain("Sem plano contratado");
  });
});

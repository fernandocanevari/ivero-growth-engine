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

beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { success: true, invoices: [], next: null, overdue: null }, error: null });
});

describe("AgencyBillingPage P70", () => {
  it("não ativada: sem os blocos novos", async () => {
    subRow = null;
    status = { effectiveStatus: "trial_expirado", isLoading: false, isPaid: false, plano: null, trialEndsAt: null, carenciaAte: null };
    brands = [brand("b1", null)];
    renderPage();
    expect(await screen.findByRole("button", { name: "Ativar assinatura da agência" })).toBeInTheDocument();
    expect(screen.queryByTestId("agency-current-card")).toBeNull();
    expect(screen.queryByTestId("agency-invoice-history")).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("ativada: blocos novos, sem 'multa', cotação só das marcas com plano", async () => {
    subRow = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 994, desconto_volume_pct: 0 };
    status = { effectiveStatus: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null };
    brands = [brand("b1", "presenca"), brand("b2", "presenca"), brand("b3", null)];
    renderPage();
    const card = await screen.findByTestId("agency-current-card");
    expect(txt(card)).toContain("2 marcas");
    expect(screen.getByTestId("agency-next-charge")).toBeInTheDocument();
    expect(await screen.findByTestId("agency-invoice-history")).toBeInTheDocument();
    const quote = screen.getByTestId("agency-quote");
    expect(txt(quote)).toContain("Subtotal (2 marcas)");
    expect(txt(quote)).toContain("Desconto por volume (0%)");
    expect(txt(quote)).toContain("Total mensalR$ 994");
    const rows = screen.getAllByTestId("agency-billing-row");
    expect(txt(rows[0])).toContain("R$ 497");
    expect(within(rows[2]).getByRole("button", { name: "Incluir" })).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(/multa/i);
  });
});

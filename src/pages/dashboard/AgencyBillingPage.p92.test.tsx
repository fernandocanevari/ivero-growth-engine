import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let subRow: Record<string, unknown> | null = null;
let status: Record<string, unknown> = {};
const brands = [
  { id: "b1", brand_name: "Marca b1", plano: "presenca", plano_pretendido: null, pendente: null },
  { id: "b2", brand_name: "Marca b2", plano: "presenca", plano_pretendido: null, pendente: null },
  { id: "b3", brand_name: "Marca b3", plano: null, plano_pretendido: "presenca", pendente: null },
];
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
const subscription = (effectiveStatus: string) => {
  subRow = { status: effectiveStatus, ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 994, desconto_volume_pct: 0 };
  status = { effectiveStatus, isLoading: false, isPaid: effectiveStatus === "ativo", plano: "presenca", trialEndsAt: null, carenciaAte: null };
};

beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { success: true, invoices: [], next: null, overdue: null }, error: null });
});

describe("AgencyBillingPage P92", () => {
  it("overdue: contracted rows are read-only and activation is absent", async () => {
    subscription("inadimplente");
    renderPage();
    expect(await screen.findByTestId("agency-current-card")).toBeInTheDocument();
    expect(screen.getByTestId("agency-next-charge")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ativar assinatura da agência" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reativar assinatura da agência" })).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button", { name: /Gerenciar/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Incluir" })).toBeNull();
    expect(screen.queryByText("Escolha o plano")).toBeNull();
    const rows = screen.getAllByTestId("agency-billing-row");
    for (const row of rows.slice(0, 2)) {
      expect(within(row).getByText("Plano Presença")).toBeInTheDocument();
      expect(txt(row)).toContain("R$ 497");
    }
    expect(within(rows[2]).getByText("Ainda fora da assinatura")).toBeInTheDocument();
    const quote = screen.getByTestId("agency-quote");
    expect(txt(quote)).toContain("Subtotal (2 marcas)");
    expect(txt(quote)).toContain("Total mensalR$ 994");
    expect(screen.getByTestId("agency-overdue-brands-note").textContent).toBe("Assim que a mensalidade for paga, você volta a ajustar as marcas por aqui.");
  });

  it("active: contracted rows retain Gerenciar and unplanned row retains Incluir", async () => {
    subscription("ativo");
    renderPage();
    await screen.findByTestId("agency-current-card");
    expect(screen.queryByTestId("agency-overdue-brands-note")).toBeNull();
    const rows = screen.getAllByTestId("agency-billing-row");
    for (const row of rows.slice(0, 2)) {
      expect(within(row).getByRole("button", { name: /Gerenciar/ })).toBeInTheDocument();
    }
    expect(within(rows[2]).getByRole("button", { name: "Incluir" })).toBeInTheDocument();
  });

  it("not activated: activation remains available without overdue note", async () => {
    subRow = null;
    status = { effectiveStatus: "trial_expirado", isLoading: false, isPaid: false, plano: null, trialEndsAt: null, carenciaAte: null };
    renderPage();
    expect(await screen.findByRole("button", { name: "Ativar assinatura da agência" })).toBeInTheDocument();
    expect(screen.queryByTestId("agency-overdue-brands-note")).toBeNull();
  });
});
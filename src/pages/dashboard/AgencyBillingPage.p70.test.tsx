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

describe("AgencyBillingPage P70b: blocos só com assinatura real no Asaas", () => {
  const row = (st: string, subId: string | null) => ({ status: st, ciclo_contratado: "mensal", asaas_subscription_id: subId, valor_consolidado: subId ? 497 : null, desconto_volume_pct: 0 });
  const st = (eff: string) => ({ effectiveStatus: eff, isLoading: false, isPaid: eff === "ativo", plano: null, trialEndsAt: "2026-12-05T00:00:00Z", carenciaAte: null });

  it("trial SEM asaas_subscription_id: sem blocos, sem 'Teste grátis', sem list_invoices, sem 'multa'", async () => {
    subRow = row("trial", null);
    status = st("trial");
    brands = [brand("b1", null)];
    renderPage();
    expect(await screen.findByRole("button", { name: "Ativar assinatura da agência" })).toBeInTheDocument();
    expect(screen.queryByTestId("agency-current-card")).toBeNull();
    expect(screen.queryByTestId("agency-next-charge")).toBeNull();
    expect(screen.queryByTestId("agency-invoice-history")).toBeNull();
    expect(screen.queryByText("Teste grátis")).toBeNull();
    expect(screen.queryByRole("button", { name: "Atualizar cartão" })).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
    expect(document.body.textContent ?? "").not.toMatch(/multa/i);
  });

  for (const eff of ["trial", "ativo", "inadimplente"]) {
    it(`${eff} COM asaas_subscription_id: blocos exibidos, sem 'multa'`, async () => {
      subRow = row(eff, "sub_1");
      status = st(eff);
      brands = [brand("b1", "presenca")];
      renderPage();
      expect(await screen.findByTestId("agency-current-card")).toBeInTheDocument();
      expect(screen.getByTestId("agency-next-charge")).toBeInTheDocument();
      expect(await screen.findByTestId("agency-invoice-history")).toBeInTheDocument();
      expect(invoke.mock.calls.some((c) => c[0] === "manage-subscription")).toBe(true);
      expect(document.body.textContent ?? "").not.toMatch(/multa/i);
    });
  }
});

describe("AgencyBillingPage P71: menu Gerenciar", () => {
  it("só nas marcas contratadas sem pedido pendente", async () => {
    subRow = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 994, desconto_volume_pct: 0 };
    status = { effectiveStatus: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null };
    brands = [brand("b1", "presenca"), { ...brand("b2", "presenca"), pendente: { plano: "influencia", invoiceUrl: null } }, brand("b3", null)];
    renderPage();
    await screen.findByTestId("agency-current-card");
    const rows = screen.getAllByTestId("agency-billing-row");
    expect(await within(rows[0]).findByRole("button", { name: /Gerenciar/ })).toBeInTheDocument();
    expect(within(rows[1]).queryByRole("button", { name: /Gerenciar/ })).toBeNull();
    expect(within(rows[2]).queryByRole("button", { name: /Gerenciar/ })).toBeNull();
  });
});

describe("AgencyBillingPage P71b: rótulo Aguardando pagamento em marca contratada", () => {
  it("contratada+pendente: rótulo e sem Gerenciar; contratada sem pendente: Gerenciar sem rótulo; fora da assinatura inalterada", async () => {
    subRow = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 994, desconto_volume_pct: 0 };
    status = { effectiveStatus: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null };
    brands = [brand("b1", "presenca"), { ...brand("b2", "presenca"), pendente: { plano: "influencia", invoiceUrl: null } }, brand("b3", null), { ...brand("b4", null), pendente: { plano: "presenca", invoiceUrl: null } }];
    renderPage();
    await screen.findByTestId("agency-current-card");
    const rows = screen.getAllByTestId("agency-billing-row");
    expect(await within(rows[0]).findByRole("button", { name: /Gerenciar/ })).toBeInTheDocument();
    expect(within(rows[0]).queryByTestId("agency-pending-label")).toBeNull();
    expect(within(rows[1]).getByTestId("agency-pending-label")).toHaveTextContent("Aguardando pagamento");
    expect(within(rows[1]).queryByRole("button", { name: /Gerenciar/ })).toBeNull();
    expect(txt(rows[1])).toContain("R$ 497");
    expect(within(rows[2]).getByRole("button", { name: "Incluir" })).toBeInTheDocument();
    expect(within(rows[2]).queryByTestId("agency-pending-label")).toBeNull();
    expect(within(rows[3]).getByTestId("agency-pending-label")).toBeInTheDocument();
    expect(within(rows[3]).queryByRole("button", { name: "Incluir" })).toBeNull();
    expect(document.body.textContent ?? "").not.toMatch(/multa|anual|12 meses|pix|boleto/i);
  });
});

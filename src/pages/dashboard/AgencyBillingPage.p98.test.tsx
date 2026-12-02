import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { quoteAgency } from "@/lib/agency-pricing";
import { formatBRL } from "@/lib/pricing-rules";

let subRow: Record<string, unknown> | null = null;
let status: Record<string, unknown> = {};
let brands: Record<string, unknown>[] = [];
const invoke = vi.fn();

vi.mock("@/hooks/use-toast", () => ({ toast: () => {} }));
vi.mock("@/lib/access-cache", () => ({ invalidateAccessCache: () => {} }));
vi.mock("@/components/checkout/CpfCnpjDialog", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/checkout/CpfCnpjDialog")>()),
  loadOwnDocument: async () => [],
}));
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
const B1 = { id: "b1", brand_name: "Marca b1", plano: null, plano_pretendido: "presenca", pendente: null };
const B2 = { id: "b2", brand_name: "Marca b2", plano: null, plano_pretendido: "influencia", pendente: null };
const trial = (withId: boolean, trialEndsAt: string | null = "2026-12-09T15:19:43Z") => {
  subRow = { status: "trial", ciclo_contratado: "mensal", asaas_subscription_id: withId ? "sub_1" : null, valor_consolidado: null, desconto_volume_pct: null };
  status = { effectiveStatus: "trial", isLoading: false, isPaid: false, plano: null, trialEndsAt, carenciaAte: null };
};
const ACTIVATE = "Ativar assinatura da agência";

beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { success: true, invoices: [], next: null, overdue: null }, error: null });
  brands = [B1];
});

describe("AgencyBillingPage P98: trial com cartão cadastrado = só leitura", () => {
  it("(a) uma marca: sem ativar, sem select, nota com data, cartão e subtotal no singular", async () => {
    trial(true);
    renderPage();
    expect(await screen.findByTestId("agency-trial-card-note")).toHaveTextContent(
      "Seu cartão já está cadastrado. A primeira cobrança é em 09/12, quando seu teste termina. Até lá, é só aproveitar.",
    );
    expect(screen.queryByRole("button", { name: ACTIVATE })).toBeNull();
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    expect(screen.getByText("Plano Presença · R$ 497 por mês")).toBeInTheDocument();
    expect(screen.getByText("1 marca")).toBeInTheDocument();
    expect(screen.getAllByText("R$ 497").length).toBeGreaterThan(0);
    expect(screen.getByText("Subtotal (1 marca)")).toBeInTheDocument();
  });

  it("(b) sem trialEndsAt: nota sem data", async () => {
    trial(true, null);
    renderPage();
    expect(await screen.findByTestId("agency-trial-card-note")).toHaveTextContent(
      "Seu cartão já está cadastrado. A primeira cobrança acontece quando seu teste termina. Até lá, é só aproveitar.",
    );
  });

  it("(c) duas marcas: 2 marcas e total cotado", async () => {
    brands = [B1, B2];
    trial(true);
    renderPage();
    await screen.findByTestId("agency-trial-card-note");
    expect(screen.getByText("2 marcas")).toBeInTheDocument();
    const total = formatBRL(quoteAgency(["presenca", "influencia"], "mensal").total);
    expect(screen.getAllByText(total).length).toBeGreaterThan(1);
    expect(screen.getAllByRole("combobox")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: ACTIVATE })).toBeNull();
  });

  it("(d) trial sem assinatura Asaas: comportamento de hoje", async () => {
    trial(false);
    renderPage();
    expect(await screen.findByRole("button", { name: ACTIVATE })).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toBeInTheDocument();
    expect(screen.queryByTestId("agency-trial-card-note")).toBeNull();
  });

  it.each([
    ["ativo", { effectiveStatus: "ativo", isPaid: true }],
    ["inadimplente", { effectiveStatus: "inadimplente", isPaid: false }],
  ])("(e) %s: sem nota e sem ativar", async (st, extra) => {
    subRow = { status: st, ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 497, desconto_volume_pct: 0 };
    status = { isLoading: false, plano: "presenca", trialEndsAt: null, carenciaAte: null, ...extra };
    renderPage();
    expect(await screen.findByText("Assinatura da agência")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: ACTIVATE })).toBeNull());
    expect(screen.queryByTestId("agency-trial-card-note")).toBeNull();
  });
});

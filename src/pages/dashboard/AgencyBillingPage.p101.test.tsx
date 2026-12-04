import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

let qc: QueryClient;
const renderPage = () => render(<QueryClientProvider client={qc}><AgencyBillingPage /></QueryClientProvider>);
const A = { id: "a", brand_name: "Marca A", plano: null, plano_pretendido: "presenca", pendente: null };
const AI = { id: "ai", brand_name: "Marca AI", plano: null, plano_pretendido: "influencia", pendente: null };
const B = { id: "b", brand_name: "Marca B", plano: null, plano_pretendido: null, pendente: null };
const trial = (withId: boolean, trialEndsAt: string | null = "2099-12-09T15:19:43Z") => {
  subRow = { status: "trial", ciclo_contratado: "mensal", asaas_subscription_id: withId ? "sub_1" : null, valor_consolidado: null, desconto_volume_pct: null };
  status = { effectiveStatus: "trial", isLoading: false, isPaid: false, plano: null, trialEndsAt, carenciaAte: null };
};
const ACTIVATE = "Ativar assinatura da agência";
const EDIT = "Até lá, você pode incluir marcas e trocar planos por aqui, sem custo extra.";
const LOCKED = "Seu teste termina em menos de 24 horas, então as mudanças ficam travadas até a primeira cobrança. Depois dela, é só voltar aqui e ajustar.";
const row = (name: string) => screen.getAllByTestId("agency-billing-row").find((r) => r.textContent?.includes(name))!;

beforeEach(() => {
  qc = new QueryClient();
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { success: true, invoices: [], next: null, overdue: null }, error: null });
  brands = [A];
});

describe("AgencyBillingPage P101: trial com cartão editável", () => {
  it("(i) marca com plano e marca sem plano: cotação só da incluída", async () => {
    brands = [A, B];
    trial(true);
    renderPage();
    expect(await screen.findByTestId("agency-trial-card-note")).toHaveTextContent("Seu cartão já está cadastrado. A primeira cobrança é em 09/12, quando seu teste termina. Até lá, é só aproveitar.");
    expect(screen.getByTestId("agency-trial-edit-note")).toHaveTextContent(EDIT);
    expect(within(row("Marca A")).getByText("Plano Presença · R$ 497 por mês")).toBeInTheDocument();
    expect(within(row("Marca A")).getByRole("combobox", { name: "Plano de Marca A" })).toBeInTheDocument();
    expect(within(row("Marca B")).getByText("Escolha o plano")).toBeInTheDocument();
    expect(within(row("Marca B")).getByRole("button", { name: "Incluir" })).toBeInTheDocument();
    expect(screen.getByText("1 marca")).toBeInTheDocument();
    expect(screen.getByText("Subtotal (1 marca)")).toBeInTheDocument();
    expect(within(screen.getByTestId("agency-quote")).getAllByText("R$ 497").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: ACTIVATE })).toBeNull();
  });

  it("(j) duas marcas com plano pretendido: 2 marcas e total cotado", async () => {
    brands = [A, AI];
    trial(true);
    renderPage();
    await screen.findByTestId("agency-trial-card-note");
    expect(screen.getByText("2 marcas")).toBeInTheDocument();
    const total = formatBRL(quoteAgency(["presenca", "influencia"], "mensal").total);
    expect(screen.getAllByText(total).length).toBeGreaterThan(1);
    expect(screen.getAllByRole("combobox")).toHaveLength(2);
  });

  it.each([
    ["10 horas", () => new Date(Date.now() + 10 * 3600 * 1000).toISOString()],
    ["sem data", () => null],
  ])("(k) %s para o fim do teste: controles travados", async (_l, end) => {
    trial(true, end());
    renderPage();
    expect(await screen.findByTestId("agency-trial-edit-note")).toHaveTextContent(LOCKED);
    expect(screen.getByRole("combobox", { name: "Plano de Marca A" })).toBeDisabled();
    expect(within(screen.getByTestId("agency-trial-controls")).getByRole("button", { name: "Remover" })).toBeDisabled();
  });

  it("(l) trial sem assinatura Asaas: comportamento de hoje", async () => {
    trial(false);
    renderPage();
    expect(await screen.findByRole("button", { name: ACTIVATE })).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toBeInTheDocument();
    expect(screen.queryByTestId("agency-trial-card-note")).toBeNull();
    expect(screen.queryByTestId("agency-trial-edit-note")).toBeNull();
    expect(screen.queryByTestId("agency-trial-controls")).toBeNull();
    expect(screen.queryByTestId("agency-trial-heading")).toBeNull();
    expect(screen.queryByTestId("agency-trial-firstcharge")).toBeNull();
  });

  it.each([
    ["ativo", { effectiveStatus: "ativo", isPaid: true, canceladoAcessoAte: null }],
    ["inadimplente", { effectiveStatus: "inadimplente", isPaid: false, canceladoAcessoAte: null }],
    ["cancelado", { effectiveStatus: "cancelado", isPaid: false, canceladoAcessoAte: "2099-01-01" }],
  ])("(l/n) %s: sem notas, título nem caixa de trial", async (st, extra) => {
    brands = [{ ...A, plano: "presenca" }];
    subRow = { status: st, ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 497, desconto_volume_pct: 0 };
    status = { isLoading: false, plano: "presenca", trialEndsAt: null, carenciaAte: null, ...extra };
    renderPage();
    expect(await screen.findByText("Assinatura da agência")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: ACTIVATE })).toBeNull());
    for (const id of ["agency-trial-card-note", "agency-trial-edit-note", "agency-trial-heading", "agency-trial-firstcharge", "agency-trial-controls"]) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
  });

  it("(n) título e caixa da primeira cobrança; caixa some sem marcas incluídas", async () => {
    brands = [A, AI];
    trial(true);
    const { unmount } = renderPage();
    await screen.findByTestId("agency-trial-firstcharge");
    expect(screen.queryByTestId("agency-trial-heading")).toBeNull();
    expect(screen.queryByText("Suas marcas")).toBeNull();
    const box = screen.getByTestId("agency-trial-firstcharge");
    expect(box).toHaveTextContent("Primeira cobrança em 09/12");
    expect(box).toHaveTextContent(`Será de ${formatBRL(quoteAgency(["presenca", "influencia"], "mensal").total)} com as marcas de hoje.`);
    unmount();
    brands = [B];
    renderPage();
    expect(await screen.findByTestId("agency-trial-card-note")).toBeInTheDocument();
    expect(screen.queryByTestId("agency-trial-firstcharge")).toBeNull();
    expect(screen.getByText("Subtotal (0 marcas)")).toBeInTheDocument();
  });

  it("(o) sem logo no hook: avatar mostra as iniciais e nenhuma imagem", async () => {
    trial(true);
    renderPage();
    const r = await screen.findByTestId("agency-billing-row");
    expect(r.querySelector("img")).toBeNull();
    expect(r.querySelector("[aria-hidden='true']")?.textContent?.trim().length).toBeGreaterThan(0);
  });

  it("(m) após ação com sucesso a página recarrega marcas e assinatura", async () => {
    brands = [A, AI];
    trial(true);
    const spy = vi.spyOn(qc, "invalidateQueries");
    renderPage();
    await screen.findByTestId("agency-trial-card-note");
    invoke.mockResolvedValue({ data: { ok: true, mode: "trial_edit", after: { total: 1000 } }, error: null });
    const user = userEvent.setup();
    await user.click(screen.getByRole("combobox", { name: "Plano de Marca A" }));
    await user.click(await screen.findByRole("option", { name: /Autoridade/ }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "change_brand_plan", brand_id: "a", plano: "autoridade" } }));
    await waitFor(() => {
      const keys = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey[0]);
      expect(keys).toContain("agency-brands");
      expect(keys).toContain("agency-sub");
    });
  });
});

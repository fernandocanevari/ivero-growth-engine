import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MIN_ONE_BRAND_TEXT } from "@/components/dashboard/AgencyBrandManage";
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

const brand = (id: string, plano: string | null, pretendido: string | null = null, extra: Record<string, unknown> = {}) =>
  ({ id, brand_name: `Marca ${id}`, plano, plano_pretendido: pretendido, pendente: null, ...extra });
const renderPage = () => render(<QueryClientProvider client={new QueryClient()}><AgencyBillingPage /></QueryClientProvider>);
const txt = (el: HTMLElement) => (el.textContent ?? "").replace(/\u00a0/g, " ");
const running = { effectiveStatus: "cancelado", status: "cancelado", isLoading: false, isPaid: false, plano: null, trialEndsAt: "2099-01-15T15:00:00Z", carenciaAte: null, ciclosPagos: 0, dataVencimento: "2026-12-09T15:00:00Z", canceladoAcessoAte: "2026-12-09T15:00:00Z" };
const invoicesOk = { data: { success: true, invoices: [], next: null, overdue: null }, error: null };

beforeEach(() => {
  invoke.mockReset();
  invoke.mockImplementation(async (fn: string) => fn === "create-checkout"
    ? { data: { success: true, checkoutUrl: "https://checkout.invalid/x", retomaAcesso: true }, error: null } : invoicesOk);
  subRow = { status: "cancelado", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: null, desconto_volume_pct: null };
  status = running;
});

const LINK = "Cancelar assinatura";
const trial = { effectiveStatus: "trial", status: "trial", isLoading: false, isPaid: false, plano: null, trialEndsAt: "2099-01-15T15:00:00Z", carenciaAte: null, ciclosPagos: 0, dataVencimento: null, canceladoAcessoAte: null };
const active = { effectiveStatus: "ativo", status: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null, ciclosPagos: 2, dataVencimento: "2099-01-15T15:00:00Z", canceladoAcessoAte: null };
const dialogOpen = () => screen.findByRole("dialog", { name: "Cancelar assinatura?" });
const nextCard = async () => txt(await screen.findByTestId("agency-next-charge"));

describe("AgencyBillingPage P110: link de cancelar e card de próxima cobrança", () => {
  it("(a) trial com cartão, 1 marca: link depois da frase abre o diálogo", async () => {
    subRow = { status: "trial", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: null, desconto_volume_pct: null };
    status = trial;
    brands = [brand("b1", null, "presenca")];
    renderPage();
    const sentence = await screen.findByText(MIN_ONE_BRAND_TEXT);
    const link = await within(sentence.parentElement as HTMLElement).findByRole("button", { name: LINK });
    expect(sentence.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(link);
    expect(await dialogOpen()).toBeInTheDocument();
  });

  it("(b) paga ativa, 1 marca: link dentro do Gerenciar abre o mesmo diálogo", async () => {
    subRow = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 497, desconto_volume_pct: 0 };
    status = active;
    brands = [brand("b1", "presenca")];
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Gerenciar/ }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText(MIN_ONE_BRAND_TEXT)).toBeInTheDocument();
    await user.click(within(menu).getByText(LINK, { exact: true }));
    expect(await dialogOpen()).toBeInTheDocument();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("(c) 2+ marcas: sem frase e sem link", async () => {
    subRow = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 994, desconto_volume_pct: 0 };
    status = active;
    brands = [brand("b1", "presenca"), brand("b2", "presenca")];
    renderPage();
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole("button", { name: /Gerenciar/ }))[0]);
    const menu = await screen.findByRole("menu");
    expect(screen.queryByText(MIN_ONE_BRAND_TEXT)).toBeNull();
    expect(within(menu).queryByText(LINK, { exact: true })).toBeNull();
  });

  it("(d)+(e) cancelada com acesso e botão Reativar: sem link, card 'Sem cobrança agendada'", async () => {
    brands = [brand("b1", "presenca")];
    renderPage();
    expect(await screen.findByRole("button", { name: "Reativar assinatura" })).toBeInTheDocument();
    const card = await nextCard();
    expect(card).toContain("Sem cobrança agendada");
    expect(card).toContain("Se você reativar, a primeira cobrança é em 09/12/2026.");
    expect(card).not.toContain("Cobrança encerrada");
    expect(screen.queryByText(LINK, { exact: true })).toBeNull();
  });

  it("(f) cancelada com acesso sem botão Reativar: card como hoje", async () => {
    brands = [brand("b1", null, null)];
    renderPage();
    const card = await nextCard();
    expect(screen.queryByRole("button", { name: "Reativar assinatura" })).toBeNull();
    expect(card).toContain("Cobrança encerrada");
    expect(card).toContain("Não haverá novas cobranças.");
    expect(screen.queryByText(LINK, { exact: true })).toBeNull();
  });

  it("(g) o link Cancelar assinatura do fim da página abre o diálogo", async () => {
    subRow = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 497, desconto_volume_pct: 0 };
    status = active;
    brands = [brand("b1", "presenca")];
    renderPage();
    fireEvent.click(await screen.findByTestId("agency-cancel-footer-link"));
    expect(await dialogOpen()).toBeInTheDocument();
  });
});

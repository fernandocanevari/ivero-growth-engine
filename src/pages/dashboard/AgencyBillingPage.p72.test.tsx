import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let subRow: Record<string, unknown> | null = null;
let status: Record<string, unknown> = {};
let brands: Record<string, unknown>[] = [];
const invoke = vi.fn();

const toastFn = vi.fn();
const trackFn = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => toastFn(...a) }));
vi.mock("@/lib/analytics", () => ({ track: (...a: unknown[]) => trackFn(...a) }));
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
// P96: perfil já tem os dados de cobrança → o diálogo é pulado (como em PenaltyBlockedNotice.screens).
vi.mock("@/components/checkout/CpfCnpjDialog", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/checkout/CpfCnpjDialog")>()),
  loadOwnDocument: async () => [],
}));
vi.mock("@/hooks/useAuthUserId", () => ({ useAuthUserId: () => ({ userId: "u1" }) }));
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => ({ isAgency: true, isLoading: false }) }));
vi.mock("@/hooks/useAgencyBrands", () => ({ useAgencyBrands: () => ({ data: brands, isLoading: false }) }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => status }));

import AgencyBillingPage from "./AgencyBillingPage";

const brand = (id: string, plano: string | null) => ({ id, brand_name: `Marca ${id}`, plano, plano_pretendido: plano ? null : "presenca", pendente: null });
const renderPage = () => render(<QueryClientProvider client={new QueryClient()}><AgencyBillingPage /></QueryClientProvider>);
const txt = (el: HTMLElement) => (el.textContent ?? "").replace(/\u00a0/g, " ");

const BANNED = /multa|anual|12 meses|pix|boleto/i;
const activeRow = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 994, desconto_volume_pct: 0 };
const active = (extra: Record<string, unknown> = {}) => ({
  effectiveStatus: "ativo", status: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null,
  ciclosPagos: 2, dataVencimento: "2099-01-15T15:00:00Z", canceladoAcessoAte: null, ...extra,
});
const invoicesOk = { data: { success: true, invoices: [], next: null, overdue: null }, error: null };

beforeEach(() => {
  invoke.mockReset();
  toastFn.mockReset();
  trackFn.mockReset();
  cancelResult = { data: { ok: true, success: true, acessoAte: "2099-01-15T15:00:00Z", isTrial: false, multa: null }, error: null };
  invoke.mockImplementation(async (_fn: string, opts: { body: { action: string } }) => opts?.body?.action === "cancel" ? cancelResult : invoicesOk);
});
let cancelResult: unknown = null;

const openDialog = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Cancelar" }));
  return await screen.findByRole("dialog");
};

describe("AgencyBillingPage P72: cancelar", () => {
  it("diálogo com os textos aprovados, sem prévia; sucesso mostra o aviso e registra o evento", async () => {
    subRow = activeRow; status = active(); brands = [brand("b1", "presenca"), brand("b2", "presenca")];
    renderPage();
    const dialog = await openDialog();
    expect(within(dialog).getByText("Cancelar assinatura?")).toBeInTheDocument();
    expect(txt(within(dialog).getByTestId("agency-cancel-body"))).toBe(
      "Ah, que pena! A recorrência é encerrada e nada mais será cobrado. O acesso de todas as marcas continua até 15/01/2099, o fim do período já pago. As suas marcas e os planos ficam guardados para quando você voltar.",
    );
    expect(within(dialog).getByLabelText("O que motivou o cancelamento? (opcional)")).toHaveAttribute("placeholder", "Sua resposta nos ajuda a melhorar a Ivero.");
    expect(within(dialog).getByRole("button", { name: "Manter assinatura" })).toBeInTheDocument();
    expect(within(dialog).queryByText(/Calculando/)).toBeNull();
    expect(txt(dialog)).not.toMatch(BANNED);
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar cancelamento" }));
    await waitFor(() => expect(toastFn).toHaveBeenCalledWith({ title: "Assinatura cancelada", description: "Seu acesso continua até 15/01/2099." }));
    expect(trackFn).toHaveBeenCalledWith("subscription_canceled", { plan: "agencia", surface: "agency_billing_page" });
    expect(invoke.mock.calls.some((c) => c[1]?.body?.action === "preview_cancel")).toBe(false);
    expect(invoke.mock.calls.find((c) => c[1]?.body?.action === "cancel")![1].body).toEqual({ action: "cancel", motivo: "" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("sem data de acesso na resposta: texto do fim do período já pago", async () => {
    cancelResult = { data: { ok: true, success: true, acessoAte: null, isTrial: false }, error: null };
    subRow = activeRow; status = active(); brands = [brand("b1", "presenca")];
    renderPage();
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar cancelamento" }));
    await waitFor(() => expect(toastFn).toHaveBeenCalledWith({ title: "Assinatura cancelada", description: "Seu acesso permanece até o fim do período já pago." }));
  });

  it("teste grátis: textos dos mesmos helpers da tela individual", async () => {
    cancelResult = { data: { ok: true, success: true, isTrial: true, endsNow: false, accessUntil: "2099-01-10T15:00:00Z", acessoAte: "2099-01-10T15:00:00Z" }, error: null };
    subRow = { ...activeRow, status: "trial" };
    status = active({ effectiveStatus: "trial", status: "trial", isPaid: false, ciclosPagos: 0, trialEndsAt: "2099-01-10T15:00:00Z" });
    brands = [brand("b1", "presenca")];
    renderPage();
    const dialog = await openDialog();
    expect(txt(within(dialog).getByTestId("agency-cancel-body"))).toBe("Tudo bem, a gente entende. Seu teste grátis continua até 10/01 e nada será cobrado.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar cancelamento" }));
    await waitFor(() => expect(toastFn).toHaveBeenCalledWith({ title: "Assinatura cancelada", description: "Seu teste grátis continua até 10/01. Nada será cobrado." }));
  });

  it("falha não confirmada (corpo em error.context) e falha genérica", async () => {
    const ctx = new Response(JSON.stringify({ code: "cancel_unverified" }), { status: 502 });
    cancelResult = { data: null, error: { message: "x", context: ctx } };
    subRow = activeRow; status = active(); brands = [brand("b1", "presenca")];
    renderPage();
    let dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar cancelamento" }));
    await waitFor(() => expect(toastFn).toHaveBeenCalledWith({
      title: "Não foi possível cancelar",
      description: "Não conseguimos confirmar o cancelamento agora e, por isso, nada foi alterado. Tente de novo em instantes.",
      variant: "destructive",
    }));
    expect(trackFn).not.toHaveBeenCalled();
    cancelResult = { data: { error: "Falhou de verdade." }, error: null };
    dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar cancelamento" }));
    await waitFor(() => expect(toastFn).toHaveBeenLastCalledWith({ title: "Não foi possível cancelar", description: "Falhou de verdade.", variant: "destructive" }));
  });
});

describe("AgencyBillingPage P72: cancelada", () => {
  it("com acesso em curso: só leitura", async () => {
    subRow = { ...activeRow, status: "cancelado", asaas_subscription_id: null };
    status = active({ effectiveStatus: "cancelado", status: "cancelado", canceladoAcessoAte: "2099-01-15T15:00:00Z" });
    brands = [brand("b1", "presenca"), brand("b2", "influencia")];
    renderPage();
    const card = await screen.findByTestId("agency-current-card");
    expect(within(card).getByText("Cancelada")).toBeInTheDocument();
    expect(txt(card)).toContain("2 marcas");
    expect(txt(card)).toContain("Seu acesso vai até15/01/2099");
    expect(txt(card)).toContain("Mudou de ideia? Dá para voltar quando quiser. Nada é cobrado hoje: a primeira cobrança é em 15/01/2099, de R$ 1.394, e o seu acesso não para. Suas marcas e planos continuam guardados.");
    const next = screen.getByTestId("agency-next-charge");
    expect(txt(next)).toContain("Cobrança encerrada");
    expect(txt(next)).toContain("Não haverá novas cobranças.");
    expect(screen.queryByText("Forma de pagamento")).toBeNull();
    for (const name of ["Cancelar", "Atualizar cartão", "Incluir", "Ativar assinatura da agência", "Reativar assinatura da agência"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(screen.queryByRole("button", { name: /Gerenciar/ })).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    const rows = screen.getAllByTestId("agency-billing-row");
    expect(txt(rows[0])).toContain("Plano Presença");
    expect(txt(rows[0])).toContain("R$ 497");
    expect(await screen.findByTestId("agency-invoice-history")).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(BANNED);
  });

  it("com acesso encerrado: aviso no topo e botão de reativar", async () => {
    subRow = { ...activeRow, status: "cancelado", asaas_subscription_id: null };
    status = active({ effectiveStatus: "cancelado", status: "cancelado", isPaid: false, canceladoAcessoAte: null });
    brands = [brand("b1", "presenca")];
    renderPage();
    const top = await screen.findByTestId("agency-cancelled-ended");
    expect(txt(top)).toContain("Sua assinatura foi cancelada");
    expect(txt(top)).toContain("Suas marcas e planos continuam guardados. Para voltar, é só reativar.");
    expect(screen.getByRole("button", { name: "Reativar assinatura da agência" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ativar assinatura da agência" })).toBeNull();
    expect(screen.getByTestId("reactivate-charge-now")).toHaveTextContent("A cobrança acontece na hora, sem novo período de teste.");
    expect(screen.getByRole("combobox", { name: "Plano de Marca b1" })).toBeInTheDocument();
    expect(screen.queryByTestId("agency-current-card")).toBeNull();
    expect(document.body.textContent ?? "").not.toMatch(BANNED);
  });

  it("recusa do servidor ao reativar mostra a mensagem do servidor", async () => {
    const msg = "Sua assinatura foi cancelada e o acesso continua até 15/01/2099. Você poderá reativar depois dessa data.";
    invoke.mockImplementation(async (fn: string) => fn === "create-checkout" ? { data: { ok: false, reason: "reativacao_apos_acesso", message: msg }, error: null } : invoicesOk);
    subRow = { ...activeRow, status: "cancelado", asaas_subscription_id: null };
    status = active({ effectiveStatus: "cancelado", status: "cancelado", isPaid: false, canceladoAcessoAte: null });
    brands = [brand("b1", "presenca")];
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Reativar assinatura da agência" }));
    await waitFor(() => expect(toastFn).toHaveBeenCalledWith(expect.objectContaining({ description: msg })));
  });

  it("nunca ativada e ativa: sem os textos de cancelada/reativar", async () => {
    subRow = { ...activeRow, status: "trial", asaas_subscription_id: null, valor_consolidado: null };
    status = active({ effectiveStatus: "trial", status: "trial", isPaid: false, ciclosPagos: 0 });
    brands = [brand("b1", null)];
    const { unmount } = renderPage();
    expect(await screen.findByRole("button", { name: "Ativar assinatura da agência" })).toBeInTheDocument();
    expect(screen.queryByTestId("agency-cancelled-ended")).toBeNull();
    expect(screen.queryByTestId("reactivate-charge-now")).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancelar" })).toBeNull();
    expect(document.body.textContent ?? "").not.toMatch(BANNED);
    unmount();
    subRow = activeRow; status = active(); brands = [brand("b1", "presenca")];
    renderPage();
    expect(await screen.findByRole("button", { name: "Cancelar" })).toBeInTheDocument();
    expect(screen.queryByText("Cancelada")).toBeNull();
    expect(screen.queryByTestId("agency-cancelled-ended")).toBeNull();
    expect(document.body.textContent ?? "").not.toMatch(BANNED);
  });
});

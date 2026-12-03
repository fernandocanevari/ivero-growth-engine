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
import { quoteAgency } from "@/lib/agency-pricing";
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn(), Navigate: () => null }));
// P96: perfil já tem os dados de cobrança → o diálogo é pulado (como em PenaltyBlockedNotice.screens).
let missingDoc: unknown[] = [];
let dialogProps: { open: boolean; onConfirm: (c: Record<string, unknown>) => void } | null = null;
vi.mock("@/components/checkout/CpfCnpjDialog", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/checkout/CpfCnpjDialog")>()),
  loadOwnDocument: async () => missingDoc,
  CpfCnpjDialog: (p: { open: boolean; onConfirm: (c: Record<string, unknown>) => void }) => { dialogProps = p; return p.open ? <div data-testid="doc-dialog" /> : null; },
}));
vi.mock("@/hooks/useAuthUserId", () => ({ useAuthUserId: () => ({ userId: "u1" }) }));
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => ({ isAgency: true, isLoading: false }) }));
vi.mock("@/hooks/useAgencyBrands", () => ({ useAgencyBrands: () => ({ data: brands, isLoading: false }) }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => status }));

import AgencyBillingPage from "./AgencyBillingPage";
import { formatBRL } from "@/lib/pricing-rules";

const brand = (id: string, plano: string | null) => ({ id, brand_name: `Marca ${id}`, plano, plano_pretendido: null, pendente: null });
const renderPage = () => render(<QueryClientProvider client={new QueryClient()}><AgencyBillingPage /></QueryClientProvider>);
const txt = (el: HTMLElement) => (el.textContent ?? "").replace(/\u00a0/g, " ");
const OLD = "Você poderá reativar assim que o acesso terminar. Suas marcas e planos continuam guardados.";
const FALLBACK = "Não foi possível abrir o pagamento agora. Tente de novo em instantes.";
const base = { effectiveStatus: "ativo", status: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null, ciclosPagos: 2, dataVencimento: "2099-01-15T15:00:00Z", canceladoAcessoAte: null };
const running = { ...base, effectiveStatus: "cancelado", status: "cancelado", canceladoAcessoAte: "2099-01-15T15:00:00Z" };
const FOUR = () => [brand("b1", "presenca"), brand("b2", "influencia"), brand("b3", "autoridade"), brand("b4", null)];
const CONTRACTED = [{ brand_id: "b1", plano: "presenca" }, { brand_id: "b2", plano: "influencia" }, { brand_id: "b3", plano: "autoridade" }];
const invoicesOk = { data: { success: true, invoices: [], next: null, overdue: null }, error: null };
let checkoutResult: unknown = null;
const checkoutCalls = () => invoke.mock.calls.filter((c) => c[0] === "create-checkout");

let hrefSet: string[] = [];
beforeEach(() => {
  invoke.mockReset(); toastFn.mockReset(); missingDoc = []; dialogProps = null; hrefSet = [];
  checkoutResult = { data: { success: true, checkoutUrl: "https://checkout.invalid/x", retomaAcesso: true }, error: null };
  invoke.mockImplementation(async (fn: string) => fn === "create-checkout" ? checkoutResult : invoicesOk);
  Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, set href(v: string) { hrefSet.push(v); }, get href() { return "http://localhost/"; } } });
  subRow = { status: "cancelado", ciclo_contratado: "mensal", asaas_subscription_id: null, valor_consolidado: 1, desconto_volume_pct: 0 };
  status = running; brands = FOUR();
});

describe("AgencyBillingPage P103b: reativar com acesso em curso", () => {
  it("a. nota exata, botão e aviso de marca sem plano", async () => {
    renderPage();
    const note = await screen.findByTestId("agency-reactivate-note");
    const total = quoteAgency(["presenca", "influencia", "autoridade"], "mensal").total;
    expect(txt(note)).toBe(`Mudou de ideia? Dá para voltar quando quiser. Nada é cobrado hoje: a primeira cobrança é em 15/01/2099, de ${formatBRL(total).replace(/\u00a0/g, " ")}, e o seu acesso não para. Suas marcas e planos continuam guardados.`);
    expect(screen.getByRole("button", { name: "Reativar assinatura" })).toBeInTheDocument();
    expect(screen.getByTestId("agency-reactivate-unplanned").textContent).toBe("As marcas que ainda estão sem plano ficam de fora por enquanto. Você inclui depois, por aqui.");
    expect(screen.queryByText(OLD)).toBeNull();
    expect(screen.queryByText("Reativar assinatura da agência")).toBeNull();
  });

  it("b. clique → uma chamada com as 3 contratadas, redireciona; desabilitado enquanto pende", async () => {
    let resolve: (v: unknown) => void = () => {};
    invoke.mockImplementation((fn: string) => fn === "create-checkout" ? new Promise((r) => { resolve = r; }) : Promise.resolve(invoicesOk));
    renderPage();
    fireEvent.click(await screen.findByTestId("agency-reactivate-button"));
    await waitFor(() => expect(checkoutCalls().length).toBe(1));
    expect(screen.getByTestId("agency-reactivate-button")).toBeDisabled();
    const body = checkoutCalls()[0][1].body;
    expect(body.agency.brands).toEqual(CONTRACTED);
    expect(body.plano).toBe("presenca");
    expect(body.ciclo).toBe("mensal");
    resolve({ data: { success: true, checkoutUrl: "https://checkout.invalid/x", retomaAcesso: true }, error: null });
    await waitFor(() => expect(hrefSet).toEqual(["https://checkout.invalid/x"]));
    expect(checkoutCalls().length).toBe(1);
  });

  for (const reason of ["reativacao_planos_diferentes", "reativacao_apos_acesso", "multa_pendente"]) {
    it(`c. ok:false ${reason} → toast com a mensagem do servidor, sem redirecionar`, async () => {
      checkoutResult = { data: { ok: false, reason, message: `Mensagem ${reason}` }, error: null };
      renderPage();
      fireEvent.click(await screen.findByTestId("agency-reactivate-button"));
      await waitFor(() => expect(toastFn).toHaveBeenCalledWith({ title: "Não foi possível reativar", description: `Mensagem ${reason}`, variant: "destructive" }));
      expect(hrefSet).toEqual([]);
      await waitFor(() => expect(screen.getByTestId("agency-reactivate-button")).not.toBeDisabled());
    });
  }

  it("d. HTTP 500 com corpo e invoke que lança → toast, sem redirecionar", async () => {
    checkoutResult = { data: null, error: { message: "x", context: new Response(JSON.stringify({ error: "Falha do servidor." }), { status: 500 }) } };
    renderPage();
    fireEvent.click(await screen.findByTestId("agency-reactivate-button"));
    await waitFor(() => expect(toastFn).toHaveBeenCalledWith({ title: "Não foi possível reativar", description: "Falha do servidor.", variant: "destructive" }));
    invoke.mockImplementation(async (fn: string) => { if (fn === "create-checkout") throw new Error(""); return invoicesOk; });
    await waitFor(() => expect(screen.getByTestId("agency-reactivate-button")).not.toBeDisabled());
    fireEvent.click(screen.getByTestId("agency-reactivate-button"));
    await waitFor(() => expect(toastFn).toHaveBeenLastCalledWith({ title: "Não foi possível reativar", description: FALLBACK, variant: "destructive" }));
    expect(hrefSet).toEqual([]);
  });

  it("e. documento faltando → diálogo; confirmar refaz a REATIVAÇÃO com os dados", async () => {
    missingDoc = ["documento"];
    renderPage();
    fireEvent.click(await screen.findByTestId("agency-reactivate-button"));
    await screen.findByTestId("doc-dialog");
    expect(checkoutCalls().length).toBe(0);
    dialogProps!.onConfirm({ cpfCnpj: "52998224725" });
    await waitFor(() => expect(checkoutCalls().length).toBe(1));
    const body = checkoutCalls()[0][1].body;
    expect(body.agency.brands).toEqual(CONTRACTED);
    expect(body.cpfCnpj).toBe("52998224725");
    await waitFor(() => expect(hrefSet).toEqual(["https://checkout.invalid/x"]));
  });

  it("f1. cancelada em curso sem marcas contratadas → frase antiga, sem botão", async () => {
    brands = [brand("b4", null)];
    renderPage();
    await screen.findByTestId("agency-current-card");
    expect(screen.getByText(OLD)).toBeInTheDocument();
    expect(screen.queryByTestId("agency-reactivate-button")).toBeNull();
    expect(screen.queryByTestId("agency-reactivate-note")).toBeNull();
  });

  const others: [string, Record<string, unknown>, Record<string, unknown>][] = [
    ["ativo", { ...base }, { status: "ativo", asaas_subscription_id: "sub_1" }],
    ["inadimplente", { ...base, effectiveStatus: "inadimplente", status: "inadimplente" }, { status: "inadimplente", asaas_subscription_id: "sub_1" }],
    ["trial com cartão", { ...base, effectiveStatus: "trial", status: "trial", isPaid: false, ciclosPagos: 0, trialEndsAt: "2099-01-10T15:00:00Z" }, { status: "trial", asaas_subscription_id: "sub_1", trial_ends_at: "2099-01-10T15:00:00Z" }],
    ["trial sem cartão", { ...base, effectiveStatus: "trial", status: "trial", isPaid: false, ciclosPagos: 0, trialEndsAt: "2099-01-10T15:00:00Z" }, { status: "trial", asaas_subscription_id: null, trial_ends_at: "2099-01-10T15:00:00Z" }],
    ["cancelada encerrada", { ...base, effectiveStatus: "cancelado", status: "cancelado", isPaid: false, canceladoAcessoAte: null }, { status: "cancelado", asaas_subscription_id: null }],
    ["expirado", { ...base, effectiveStatus: "expirado", status: "expirado", isPaid: false }, { status: "expirado", asaas_subscription_id: null }],
  ];
  for (const [label, st, row] of others) {
    it(`f2. ${label}: sem botão/nota de reativação`, async () => {
      status = st; subRow = { ciclo_contratado: "mensal", valor_consolidado: 1, desconto_volume_pct: 0, ...row };
      renderPage();
      await screen.findAllByText(/Marca b1/);
      expect(screen.queryByTestId("agency-reactivate-button")).toBeNull();
      expect(screen.queryByTestId("agency-reactivate-note")).toBeNull();
      expect(screen.queryByRole("button", { name: "Reativar assinatura" })).toBeNull();
      if (label === "cancelada encerrada") expect(screen.getByText("Reativar assinatura da agência")).toBeInTheDocument();
    });
  }
});

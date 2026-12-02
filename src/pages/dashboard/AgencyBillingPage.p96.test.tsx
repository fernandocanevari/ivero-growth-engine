import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let subRow: Record<string, unknown> | null = null;
let status: Record<string, unknown> = {};
let missing: string[] = [];
const brands = [
  { id: "b1", brand_name: "Marca b1", plano: null, plano_pretendido: "presenca", pendente: null },
  { id: "b2", brand_name: "Marca b2", plano: null, plano_pretendido: "influencia", pendente: null },
];
const invoke = vi.fn();
const toastFn = vi.fn();
const ADDRESS = { cep: "01310100", logradouro: "Avenida Paulista", numero: "10", bairro: "Bela Vista", cidade: "São Paulo", uf: "SP" };

vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => toastFn(...a) }));
vi.mock("@/lib/access-cache", () => ({ invalidateAccessCache: () => {} }));
vi.mock("@/components/checkout/CpfCnpjDialog", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/checkout/CpfCnpjDialog")>()),
  loadOwnDocument: async () => [...missing],
}));
vi.mock("@/lib/billing-profile", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/billing-profile")>()),
  lookupCep: async () => ({ cep: ADDRESS.cep, logradouro: ADDRESS.logradouro, bairro: ADDRESS.bairro, cidade: ADDRESS.cidade, uf: ADDRESS.uf }),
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
const DIALOG = "Antes de abrir o pagamento";
const checkoutCalls = () => invoke.mock.calls.filter((c) => c[0] === "create-checkout");
const notActivated = () => {
  subRow = null;
  status = { effectiveStatus: "trial_expirado", isLoading: false, isPaid: false, plano: null, trialEndsAt: null, carenciaAte: null };
};
const clickActivate = async () => {
  const btn = await screen.findByRole("button", { name: "Ativar assinatura da agência" });
  await waitFor(() => expect(btn).not.toBeDisabled());
  fireEvent.click(btn);
};
const fillDialog = async () => {
  fireEvent.change(await screen.findByLabelText("CPF ou CNPJ"), { target: { value: "529.982.247-25" } });
  fireEvent.change(screen.getByLabelText("CEP"), { target: { value: "01310-100" } });
  fireEvent.change(screen.getByLabelText("Número"), { target: { value: "10" } });
  fireEvent.change(screen.getByLabelText("Celular (com DDD)"), { target: { value: "(11) 98765-4321" } });
  await screen.findByText(/Avenida Paulista, Bela Vista/);
  fireEvent.click(screen.getByRole("button", { name: "Continuar para o pagamento" }));
};

beforeEach(() => {
  invoke.mockReset();
  toastFn.mockReset();
  missing = [];
  Object.defineProperty(window, "location", { configurable: true, writable: true, value: { href: "http://localhost/" } });
});

describe("AgencyBillingPage P96: dados de cobrança antes do pagamento", () => {
  it("(a) perfil sem dados: abre o diálogo e não chama create-checkout", async () => {
    notActivated();
    missing = ["documento", "endereco", "celular"];
    renderPage();
    await clickActivate();
    expect(await screen.findByText(DIALOG)).toBeInTheDocument();
    expect(checkoutCalls()).toHaveLength(0);
  });

  it("(b) confirmar o diálogo chama create-checkout uma vez com os campos da agência + dados de cobrança e redireciona", async () => {
    notActivated();
    missing = ["documento", "endereco", "celular"];
    invoke.mockResolvedValue({ data: { success: true, checkoutUrl: "https://checkout.invalid/x" }, error: null });
    renderPage();
    await clickActivate();
    await fillDialog();
    await waitFor(() => expect(window.location.href).toBe("https://checkout.invalid/x"));
    expect(checkoutCalls()).toHaveLength(1);
    const body = checkoutCalls()[0][1].body;
    expect(body).toMatchObject({
      plano: "presenca", ciclo: "mensal",
      agency: { brands: [{ brand_id: "b1", plano: "presenca" }, { brand_id: "b2", plano: "influencia" }] },
      cpfCnpj: "52998224725", endereco: ADDRESS, celular: "11987654321",
    });
    expect(body).toHaveProperty("nome");
    expect(body).toHaveProperty("email");
  });

  it("(c) perfil completo: chama create-checkout direto, sem diálogo", async () => {
    notActivated();
    invoke.mockResolvedValue({ data: { success: true, checkoutUrl: "https://checkout.invalid/y" }, error: null });
    renderPage();
    await clickActivate();
    await waitFor(() => expect(window.location.href).toBe("https://checkout.invalid/y"));
    expect(checkoutCalls()).toHaveLength(1);
    expect(screen.queryByText(DIALOG)).toBeNull();
  });

  it("(d) documento_invalido do servidor: reabre o diálogo com a mensagem", async () => {
    notActivated();
    const message = "Mensagem do servidor sobre o documento.";
    invoke.mockResolvedValue({ data: { ok: false, reason: "documento_invalido", message }, error: null });
    renderPage();
    await clickActivate();
    expect(await screen.findByText(DIALOG)).toBeInTheDocument();
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(window.location.href).toBe("http://localhost/");
  });

  it("(e) cliente_indisponivel: toast de erro com a mensagem, sem redirecionar", async () => {
    notActivated();
    const message = "Mensagem do servidor sobre o cliente.";
    invoke.mockResolvedValue({ data: { ok: false, reason: "cliente_indisponivel", message }, error: null });
    renderPage();
    await clickActivate();
    await waitFor(() => expect(toastFn).toHaveBeenCalledWith(expect.objectContaining({ title: "Erro ao ativar", description: message, variant: "destructive" })));
    expect(window.location.href).toBe("http://localhost/");
    expect(screen.queryByText(DIALOG)).toBeNull();
  });

  it.each([
    ["ativo", { effectiveStatus: "ativo", isPaid: true }],
    ["inadimplente", { effectiveStatus: "inadimplente", isPaid: false }],
    ["cancelado", { effectiveStatus: "cancelado", isPaid: false, canceladoAcessoAte: "2099-01-15" }],
  ])("(f) %s: nenhum diálogo aberto", async (st, extra) => {
    subRow = { status: st, ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 994, desconto_volume_pct: 0 };
    status = { isLoading: false, plano: "presenca", trialEndsAt: null, carenciaAte: null, ...extra };
    invoke.mockResolvedValue({ data: { success: true, invoices: [], next: null, overdue: null }, error: null });
    renderPage();
    expect(await screen.findByText("Assinatura da agência")).toBeInTheDocument();
    expect(screen.queryByText(DIALOG)).toBeNull();
    expect(checkoutCalls()).toHaveLength(0);
  });
});

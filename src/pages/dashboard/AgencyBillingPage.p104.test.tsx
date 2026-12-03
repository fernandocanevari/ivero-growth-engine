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

const brand = (id: string, plano: string | null) => ({ id, brand_name: `Marca ${id}`, plano, plano_pretendido: null, pendente: null });
const renderPage = () => render(<QueryClientProvider client={new QueryClient()}><AgencyBillingPage /></QueryClientProvider>);
const skel = () => document.querySelector("div.h-40.rounded-xl.bg-muted\\/40.animate-pulse");
const ACT = "Ativar assinatura da agência";
const base = { effectiveStatus: "ativo", status: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null, ciclosPagos: 2, dataVencimento: "2099-01-15T15:00:00Z", canceladoAcessoAte: null };
const none = { effectiveStatus: null, status: null, isLoading: false, isPaid: false, plano: null, trialEndsAt: null, carenciaAte: null, ciclosPagos: 0, dataVencimento: null, canceladoAcessoAte: null };
let release: () => void = () => {};
beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { success: true, invoices: [], next: null, overdue: null }, error: null });
  brands = [brand("b1", "presenca"), brand("b2", "influencia")];
});

describe("AgencyBillingPage P104: espera a assinatura", () => {
  it("c. sub pendente → só skeleton; depois quadro da assinatura, sem Ativar em nenhum render", async () => {
    status = base;
    subRow = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 1394, desconto_volume_pct: 0 };
    const gate = new Promise<void>((r) => { release = r; });
    const supa = (await import("@/integrations/supabase/client")).supabase as unknown as { from: () => Record<string, unknown> };
    const q = supa.from();
    const orig = q.maybeSingle as () => Promise<unknown>;
    q.maybeSingle = async () => { await gate; return orig(); };
    const seen: string[] = [];
    const obs = new MutationObserver(() => seen.push(document.body.textContent ?? ""));
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    renderPage();
    expect(skel()).not.toBeNull();
    expect(screen.queryByText(ACT)).toBeNull();
    expect(screen.queryAllByRole("combobox")).toHaveLength(0);
    release();
    await waitFor(() => expect(skel()).toBeNull());
    q.maybeSingle = orig;
    obs.disconnect();
    expect(screen.queryByText(ACT)).toBeNull();
    expect(seen.some((t) => t.includes(ACT))).toBe(false);
  });

  it("d. sub null → página normal de ativação", async () => {
    status = none; subRow = null;
    renderPage();
    expect(await screen.findByText(ACT)).toBeInTheDocument();
  });

  it("e. refetch em segundo plano não traz o skeleton de volta", async () => {
    status = base;
    subRow = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 1394, desconto_volume_pct: 0 };
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><AgencyBillingPage /></QueryClientProvider>);
    await waitFor(() => expect(skel()).toBeNull());
    let done: () => void = () => {};
    const supa = (await import("@/integrations/supabase/client")).supabase as unknown as { from: () => Record<string, unknown> };
    const q = supa.from(); const orig = q.maybeSingle as () => Promise<unknown>;
    q.maybeSingle = async () => { await new Promise<void>((r) => { done = r; }); return orig(); };
    void client.invalidateQueries({ queryKey: ["agency-sub"] });
    await waitFor(() => expect(client.isFetching({ queryKey: ["agency-sub"] })).toBe(1));
    expect(skel()).toBeNull();
    done(); q.maybeSingle = orig;
  });
});

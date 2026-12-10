import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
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
import { VOLUME_TIERS } from "@/lib/agency-pricing";

const longSentence = "Com 3 marcas ou mais, você ganha 10% de desconto na mensalidade. Faltam só 2 para chegar lá.";
const shortSentence = "Falta só 1 marca para você ganhar 10% de desconto na mensalidade.";
const makeBrands = (count: number, included = count) => Array.from({ length: count }, (_, i) => ({
  id: `b${i + 1}`, brand_name: `Marca b${i + 1}`, plano: i < included ? "presenca" : null,
  plano_pretendido: null, pendente: null,
}));
const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AgencyBillingPage /></QueryClientProvider>);
const subscribedSetup = (effectiveStatus: string) => {
  subRow = { status: effectiveStatus, ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 497, desconto_volume_pct: 0 };
  status = { effectiveStatus, isLoading: false, isPaid: effectiveStatus === "ativo", plano: "presenca", trialEndsAt: null, carenciaAte: null };
};
const waitForPage = () => screen.findByRole("heading", { name: "Assinatura da agência" });
const expectHint = async (text: string) => {
  await waitForPage();
  expect(screen.getByTestId("agency-volume-hint").textContent).toBe(text);
};
const expectNoHint = async () => {
  await waitForPage();
  expect(screen.queryByTestId("agency-volume-hint")).not.toBeInTheDocument();
};

beforeEach(() => {
  subRow = null;
  status = { effectiveStatus: "trial", isLoading: false, isPaid: false, plano: "presenca", trialEndsAt: null, carenciaAte: null };
  brands = makeBrands(1);
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { success: true, invoices: [], next: null, overdue: null }, error: null });
});

describe("AgencyBillingPage P150: brands missing for volume discount", () => {
  it("not subscribed: 1 brand needs 2 more for 3 brands / 10%, and retains the pill", async () => {
    renderPage();
    await expectHint(longSentence);
    expect(screen.getByText("3+ marcas: 10%")).toBeInTheDocument();
  });

  it("not subscribed: 2 brands need 1 more for 10%", async () => {
    brands = makeBrands(2);
    renderPage();
    await expectHint(shortSentence);
  });

  it.each([3, 0])("not subscribed: %i brands show no hint", async (count) => {
    brands = makeBrands(count);
    renderPage();
    await expectNoHint();
  });

  it("trial with card: 2 brands, only 1 included, needs 2 more; pill stays hidden", async () => {
    subscribedSetup("trial");
    status.trialEndsAt = "2099-02-26T12:00:00.000Z";
    brands = makeBrands(2, 0);
    brands[0].plano_pretendido = "presenca";
    renderPage();
    await expectHint(longSentence);
    expect(screen.queryByText("3+ marcas: 10%")).not.toBeInTheDocument();
  });

  it("trial with card: 2 included brands need 1 more; pill stays hidden", async () => {
    subscribedSetup("trial");
    status.trialEndsAt = "2099-02-26T12:00:00.000Z";
    brands = makeBrands(2, 1);
    brands[1].plano_pretendido = "presenca";
    renderPage();
    await expectHint(shortSentence);
    expect(screen.queryByText("3+ marcas: 10%")).not.toBeInTheDocument();
  });

  it("trial without card: 2 brands with no plan still count as 2, needing 1 more", async () => {
    brands = makeBrands(2, 0);
    renderPage();
    await expectHint(shortSentence);
  });

  it("paid: 1 contracted plus 1 uncontracted brand counts 1, needing 2 more", async () => {
    subscribedSetup("ativo");
    brands = makeBrands(2, 1);
    brands[1].plano_pretendido = "presenca";
    renderPage();
    await expectHint(longSentence);
  });

  it("paid: 2 contracted brands need 1 more", async () => {
    subscribedSetup("ativo");
    brands = makeBrands(2);
    renderPage();
    await expectHint(shortSentence);
  });

  it("paid: 3 contracted brands already reach 10%, so no hint", async () => {
    subscribedSetup("ativo");
    brands = makeBrands(3);
    renderPage();
    await expectNoHint();
  });

  it("overdue: 1 brand shows no hint", async () => {
    subscribedSetup("inadimplente");
    renderPage();
    await expectNoHint();
  });

  it("cancelled with access running: 1 brand shows no hint", async () => {
    subscribedSetup("cancelado");
    status.canceladoAcessoAte = "2099-02-26T12:00:00.000Z";
    renderPage();
    await expectNoHint();
  });

  it("cancelled with access ended: 1 brand shows no hint", async () => {
    subscribedSetup("cancelado");
    renderPage();
    await expectNoHint();
  });

  it("1 brand uses the lowest positive VOLUME_TIERS threshold (today 3 / 10%)", async () => {
    const tier = [...VOLUME_TIERS].filter((t) => t.pct > 0).sort((a, b) => a.min - b.min)[0];
    expect(tier).toBeDefined();
    if (!tier) throw new Error("Expected a positive volume tier");
    renderPage();
    const missing = tier.min - brands.length;
    await expectHint(missing === 1
      ? `Falta só 1 marca para você ganhar ${tier.pct}% de desconto na mensalidade.`
      : `Com ${tier.min} marcas ou mais, você ganha ${tier.pct}% de desconto na mensalidade. Faltam só ${missing} para chegar lá.`);
  });
});

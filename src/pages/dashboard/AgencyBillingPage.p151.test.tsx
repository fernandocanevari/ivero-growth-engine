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

// 1 brand -> missing 2 -> long sentence; 2 brands -> missing 1 -> short sentence; 3 brands -> no hint.
const longSentence = "Com 3 marcas ou mais, você ganha 10% de desconto na mensalidade. Faltam só 2 para chegar lá.";
const shortSentence = "Falta só 1 marca para você ganhar 10% de desconto na mensalidade.";
const makeBrands = (count: number) => Array.from({ length: count }, (_, i) => ({
  id: `b${i + 1}`, brand_name: `Marca b${i + 1}`, plano: "presenca", plano_pretendido: null, pendente: null,
}));
const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <AgencyBillingPage />
  </QueryClientProvider>,
);
const waitForPage = () => screen.findByRole("heading", { name: "Assinatura da agência" });

beforeEach(() => {
  subRow = null;
  status = { effectiveStatus: "trial", isLoading: false, isPaid: false, plano: "presenca", trialEndsAt: null, carenciaAte: null };
  brands = makeBrands(1);
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { success: true, invoices: [], next: null, overdue: null }, error: null });
});

describe("AgencyBillingPage P151: volume hint visual weight", () => {
  it("not subscribed, 1 brand: sentence byte-for-byte unchanged, exactly one strong '10% de desconto'", async () => {
    renderPage();
    await waitForPage();
    const hint = screen.getByTestId("agency-volume-hint");
    expect(hint.textContent).toBe(longSentence);
    expect(hint.querySelectorAll("strong")).toHaveLength(1);
    const strong = hint.querySelector("strong");
    expect(strong).not.toBeNull();
    expect(strong!.textContent).toBe("10% de desconto");
  });

  it("not subscribed, 1 brand: wrapper has border-l-4 and bg-primary/10, sentence span has text-base and font-semibold", async () => {
    renderPage();
    await waitForPage();
    const hint = screen.getByTestId("agency-volume-hint");
    expect(hint.className).toContain("border-l-4");
    expect(hint.className).toContain("bg-primary/10");
    const strong = hint.querySelector("strong");
    expect(strong).not.toBeNull();
    const span = strong!.closest("span");
    expect(span).not.toBeNull();
    expect(span!.className).toContain("text-base");
    expect(span!.className).toContain("font-semibold");
  });

  it("not subscribed, 2 brands: short sentence byte-for-byte unchanged with one strong '10% de desconto'", async () => {
    brands = makeBrands(2);
    renderPage();
    await waitForPage();
    const hint = screen.getByTestId("agency-volume-hint");
    expect(hint.textContent).toBe(shortSentence);
    expect(hint.querySelectorAll("strong")).toHaveLength(1);
    expect(hint.querySelector("strong")!.textContent).toBe("10% de desconto");
  });

  it("not subscribed, 3 brands: no agency-volume-hint element at all", async () => {
    brands = makeBrands(3);
    renderPage();
    await waitForPage();
    expect(screen.queryByTestId("agency-volume-hint")).not.toBeInTheDocument();
  });

  it("not subscribed, 1 brand: the hint contains no button and no link", async () => {
    renderPage();
    await waitForPage();
    const hint = screen.getByTestId("agency-volume-hint");
    expect(hint.querySelector("button")).toBeNull();
    expect(hint.querySelector("a")).toBeNull();
  });

  it("not subscribed, 1 brand: the old pill '3+ marcas: 10%' is still present", async () => {
    renderPage();
    await waitForPage();
    expect(screen.getByText("3+ marcas: 10%")).toBeInTheDocument();
  });
});

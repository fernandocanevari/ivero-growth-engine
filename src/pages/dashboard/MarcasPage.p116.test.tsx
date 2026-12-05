import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let brands: Record<string, unknown>[] = [];
let sub: Record<string, unknown> = {};
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => ({ agencyName: "Agência 02" }) }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => sub }));
vi.mock("@/hooks/useAgencyBrands", () => ({
  useAgencyBrands: () => ({ data: brands, isLoading: false }),
  useSwitchBrand: () => vi.fn(),
  useActiveBrandId: () => null,
}));
vi.mock("@/hooks/useRemovedAgencyBrands", () => ({ useRemovedAgencyBrands: () => ({ data: [], isLoading: false, isError: false }) }));

import MarcasPage from "./MarcasPage";

const mk = (id: string, o: Record<string, unknown> = {}) => ({
  id, brand_name: `Marca ${id}`, website: `${id}.com`, plano: "influencia", score: 76, delta: null,
  vitrineTerms: 0, onboarding_completed_at: "2026-11-01", ...o,
});
const view = () => render(<QueryClientProvider client={new QueryClient()}><MarcasPage /></QueryClientProvider>);
const card = (name: string) => screen.getAllByTestId("agency-brand-card").find((c) => within(c).queryByText(name))!;
const inOrder = (...els: Element[]) => {
  for (let i = 0; i < els.length - 1; i++)
    expect(els[i].compareDocumentPosition(els[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
};

describe("MarcasPage P116", () => {
  const setup = () => {
    sub = { plano: "presenca", isPaid: true, isTrial: false };
    brands = [mk("a", { saidaAgendadaEm: "2026-12-26" }), mk("b", { plano: null }), mk("c")];
    view();
  };

  it("leaving brand: website → tiles → main button; box is out of the card", () => {
    setup();
    const c = card("Marca a");
    inOrder(within(c).getByText("a.com"), within(c).getByTestId("agency-tile-plano"),
      within(c).getByRole("button", { name: "Abrir painel da marca" }));
    expect(within(c).queryByTestId("agency-brand-schedule")).toBeNull();
    expect(within(c).getByTestId("agency-brand-schedule-pill")).toBeInTheDocument();
  });

  it("unplanned brand: vitrine tile → unplanned notice → main button", () => {
    setup();
    const c = card("Marca b");
    inOrder(within(c).getByTestId("agency-tile-vitrine"), within(c).getByTestId("agency-unplanned-notice"),
      within(c).getByRole("button", { name: "Abrir painel da marca" }));
  });

  it("plain brand: tiles right after website, before main button", () => {
    setup();
    const c = card("Marca c");
    expect(within(c).queryByTestId("agency-brand-schedule")).toBeNull();
    inOrder(within(c).getByText("c.com"), within(c).getByTestId("agency-tile-plano"),
      within(c).getByRole("button", { name: "Abrir painel da marca" }));
  });

  it("button colors", () => {
    setup();
    const c = card("Marca a");
    expect(screen.getByRole("button", { name: "Manter marca" })).toHaveClass("bg-[#534AB7]");
    expect(within(c).getByRole("button", { name: "Abrir painel da marca" })).toHaveClass("bg-[#EEEDFE]");
  });
});

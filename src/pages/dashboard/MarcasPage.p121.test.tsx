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
import { AgencyBrandSchedule } from "@/components/dashboard/AgencyBrandSchedule";

const mk = (id: string, o: Record<string, unknown> = {}) => ({
  id, brand_name: `Marca ${id}`, website: `${id}.com`, plano: "influencia", score: 76, delta: null,
  vitrineTerms: 0, onboarding_completed_at: "2026-11-01", ...o,
});
const view = () => render(<QueryClientProvider client={new QueryClient()}><MarcasPage /></QueryClientProvider>);
const card = (name: string) => screen.getAllByTestId("agency-brand-card").find((c) => within(c).queryByText(name))!;

describe("MarcasPage P121", () => {
  it("leaving brand: Manter marca lives in the band, not in the card", () => {
    sub = { plano: "presenca", isPaid: true, isTrial: false };
    brands = [mk("a", { saidaAgendadaEm: "2026-12-26" })];
    view();
    expect(within(card("Marca a")).queryByRole("button", { name: "Manter marca" })).toBeNull();
    const b = screen.getByRole("button", { name: "Manter marca" });
    expect(b).toHaveClass("bg-[#534AB7]");
    expect(b).not.toHaveClass("w-full");
  });

  it("lower plan: Manter o plano atual lives in the band, not in the card", () => {
    sub = { plano: "presenca", isPaid: true, isTrial: false };
    brands = [mk("a", { planoAgendado: "presenca", planoAgendadoEm: "2026-12-26" })];
    view();
    expect(within(card("Marca a")).queryByRole("button", { name: "Manter o plano atual" })).toBeNull();
    expect(screen.getByRole("button", { name: "Manter o plano atual" })).not.toHaveClass("w-full");
  });

  it("direct render without the prop: not full width", () => {
    render(<QueryClientProvider client={new QueryClient()}><AgencyBrandSchedule brandId="x" brandName="X" plano="influencia" saidaAgendadaEm="2026-12-26" /></QueryClientProvider>);
    expect(screen.getByRole("button", { name: "Manter marca" })).not.toHaveClass("w-full");
  });
});

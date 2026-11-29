import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

let brands: Record<string, unknown>[] = [];
let activeId: string | null = null;
const navigate = vi.fn();
const switchBrand = vi.fn();

vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));
vi.mock("react-router-dom", () => ({ useNavigate: () => navigate }));
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => ({ agencyName: "Ag" }) }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => ({ plano: "presenca" }) }));
vi.mock("@/hooks/useAgencyBrands", () => ({
  useAgencyBrands: () => ({ data: brands, isLoading: false }),
  useSwitchBrand: () => switchBrand,
  useActiveBrandId: () => activeId,
}));

import MarcasPage from "./MarcasPage";
import { scoreTone, brandInitials } from "@/components/dashboard/agency-billing-theme";

const mk = (id: string, o: Record<string, unknown> = {}) => ({
  id, brand_name: `Marca ${id}`, website: "x.com", plano: "presenca", score: 76, delta: null,
  vitrineTerms: 0, onboarding_completed_at: "2026-11-01", ...o,
});
const cards = () => screen.getAllByTestId("agency-brand-card");
const tile = (card: HTMLElement, n: string) => within(card).getByTestId(`agency-tile-${n}`);

beforeEach(() => { navigate.mockReset(); switchBrand.mockReset(); activeId = null; });

describe("MarcasPage P75", () => {
  it("1. scoreTone faixas", () => {
    for (const v of [100, 70]) expect(scoreTone(v).bg).toBe("bg-[#EAF3DE]");
    for (const v of [69, 50]) expect(scoreTone(v).bg).toBe("bg-[#FAEEDA]");
    for (const v of [49, 0]) expect(scoreTone(v).bg).toBe("bg-[#FCEBEB]");
    for (const v of [null, undefined, NaN]) expect(scoreTone(v as number | null).bg).toBe("bg-[#F1EFE8]");
  });

  it("2. tile Score por valor", () => {
    brands = [mk("a", { score: 76 }), mk("b", { score: 65 }), mk("c", { score: 40 }), mk("d", { score: null })];
    render(<MarcasPage />);
    const c = cards();
    expect(tile(c[0], "score").className).toContain("bg-[#EAF3DE]");
    expect(tile(c[1], "score").className).toContain("bg-[#FAEEDA]");
    expect(tile(c[2], "score").className).toContain("bg-[#FCEBEB]");
    expect(tile(c[3], "score").className).toContain("bg-[#F1EFE8]");
    expect(tile(c[3], "score").textContent).toContain("—");
  });

  it("3. iniciais", () => {
    expect(brandInitials("Bacio di Latte")).toBe("BL");
    expect(brandInitials("Selmi")).toBe("SE");
    brands = [mk("a", { brand_name: "Bacio di Latte" })];
    render(<MarcasPage />);
    expect(screen.getByTestId("agency-brand-avatar").textContent).toBe("BL");
  });

  it("4. marca em cadastro neutra e rosa", () => {
    brands = [mk("a", { onboarding_completed_at: null })];
    render(<MarcasPage />);
    const c = cards()[0];
    expect(within(c).getByText("Em cadastro")).toBeInTheDocument();
    expect(within(c).getByRole("button", { name: "Continuar cadastro" })).toBeInTheDocument();
    for (const n of ["plano", "score", "vitrine"]) expect(tile(c, n).className).toContain("bg-[#F1EFE8]");
    expect(c.className).toContain("border-[#F4C0D1]");
  });

  it("5. contorno da marca ativa", () => {
    brands = [mk("a"), mk("b")]; activeId = "a";
    render(<MarcasPage />);
    const [a, b] = cards();
    expect(a.className).toContain("border-[#7F77DD]");
    expect(a.className).toContain("ring-[#EEEDFE]");
    expect(b.className).toContain("border-[#CECBF6]");
    expect(b.className).not.toContain("ring-[3px]");
  });

  it("6. botão troca marca e navega", () => {
    brands = [mk("a"), mk("b", { onboarding_completed_at: null })];
    render(<MarcasPage />);
    fireEvent.click(screen.getByRole("button", { name: "Abrir painel da marca" }));
    expect(switchBrand).toHaveBeenLastCalledWith("a");
    expect(navigate).toHaveBeenLastCalledWith("/dashboard");
    fireEvent.click(screen.getByRole("button", { name: "Continuar cadastro" }));
    expect(switchBrand).toHaveBeenLastCalledWith("b");
    expect(navigate).toHaveBeenLastCalledWith("/onboarding/perguntas");
  });

  it("7. textos mantidos", () => {
    brands = [mk("a", { vitrineTerms: 0 }), mk("b", { vitrineTerms: 1 })];
    render(<MarcasPage />);
    expect(screen.getAllByText("Ativa")).toHaveLength(2);
    for (const t of ["Plano", "Score", "Vitrine"]) expect(screen.getAllByText(t)).toHaveLength(2);
    expect(screen.getByText("0 termos")).toBeInTheDocument();
    expect(screen.getByText("1 termo")).toBeInTheDocument();
  });
});

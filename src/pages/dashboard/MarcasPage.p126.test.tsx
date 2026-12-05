import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let brands: Record<string, unknown>[] = [];
let sub: Record<string, unknown> = {};
const invoke = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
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
import { quoteAgency } from "@/lib/agency-pricing";
import { PLANOS, formatBRL } from "@/lib/pricing-rules";

const mk = (id: string, o: Record<string, unknown> = {}) => ({
  id, brand_name: `Marca ${id}`, website: `${id}.com`, plano: "presenca", score: 76, delta: null,
  vitrineTerms: 0, onboarding_completed_at: "2026-11-01", ...o,
});
const view = () => render(<QueryClientProvider client={new QueryClient()}><MarcasPage /></QueryClientProvider>);
const card = (name: string) => screen.getAllByTestId("agency-brand-card").find((c) => within(c).queryByText(name))!;
const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("MarcasPage P126", () => {
  beforeEach(() => { sub = { plano: "presenca", isPaid: true, isTrial: false }; invoke.mockReset(); });

  it("leaving + normal: pill in card, merged sentence in band after the grid", () => {
    brands = [mk("a", { saidaAgendadaEm: "2026-12-26" }), mk("b")];
    view();
    const a = card("Marca a"), b = card("Marca b");
    expect(within(a).getByTestId("agency-brand-schedule-pill")).toHaveTextContent("Termina em 26/12");
    expect(within(a).queryByText("Ativa")).toBeNull();
    expect(within(b).getByText("Ativa")).toBeInTheDocument();
    expect(within(b).queryByTestId("agency-brand-schedule-pill")).toBeNull();
    screen.getAllByTestId("agency-brand-card").forEach((c) => expect(within(c).queryByTestId("agency-brand-schedule")).toBeNull());
    const band = screen.getByTestId("agency-schedule-band");
    const cards = screen.getAllByTestId("agency-brand-card");
    expect(follows(cards[cards.length - 1], band)).toBe(true);
    const v = formatBRL(quoteAgency(["presenca"], "mensal").total);
    expect(within(band).getByTestId("agency-schedule-band-row").querySelector("p")!.textContent)
      .toBe(`A marca Marca a continua com você até 26/12. Depois disso, a mensalidade passa para ${v}, com 1 marca.`);
  });

  it("leaving card: tiles then main button, no Manter in card", () => {
    brands = [mk("a", { saidaAgendadaEm: "2026-12-26" }), mk("b")];
    view();
    const a = card("Marca a");
    const dl = within(a).getByTestId("agency-tile-plano").closest("dl")!;
    expect(dl.nextElementSibling).toBe(within(a).getByRole("button", { name: "Abrir painel da marca" }));
    expect(within(a).queryByRole("button", { name: "Manter marca" })).toBeNull();
  });

  it("two leaving: two rows, not-merged sentence", () => {
    brands = [mk("a", { saidaAgendadaEm: "2026-12-26" }), mk("b", { saidaAgendadaEm: "2026-12-26" }), mk("c")];
    view();
    const rows = screen.getAllByTestId("agency-schedule-band-row");
    expect(rows).toHaveLength(2);
    rows.forEach((r) => {
      expect(within(r).getByRole("button", { name: "Manter marca" })).toBeInTheDocument();
      expect(r.textContent).toContain("Na próxima mensalidade ela não entra mais.");
    });
    expect(screen.getByTestId("agency-schedule-band").textContent).not.toContain("Depois disso, a mensalidade passa para");
  });

  it("lower plan: blue pill and band row", () => {
    brands = [mk("a", { plano: "influencia", planoAgendado: "presenca", planoAgendadoEm: "2026-12-26" })];
    view();
    const pill = within(card("Marca a")).getByTestId("agency-brand-schedule-pill");
    expect(pill).toHaveTextContent("Plano muda em 26/12");
    expect(pill).toHaveClass("border-[#85B7EB]");
    const row = screen.getByTestId("agency-schedule-band-row");
    expect(row.querySelector("p")!.textContent)
      .toBe(`A marca Marca a segue no plano ${PLANOS.influencia.name} até 26/12. Depois disso, passa para o plano ${PLANOS.presenca.name}.`);
    expect(within(row).getByRole("button", { name: "Manter o plano atual" })).toBeInTheDocument();
  });

  it("no scheduled brand: no band, no pill, all Ativa", () => {
    brands = [mk("a"), mk("b")];
    view();
    expect(screen.queryByTestId("agency-schedule-band")).toBeNull();
    expect(screen.queryByTestId("agency-brand-schedule-pill")).toBeNull();
    screen.getAllByTestId("agency-brand-card").forEach((c) => expect(within(c).getByText("Ativa")).toBeInTheDocument());
  });

  it("Manter marca in the band calls keep_brand once", async () => {
    invoke.mockResolvedValue({ data: { ok: true, after: { total: 497 } }, error: null });
    brands = [mk("a", { saidaAgendadaEm: "2026-12-26" }), mk("b")];
    view();
    fireEvent.click(screen.getByRole("button", { name: "Manter marca" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "keep_brand", brand_id: "a" } });
  });
});

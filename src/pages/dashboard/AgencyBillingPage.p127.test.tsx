import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let subRow: Record<string, unknown> | null = null;
let status: Record<string, unknown> = {};
let brands: Record<string, unknown>[] = [];
const invoke = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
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
vi.mock("@/components/checkout/CpfCnpjDialog", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/checkout/CpfCnpjDialog")>()),
  loadOwnDocument: async () => [],
  CpfCnpjDialog: () => null,
}));
vi.mock("@/hooks/useAuthUserId", () => ({ useAuthUserId: () => ({ userId: "u1" }) }));
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => ({ isAgency: true, isLoading: false }) }));
vi.mock("@/hooks/useAgencyBrands", () => ({ useAgencyBrands: () => ({ data: brands, isLoading: false }) }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => status }));

import AgencyBillingPage from "./AgencyBillingPage";
import { PLANOS } from "@/lib/pricing-rules";

const brand = (id: string, plano: string | null, extra: Record<string, unknown> = {}) =>
  ({ id, brand_name: `Marca ${id}`, plano, plano_pretendido: null, pendente: null, ...extra });
const renderPage = () => render(<QueryClientProvider client={new QueryClient()}><AgencyBillingPage /></QueryClientProvider>);
const txt = (el: HTMLElement) => (el.textContent ?? "").replace(/\u00a0/g, " ");
const running = { effectiveStatus: "cancelado", status: "cancelado", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null, ciclosPagos: 2, dataVencimento: "2099-01-15T15:00:00Z", canceladoAcessoAte: "2099-01-15T15:00:00Z" };
const invoicesOk = { data: { success: true, invoices: [], next: null, overdue: null }, error: null };
const NEW = "A marca ibis continua com você até 26/01. Depois disso, a mensalidade passa para R$ 1.794, com 2 marcas.";
const paidSub = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 2061.9, desconto_volume_pct: 10 };
const paidStatus = { effectiveStatus: "ativo", status: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null, ciclosPagos: 2, dataVencimento: "2099-01-26T15:00:00Z" };

beforeEach(() => {
  invoke.mockReset();
  invoke.mockImplementation(async (name: string) =>
    name === "agency-manage-brand" ? { data: { ok: true, after: { total: 1794 } }, error: null } : invoicesOk);
  subRow = { status: "cancelado", ciclo_contratado: "mensal", asaas_subscription_id: null, valor_consolidado: 1, desconto_volume_pct: 0 };
  status = running;
});
const paid = () => { subRow = paidSub; status = paidStatus; };

describe("AgencyBillingPage P127", () => {
  it("1. one leaving brand: pill in row, merged sentence in band below the list", async () => {
    paid();
    brands = [brand("b1", "influencia"), brand("b2", "influencia"), brand("b3", "presenca", { brand_name: "ibis", saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    const band = await screen.findByTestId("agency-schedule-band");
    const rows = screen.getAllByTestId("agency-billing-row");
    const row = rows.find((r) => txt(r).includes("ibis"))!;
    expect(txt(within(row).getByTestId("agency-brand-schedule-pill"))).toBe("Termina em 26/01");
    expect(within(row).queryByRole("button", { name: "Manter marca" })).toBeNull();
    expect(screen.queryByTestId("agency-brand-schedule")).toBeNull();
    expect(rows[rows.length - 1].compareDocumentPosition(band) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(txt(within(band).getByTestId("agency-schedule-band-row").querySelector("p")!)).toBe(NEW);
    expect(screen.queryByTestId("agency-next-change-band")).toBeNull();
  });

  it("2. two leaving brands: two pills, two band rows, not merged, top band present", async () => {
    paid();
    brands = [brand("b1", "influencia"), brand("b2", "presenca", { saidaAgendadaEm: "2099-01-26" }), brand("b3", "presenca", { saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    const band = await screen.findByTestId("agency-schedule-band");
    expect(screen.getAllByTestId("agency-brand-schedule-pill")).toHaveLength(2);
    const bandRows = within(band).getAllByTestId("agency-schedule-band-row");
    expect(bandRows).toHaveLength(2);
    for (const r of bandRows) {
      expect(within(r).getByRole("button", { name: "Manter marca" })).toBeInTheDocument();
      expect(txt(r)).toContain("Na próxima mensalidade ela não entra mais.");
    }
    expect(screen.getByTestId("agency-next-change-band")).toBeInTheDocument();
  });

  it("3. lower plan: blue pill, band text, keep-plan button", async () => {
    paid();
    brands = [brand("b1", "influencia", { planoAgendado: "presenca", planoAgendadoEm: "2099-01-26" }), brand("b2", "influencia")];
    renderPage();
    const band = await screen.findByTestId("agency-schedule-band");
    const pill = screen.getByTestId("agency-brand-schedule-pill");
    expect(txt(pill)).toBe("Plano muda em 26/01");
    expect(pill.className).toContain("border-[#85B7EB]");
    const row = within(band).getByTestId("agency-schedule-band-row");
    expect(txt(row.querySelector("p")!)).toBe(`A marca Marca b1 segue no plano ${PLANOS.influencia.name} até 26/01. Depois disso, passa para o plano ${PLANOS.presenca.name}.`);
    expect(within(row).getByRole("button", { name: "Manter o plano atual" })).toBeInTheDocument();
  });

  it("4. nothing scheduled: no pill, no band", async () => {
    paid();
    brands = [brand("b1", "influencia"), brand("b2", "presenca")];
    renderPage();
    await screen.findAllByTestId("agency-billing-row");
    expect(screen.queryByTestId("agency-brand-schedule-pill")).toBeNull();
    expect(screen.queryByTestId("agency-schedule-band")).toBeNull();
  });

  it("5. cancelled with access: no band, cancelled pill kept, no keep button", async () => {
    brands = [brand("b1", "influencia"), brand("b3", "presenca", { brand_name: "ibis", saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    const pill = await screen.findByTestId("agency-cancelled-schedule");
    expect(txt(pill)).toBe("Termina em 26/01");
    expect(screen.queryByTestId("agency-schedule-band")).toBeNull();
    expect(screen.queryByRole("button", { name: "Manter marca" })).toBeNull();
  });

  it("6. clicking Manter marca in the band calls keep_brand once", async () => {
    paid();
    brands = [brand("b1", "influencia"), brand("b2", "influencia"), brand("b3", "presenca", { brand_name: "ibis", saidaAgendadaEm: "2099-01-26" })];
    renderPage();
    const band = await screen.findByTestId("agency-schedule-band");
    fireEvent.click(within(band).getByRole("button", { name: "Manter marca" }));
    await vi.waitFor(() => expect(invoke.mock.calls.filter((c) => c[0] === "agency-manage-brand")).toHaveLength(1));
    const call = invoke.mock.calls.find((c) => c[0] === "agency-manage-brand")!;
    expect(call[1]).toEqual({ body: { action: "keep_brand", brand_id: "b3" } });
  });
});

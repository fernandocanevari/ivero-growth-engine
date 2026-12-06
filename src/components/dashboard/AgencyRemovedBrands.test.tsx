import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const invoke = vi.fn();
const toastMock = vi.fn();
let hook: { data?: unknown[]; isLoading: boolean; isError: boolean } = { data: [], isLoading: false, isError: false };
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => toastMock(...a) }));
vi.mock("@/lib/access-cache", () => ({ invalidateAccessCache: () => {} }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock("@/lib/brand-scope", () => ({ getBrandScope: async () => null, invalidateBrandScope: () => {}, setActiveBrand: () => {} }));
vi.mock("@/hooks/useRemovedAgencyBrands", () => ({ useRemovedAgencyBrands: () => hook }));

import { AgencyRemovedBrands } from "./AgencyRemovedBrands";

const txt = (s: string | null | undefined) => (s ?? "").replace(/\u00a0/g, " ");
const row = (o: Record<string, unknown> = {}) => ({
  id: "r1", brand_name: "Bacio di Latte", website: "", sector: "", plano: "presenca", removed_at: "2026-11-02T10:00:00+00:00",
  score: 76, vitrineTerms: 1, pendente: null, ...o,
});
let quoteAfterPct = 10;
function setup(addMode = "included_now") {
  invoke.mockImplementation(async (_f: string, { body }: { body: Record<string, unknown> }) => {
    if (body.action === "quote") return { data: { before: { total: 994, discountPct: 0 }, after: { total: 1341.9, discountPct: quoteAfterPct } }, error: null };
    return { data: { ok: true, mode: addMode, nextDueDate: "2026-12-20" }, error: null };
  });
  const r = render(<QueryClientProvider client={new QueryClient()}><AgencyRemovedBrands /></QueryClientProvider>);
  return { ...r, user: userEvent.setup() };
}

beforeEach(() => { invoke.mockReset(); toastMock.mockReset(); quoteAfterPct = 10; });

describe("AgencyRemovedBrands (P79)", () => {
  it("some com lista vazia, carregando ou erro", () => {
    for (const h of [{ data: [], isLoading: false, isError: false }, { data: undefined, isLoading: true, isError: false }, { data: undefined, isLoading: false, isError: true }]) {
      hook = h;
      const { container, unmount } = setup();
      expect(container.innerHTML).toBe("");
      unmount();
    }
  });

  it("mostra título, subtítulo, linha da marca, chips e Reativar marca roxo", () => {
    hook = { data: [row()], isLoading: false, isError: false };
    setup();
    expect(screen.getByText("Marcas desativadas")).toBeInTheDocument();
    expect(screen.getByText("Saíram da assinatura, mas o histórico de cada uma está guardado.")).toBeInTheDocument();
    expect(screen.getByText("Bacio di Latte")).toBeInTheDocument();
    expect(screen.getByText("Saiu em 02/11/2026 · último plano: Presença")).toBeInTheDocument();
    expect(screen.getByText("Score 76").className).toContain("bg-[#EAF3DE]");
    expect(screen.getByText("1 termo na Vitrine")).toBeInTheDocument();
    const btn = screen.getByRole("button", { name: "Reativar marca" });
    expect(btn.className).toContain("bg-[#534AB7]");
    expect(btn.className).toContain("text-white");
    expect(txt(screen.getByText(/A partir de R\$/).textContent)).toBe("A partir de R$ 497/mês");
  });

  it("sem plano: omite último plano e usa Presença no preço", () => {
    hook = { data: [row({ plano: null, score: null, vitrineTerms: 3 })], isLoading: false, isError: false };
    setup();
    expect(screen.getByText("Saiu em 02/11/2026")).toBeInTheDocument();
    expect(screen.getByText("3 termos na Vitrine")).toBeInTheDocument();
    expect(screen.queryByText(/^Score/)).toBeNull();
    expect(txt(screen.getByText(/A partir de R\$/).textContent)).toBe("A partir de R$ 497/mês");
  });

  it("pendente: Aguardando pagamento + Pagar agora, sem Reativar marca", () => {
    hook = { data: [row({ pendente: { plano: "presenca", invoiceUrl: "https://i/x", diferenca: 120.5 } })], isLoading: false, isError: false };
    setup();
    const pill = screen.getByText("Aguardando pagamento");
    expect(pill.className).toContain("bg-[#FAEEDA]");
    expect(screen.getByTestId("agency-pay-now")).toBeInTheDocument();
    expect(txt(screen.getByTestId("agency-pending-amount").textContent)).toBe("Falta só o pagamento");
    expect(txt(screen.getByTestId("agency-pending-value").textContent)).toBe("R$ 120,50*");
    expect(screen.queryByRole("button", { name: "Reativar marca" })).toBeNull();
  });

  it("Reativar marca abre o diálogo da variante com plano pré-escolhido e desconto", async () => {
    hook = { data: [row({ plano: "influencia" })], isLoading: false, isError: false };
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Reativar marca" }));
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByText("Reativar a Bacio di Latte?")).toBeInTheDocument();
    expect(within(dlg).getByText("A marca volta com todo o histórico. Escolha o plano.")).toBeInTheDocument();
    expect(txt(within(dlg).getByRole("combobox", { name: "Plano" }).textContent)).toContain("Influência");
    await waitFor(() => expect(txt(within(dlg).getByTestId("agency-manage-summary").textContent)).toBe("Mensalidade atualR$ 994A partir da próxima cobrança, com a Bacio di LatteR$ 1.341,90"));
    expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "quote", brand_id: "r1", plano: "influencia" } });
    expect(within(dlg).getByText("Com ela, sua agência passa a ter 10% de desconto na mensalidade.")).toBeInTheDocument();
    expect(within(dlg).getByText("Ao confirmar, geramos a cobrança proporcional aos dias que faltam do ciclo. A marca volta assim que o pagamento for confirmado.")).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Cancelar" })).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Reativar e pagar" })).toBeInTheDocument();
  });

  it("sem ganho de desconto: linha de desconto ausente", async () => {
    quoteAfterPct = 0;
    hook = { data: [row()], isLoading: false, isError: false };
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Reativar marca" }));
    const dlg = await screen.findByRole("dialog");
    await waitFor(() => expect(within(dlg).getByRole("button", { name: "Reativar e pagar" })).toBeEnabled());
    expect(within(dlg).queryByTestId("agency-reactivate-discount")).toBeNull();
  });

  it("included_now: add_brand com o plano e toast de volta imediata", async () => {
    hook = { data: [row()], isLoading: false, isError: false };
    const { user } = setup("included_now");
    await user.click(screen.getByRole("button", { name: "Reativar marca" }));
    const dlg = await screen.findByRole("dialog");
    const btn = within(dlg).getByRole("button", { name: "Reativar e pagar" });
    await waitFor(() => expect(btn).toBeEnabled());
    await user.click(btn);
    await waitFor(() => expect(toastMock).toHaveBeenCalled());
    expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "add_brand", brand_id: "r1", plano: "presenca" } });
    expect(toastMock.mock.calls[0][0].description).toBe("Bacio di Latte voltou agora, sem cobrança extra, porque faltam poucos dias para a próxima mensalidade.");
  });

  it("pending_payment: toast do fluxo de inclusão com Pagar agora", async () => {
    hook = { data: [row()], isLoading: false, isError: false };
    invoke.mockReset();
    const { user } = setup("pending_payment");
    invoke.mockImplementation(async (_f: string, { body }: { body: Record<string, unknown> }) => {
      if (body.action === "quote") return { data: { before: { total: 994, discountPct: 0 }, after: { total: 1341.9, discountPct: 10 } }, error: null };
      return { data: { ok: true, mode: "pending_payment", diferenca: 150, invoiceUrl: "https://i/p", dueDate: "2026-12-02" }, error: null };
    });
    await user.click(screen.getByRole("button", { name: "Reativar marca" }));
    const dlg = await screen.findByRole("dialog");
    const btn = within(dlg).getByRole("button", { name: "Reativar e pagar" });
    await waitFor(() => expect(btn).toBeEnabled());
    await user.click(btn);
    await waitFor(() => expect(toastMock).toHaveBeenCalled());
    expect(toastMock.mock.calls[0][0].title).toBe("Cobrança gerada");
    expect(txt(toastMock.mock.calls[0][0].description)).toBe("Cobrança de R$ 150 gerada (parte proporcional até o fim do ciclo). A marca entra assim que o pagamento for confirmado, até 02/12.");
    expect(toastMock.mock.calls[0][0].action).toBeTruthy();
  });
});

describe("P135b botão na linha da marca", () => {
  it("pendente: botão e valor na linha de cima, fora do bloco âmbar; sem Reativar", () => {
    hook = { data: [row({ pendente: { plano: "presenca", invoiceUrl: "https://i/x", diferenca: 120.5 } }), row({ id: "r2", brand_name: "Outra" })], isLoading: false, isError: false };
    setup();
    const [r1, r2] = screen.getAllByTestId("agency-removed-row");
    const top = r1.firstElementChild as HTMLElement;
    expect(within(top).getByTestId("agency-pay-now")).toBeInTheDocument();
    expect(txt(within(top).getByTestId("agency-pending-value").textContent)).toBe("R$ 120,50*");
    const block = within(r1).getByTestId("agency-pending-amount").parentElement!.parentElement!;
    expect(block.className).toContain("bg-[#FAEEDA]");
    expect(within(block).queryByTestId("agency-pay-now")).toBeNull();
    expect(within(r1).queryByRole("button", { name: "Reativar marca" })).toBeNull();
    expect(within(r2).getByRole("button", { name: "Reativar marca" })).toBeInTheDocument();
    expect(txt(within(r2).getByText(/A partir de R\$/).textContent)).toBe("A partir de R$ 497/mês");
  });
});

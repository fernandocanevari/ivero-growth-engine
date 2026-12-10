import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const invoke = vi.fn();
const toastMock = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => toastMock(...a) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock("@/lib/brand-scope", () => ({
  getBrandScope: async () => ({ brandId: "b1", isAgency: true }),
  invalidateBrandScope: vi.fn(),
  setActiveBrand: vi.fn(),
}));

import { AgencyBrandManage } from "./AgencyBrandManage";

type Reply = { data: unknown; error: Error | null };

const txt = (s: string | null | undefined) => (s ?? "").replace(/\u00a0/g, " ");
const quoteReply = (after: number, currentPct = 0, afterPct = 0): Reply => ({
  data: {
    before: { total: 994, discountPct: currentPct },
    current: { total: 994, discountPct: currentPct },
    after: { total: after, discountPct: afterPct },
  },
  error: null,
});

function setup() {
  const queryClient = new QueryClient();
  const onDone = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <AgencyBrandManage brand={{ id: "b1", name: "Acme", plano: "presenca" }} contractedCount={2} onDone={onDone} />
    </QueryClientProvider>,
  );
  return { queryClient, user: userEvent.setup() };
}

const openItem = async (user: ReturnType<typeof userEvent.setup>, item: string) => {
  await user.click(screen.getByRole("button", { name: /Gerenciar/ }));
  await user.click(await screen.findByRole("menuitem", { name: item }));
  return screen.findByRole("dialog");
};

beforeEach(() => {
  invoke.mockReset();
  toastMock.mockReset();
});

describe("P141: loaded quotes stay visible during background refetches", () => {
  it("a. Remover keeps both amounts, the discount warning and an enabled confirm button", async () => {
    let releaseRefetch: (value: Reply) => void = () => {};
    let quoteCalls = 0;
    invoke.mockImplementation(async () => {
      quoteCalls += 1;
      if (quoteCalls === 1) return quoteReply(497, 10, 0);
      return new Promise<Reply>((resolve) => { releaseRefetch = resolve; });
    });
    const { queryClient, user } = setup();
    const dlg = await openItem(user, "Remover da assinatura");
    const summary = within(dlg).getByTestId("agency-manage-summary");
    const loadedText = "Mensalidade atualR$ 994A partir da próxima cobrançaR$ 497";
    await waitFor(() => expect(txt(summary.textContent)).toContain(loadedText));
    expect(within(dlg).getByTestId("agency-remove-discount-lost")).toBeInTheDocument();

    let refetch: Promise<void> = Promise.resolve();
    act(() => {
      refetch = queryClient.refetchQueries({ queryKey: ["agency-brand-quote", "b1", "remove", null] });
    });
    await waitFor(() => expect(quoteCalls).toBe(2));

    expect(txt(summary.textContent)).toContain(loadedText);
    expect(within(dlg).queryByText("Calculando…")).toBeNull();
    expect(within(dlg).getByTestId("agency-remove-discount-lost")).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Remover no fim do ciclo" })).toBeEnabled();

    await act(async () => {
      releaseRefetch(quoteReply(497, 10, 0));
      await refetch;
    });
    expect(txt(summary.textContent)).toContain(loadedText);
    expect(within(dlg).getByTestId("agency-remove-discount-lost")).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Remover no fim do ciclo" })).toBeEnabled();
  });

  it("b. Trocar plano shows loading and disables confirm for a newly selected plan", async () => {
    let releaseNewQuote: (value: Reply) => void = () => {};
    invoke.mockImplementation(async (_fn: string, { body }: { body: Record<string, unknown> }) => {
      if (body.plano === "autoridade") return new Promise<Reply>((resolve) => { releaseNewQuote = resolve; });
      return quoteReply(1394);
    });
    const { user } = setup();
    const dlg = await openItem(user, "Trocar plano");
    const confirm = within(dlg).getByRole("button", { name: "Gerar cobrança" });
    await waitFor(() => expect(confirm).toBeEnabled());

    await user.click(within(dlg).getByRole("combobox", { name: "Novo plano" }));
    await user.click(await screen.findByRole("option", { name: /Autoridade/ }));

    expect(within(dlg).getAllByText("Calculando…")).toHaveLength(2);
    expect(confirm).toBeDisabled();

    await act(async () => {
      releaseNewQuote(quoteReply(2491));
    });
    await waitFor(() => expect(txt(within(dlg).getByTestId("agency-manage-summary").textContent)).toContain("R$ 2.491"));
    expect(within(dlg).queryByText("Calculando…")).toBeNull();
    expect(confirm).toBeEnabled();
  });

  it("c. First open loads with disabled confirm, then shows the quote error when invoke fails", async () => {
    let releaseQuote: (value: Reply) => void = () => {};
    invoke.mockImplementation(async () => new Promise<Reply>((resolve) => { releaseQuote = resolve; }));
    const { user } = setup();
    const dlg = await openItem(user, "Trocar plano");
    const confirm = within(dlg).getByRole("button", { name: "Gerar cobrança" });

    expect(within(dlg).getAllByText("Calculando…")).toHaveLength(2);
    expect(confirm).toBeDisabled();

    await act(async () => {
      releaseQuote({ data: null, error: new Error("x") });
    });
    expect(await within(dlg).findAllByText("Não conseguimos calcular agora. Tente de novo em instantes.")).toHaveLength(2);
    expect(confirm).toBeDisabled();
  });
});

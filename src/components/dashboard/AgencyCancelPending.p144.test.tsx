import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const invoke = vi.fn();
const toastMock = vi.fn();
let removedData: unknown[] = [];
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => toastMock(...a) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock("@/lib/access-cache", () => ({ invalidateAccessCache: () => {} }));
vi.mock("@/lib/brand-scope", () => ({ getBrandScope: async () => null, invalidateBrandScope: () => {}, setActiveBrand: () => {} }));
vi.mock("@/hooks/useRemovedAgencyBrands", () => ({ useRemovedAgencyBrands: () => ({ data: removedData, isLoading: false, isError: false }) }));

import { AgencyCancelPending } from "./AgencyCancelPending";
import { AgencyPendingPayment } from "./AgencyPendingPayment";
import { AgencyRemovedBrands } from "./AgencyRemovedBrands";

const FALLBACK = "Não conseguimos cancelar o pedido agora. Tente de novo em instantes.";
const txt = (s: string | null | undefined) => (s ?? "").replace(/\u00a0/g, " ");

function setupCancel(valor: number | null = 447.3) {
  const onDone = vi.fn();
  const r = render(<AgencyCancelPending brandId="brand-selmi" brandName="Selmi" valor={valor} onDone={onDone} />);
  return { ...r, onDone, user: userEvent.setup() };
}

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByTestId("agency-cancel-pending"));
  return screen.findByRole("dialog");
}

beforeEach(() => {
  invoke.mockReset();
  toastMock.mockReset();
  removedData = [];
});

describe("P144 Cancelar pedido", () => {
  it("a: aparece só com brandId, onCancelled e paymentId", () => {
    const cases = [
      { brandId: "b1", callback: true, paymentId: "pay_1", shows: true },
      { brandId: undefined, callback: true, paymentId: "pay_1", shows: false },
      { brandId: "b1", callback: false, paymentId: "pay_1", shows: false },
      { brandId: "b1", callback: true, paymentId: undefined, shows: false },
    ];
    for (const c of cases) {
      const { unmount } = render(
        <AgencyPendingPayment
          pendente={{ plano: "presenca", invoiceUrl: "https://i/x", diferenca: 447.3, paymentId: c.paymentId }}
          kind="new"
          brandId={c.brandId}
          onCancelled={c.callback ? () => {} : undefined}
        />,
      );
      expect(!!screen.queryByTestId("agency-cancel-pending")).toBe(c.shows);
      unmount();
    }
  });

  it("b: abre com os textos exatos e Voltar fecha sem chamar a função", async () => {
    const first = setupCancel();
    let dlg = await openDialog(first.user);
    expect(within(dlg).getByText("Cancelar o pedido da Selmi?")).toBeInTheDocument();
    expect(txt(within(dlg).getByText(/Vamos cancelar a cobrança/).textContent)).toBe("Vamos cancelar a cobrança de R$ 447,30. Nada muda na sua assinatura e você pode pedir de novo quando quiser.");
    expect(within(dlg).getByText("Se você já pagou, não cancele: a confirmação chega aqui em instantes.")).toBeInTheDocument();
    await first.user.click(within(dlg).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(invoke).not.toHaveBeenCalled();
    first.unmount();

    const withoutValue = setupCancel(null);
    dlg = await openDialog(withoutValue.user);
    expect(within(dlg).getByText("Vamos cancelar a cobrança em aberto. Nada muda na sua assinatura e você pode pedir de novo quando quiser.")).toBeInTheDocument();
  });

  it("c: confirma uma vez, mostra sucesso, fecha e chama onDone", async () => {
    invoke.mockResolvedValue({ data: { ok: true, mode: "cancelled" }, error: null });
    const { user, onDone } = setupCancel();
    const dlg = await openDialog(user);
    await user.click(within(dlg).getByTestId("agency-cancel-pending-confirm"));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "cancel_pending", brand_id: "brand-selmi" } });
    expect(toastMock).toHaveBeenCalledWith({
      title: "Pedido cancelado",
      description: "A cobrança foi cancelada. Você já pode incluir ou reativar outra marca.",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("d: ok:false ou exceção mostra erro e mantém o diálogo sem onDone", async () => {
    const scenarios = [
      { response: { data: { ok: false, error: "A cobrança já foi paga." }, error: null }, message: "A cobrança já foi paga." },
      { thrown: new Error("network"), message: FALLBACK },
    ];
    for (const scenario of scenarios) {
      invoke.mockReset();
      toastMock.mockReset();
      if (scenario.thrown) invoke.mockRejectedValue(scenario.thrown);
      else invoke.mockResolvedValue(scenario.response);
      const { user, onDone, unmount } = setupCancel();
      const dlg = await openDialog(user);
      await user.click(within(dlg).getByTestId("agency-cancel-pending-confirm"));
      await waitFor(() => expect(toastMock).toHaveBeenCalledTimes(1));
      expect(toastMock.mock.calls[0][0]).toMatchObject({ title: "Não foi possível cancelar", description: scenario.message, variant: "destructive" });
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(onDone).not.toHaveBeenCalled();
      unmount();
    }
  });

  it("d: segundo clique enquanto está ocupado não repete o invoke", async () => {
    let release: (v: unknown) => void = () => {};
    invoke.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    const { user, onDone } = setupCancel();
    const dlg = await openDialog(user);
    await user.click(within(dlg).getByTestId("agency-cancel-pending-confirm"));
    const busy = within(dlg).getByRole("button", { name: "Enviando" });
    expect(busy).toBeDisabled();
    expect(within(dlg).getByRole("button", { name: "Voltar" })).toBeDisabled();
    await user.click(busy);
    expect(invoke).toHaveBeenCalledTimes(1);
    release({ data: { ok: true }, error: null });
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("e: bloco de marca desativada envia o brand id da linha", async () => {
    removedData = [{
      id: "brand-selmi",
      brand_name: "Selmi",
      website: "",
      sector: "",
      plano: "presenca",
      removed_at: "2026-11-02T10:00:00+00:00",
      score: null,
      vitrineTerms: 0,
      pendente: { plano: "presenca", invoiceUrl: "https://i/x", diferenca: 447.3, paymentId: "pay_1" },
    }];
    invoke.mockResolvedValue({ data: { ok: true, mode: "cancelled" }, error: null });
    const user = userEvent.setup();
    render(<QueryClientProvider client={new QueryClient()}><AgencyRemovedBrands /></QueryClientProvider>);
    const block = screen.getByTestId("agency-pending-block");
    await user.click(within(block).getByTestId("agency-cancel-pending"));
    const dlg = await screen.findByRole("dialog");
    await user.click(within(dlg).getByTestId("agency-cancel-pending-confirm"));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "cancel_pending", brand_id: "brand-selmi" } });
  });
});

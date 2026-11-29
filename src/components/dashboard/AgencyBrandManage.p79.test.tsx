import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const invoke = vi.fn();
const toastMock = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => toastMock(...a) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock("@/lib/brand-scope", () => ({ getBrandScope: async () => null, invalidateBrandScope: () => {}, setActiveBrand: () => {} }));

import { AgencyBrandManage } from "./AgencyBrandManage";
import { AgencyNextDueContext } from "./AgencySubscriptionOverview";

const txt = (s: string | null | undefined) => (s ?? "").replace(/\u00a0/g, " ");
function setup(plano: "presenca" | "autoridade", due: string | null, handlers: Record<string, () => unknown> = {}) {
  invoke.mockImplementation(async (_f: string, { body }: { body: Record<string, unknown> }) => {
    const h = handlers[body.action as string];
    if (h) return h();
    return { data: { before: { total: 1341.9, discountPct: 10 }, after: { total: 994, discountPct: 0 } }, error: null };
  });
  const onDone = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AgencyNextDueContext.Provider value={due}>
        <AgencyBrandManage brand={{ id: "b1", name: "Acme", plano }} contractedCount={3} onDone={onDone} />
      </AgencyNextDueContext.Provider>
    </QueryClientProvider>,
  );
  return { onDone, user: userEvent.setup() };
}
const open = async (user: ReturnType<typeof userEvent.setup>, item: string) => {
  await user.click(screen.getByRole("button", { name: /Gerenciar/ }));
  await user.click(await screen.findByRole("menuitem", { name: item }));
  return screen.findByRole("dialog");
};
const summary = (dlg: HTMLElement) => txt(within(dlg).getByTestId("agency-manage-summary").textContent);

beforeEach(() => { invoke.mockReset(); toastMock.mockReset(); });

describe("AgencyBrandManage P79 — remover no fim do ciclo", () => {
  it("com data: corpo, linhas, aviso e botões", async () => {
    const { user } = setup("presenca", "2026-12-20");
    const dlg = await open(user, "Remover da assinatura");
    expect(within(dlg).getByText("Remover a Acme?")).toBeInTheDocument();
    expect(within(dlg).getByText("A Acme continua com acesso até 20/12, que é o fim do ciclo de pagamento que você já pagou. Depois disso ela sai da assinatura.")).toBeInTheDocument();
    await waitFor(() => expect(summary(dlg)).toBe("Mensalidade hojeR$ 1.341,90A partir de 20/12R$ 994"));
    expect(within(dlg).getByText("Nada é devolvido, porque o ciclo já foi pago e a marca segue usando até lá. Se você pagar a próxima mensalidade antes de 20/12, a marca sai no dia do pagamento.")).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Voltar" })).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Remover no fim do ciclo" })).toBeInTheDocument();
  });

  it("sem data: textos alternativos", async () => {
    const { user } = setup("presenca", null);
    const dlg = await open(user, "Remover da assinatura");
    expect(within(dlg).getByText("A Acme continua com acesso até o fim do ciclo de pagamento que você já pagou. Depois disso ela sai da assinatura.")).toBeInTheDocument();
    await waitFor(() => expect(summary(dlg)).toContain("A partir da próxima cobrançaR$ 994"));
    expect(within(dlg).getByText("Nada é devolvido, porque o ciclo já foi pago e a marca segue usando até lá. Se você pagar a próxima mensalidade antes do vencimento, a marca sai no dia do pagamento.")).toBeInTheDocument();
  });

  it("mode scheduled: toast Combinado e onDone SEM removedBrandId", async () => {
    const { user, onDone } = setup("presenca", "2026-12-20", {
      remove_brand: () => ({ data: { ok: true, mode: "scheduled", saidaEm: "2026-12-20", before: { total: 1341.9 }, after: { total: 994 } }, error: null }),
    });
    const dlg = await open(user, "Remover da assinatura");
    const btn = within(dlg).getByRole("button", { name: "Remover no fim do ciclo" });
    await waitFor(() => expect(btn).toBeEnabled());
    await user.click(btn);
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(onDone.mock.calls[0]).toEqual([]);
    expect(toastMock.mock.calls[0][0].title).toBe("Combinado");
    expect(txt(toastMock.mock.calls[0][0].description)).toBe("Acme continua com acesso até 20/12 e depois sai. A mensalidade cai para R$ 994 a partir da próxima cobrança.");
  });

  it("sem mode (imediata): toast imediato e onDone COM removedBrandId", async () => {
    const { user, onDone } = setup("presenca", "2026-12-20", {
      remove_brand: () => ({ data: { ok: true, before: { total: 1341.9 }, after: { total: 994 }, proRata: null }, error: null }),
    });
    const dlg = await open(user, "Remover da assinatura");
    const btn = within(dlg).getByRole("button", { name: "Remover no fim do ciclo" });
    await waitFor(() => expect(btn).toBeEnabled());
    await user.click(btn);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ removedBrandId: "b1" }));
    expect(txt(toastMock.mock.calls[0][0].description)).toBe("Acme saiu agora, porque a mensalidade em aberto ainda não tinha sido paga. Sua mensalidade passou a R$ 994.");
  });
});

describe("AgencyBrandManage P79 — plano menor", () => {
  it("com data: aviso, botão e toast lowered_scheduled", async () => {
    const { user, onDone } = setup("autoridade", "2026-12-20", {
      change_brand_plan: () => ({ data: { ok: true, mode: "lowered_scheduled", plano: "autoridade", planoAgendado: "influencia", efetivoEm: "2026-12-20", after: { total: 994 } }, error: null }),
    });
    const dlg = await open(user, "Trocar plano");
    expect(within(dlg).getByText("Acme segue no plano Autoridade até 20/12, o fim do ciclo de pagamento que você já pagou. Depois passa para Presença. Se você pagar a próxima mensalidade antes de 20/12, a mudança vale no dia do pagamento.")).toBeInTheDocument();
    await user.click(within(dlg).getByRole("combobox", { name: "Novo plano" }));
    await user.click(await screen.findByRole("option", { name: /Influência/ }));
    const btn = within(dlg).getByRole("button", { name: "Mudar no fim do ciclo" });
    await waitFor(() => expect(btn).toBeEnabled());
    await user.click(btn);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(toastMock.mock.calls[0][0].title).toBe("Combinado");
    expect(toastMock.mock.calls[0][0].description).toBe("Acme segue no plano Autoridade até 20/12 e depois passa para Influência. A mensalidade já cai a partir da próxima cobrança.");
  });
});

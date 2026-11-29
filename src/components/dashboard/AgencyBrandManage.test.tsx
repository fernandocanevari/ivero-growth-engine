import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const invoke = vi.fn();
const toastMock = vi.fn();
const scope = { brandId: "b1", isAgency: true };
const setActive = vi.fn();
const invalidate = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => toastMock(...a) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock("@/lib/brand-scope", () => ({
  getBrandScope: async () => ({ ...scope }),
  invalidateBrandScope: () => { invalidate(); scope.brandId = "b2"; },
  setActiveBrand: (...a: unknown[]) => setActive(...a),
}));

import { AgencyBrandManage, healActiveBrandAfterRemoval, MIN_ONE_BRAND_TEXT } from "./AgencyBrandManage";

const FORBIDDEN = /multa|anual|12 meses|pix|boleto/i;
const txt = (s: string | null | undefined) => (s ?? "").replace(/\u00a0/g, " ");
const allToastText = () => toastMock.mock.calls.map((c) => `${c[0].title} ${c[0].description}`).join(" ");

function setup(plano: "presenca" | "influencia" | "autoridade", count = 2, handlers: Record<string, (body: Record<string, unknown>) => unknown> = {}) {
  invoke.mockImplementation(async (_fn: string, { body }: { body: Record<string, unknown> }) => {
    const h = handlers[body.action as string];
    if (h) return h(body);
    if (body.action === "quote") return { data: { before: { total: 994 }, after: { total: body.plano ? 1394 : 497 } }, error: null };
    return { data: { ok: true, mode: "lowered" }, error: null };
  });
  const onDone = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AgencyBrandManage brand={{ id: "b1", name: "Acme", plano }} contractedCount={count} onDone={onDone} />
    </QueryClientProvider>,
  );
  return { onDone, user: userEvent.setup() };
}
const openItem = async (user: ReturnType<typeof userEvent.setup>, item: string) => {
  await user.click(screen.getByRole("button", { name: /Gerenciar/ }));
  await user.click(await screen.findByRole("menuitem", { name: item }));
  return screen.findByRole("dialog");
};

beforeEach(() => {
  invoke.mockReset(); toastMock.mockReset(); setActive.mockReset(); invalidate.mockReset(); scope.brandId = "b1";
});

describe("AgencyBrandManage", () => {
  it("raise: select só com os outros dois planos, quote com plano, resumo do servidor", async () => {
    const { user } = setup("presenca");
    const dlg = await openItem(user, "Trocar plano");
    expect(within(dlg).getByText("Trocar o plano de Acme")).toBeInTheDocument();
    await waitFor(() => expect(txt(within(dlg).getByTestId("agency-manage-summary").textContent)).toContain("R$ 994 → R$ 1.394"));
    expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "quote", brand_id: "b1", plano: "influencia" } });
    await user.click(within(dlg).getByRole("combobox", { name: "Novo plano" }));
    const opts = (await screen.findAllByRole("option")).map((o) => txt(o.textContent));
    expect(opts).toEqual(["Influência · R$ 897", "Autoridade · R$ 1.497"]);
    await user.click(screen.getByRole("option", { name: /Autoridade/ }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "quote", brand_id: "b1", plano: "autoridade" } }));
    expect(within(dlg).getByText(/O plano novo começa assim que o pagamento da parte proporcional for confirmado/)).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Agora não" })).toBeInTheDocument();
  });

  it("confirm desabilitado carregando e com erro de cotação", async () => {
    let release: (v: unknown) => void = () => {};
    const { user } = setup("presenca", 2, { quote: () => new Promise((r) => { release = r; }) });
    const dlg = await openItem(user, "Trocar plano");
    expect(within(dlg).getByText("Calculando…")).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Gerar cobrança" })).toBeDisabled();
    release({ data: null, error: new Error("x") });
    expect(await within(dlg).findByText("Não conseguimos calcular agora. Tente de novo em instantes.")).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Gerar cobrança" })).toBeDisabled();
  });

  it("raise pending_payment: toast exato com Pagar agora; onDone", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const { user, onDone } = setup("presenca", 2, {
      change_brand_plan: () => ({ data: { ok: true, mode: "pending_payment", diferenca: 133.33, dueDate: "2026-12-05", invoiceUrl: "https://pay/x" }, error: null }),
    });
    const dlg = await openItem(user, "Trocar plano");
    const btn = within(dlg).getByRole("button", { name: "Gerar cobrança" });
    await waitFor(() => expect(btn).toBeEnabled());
    await user.click(btn);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const t = toastMock.mock.calls[0][0];
    expect(t.title).toBe("Cobrança gerada");
    expect(txt(t.description)).toBe("Cobrança de R$ 133,33 gerada (parte proporcional até o fim do ciclo). O plano novo começa assim que o pagamento for confirmado, até 05/12.");
    t.action.props.onClick();
    expect(open).toHaveBeenCalledWith("https://pay/x", "_blank", "noopener,noreferrer");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(allToastText()).not.toMatch(FORBIDDEN);
  });

  it("raise included_now: toast exato", async () => {
    const { user, onDone } = setup("presenca", 2, {
      change_brand_plan: () => ({ data: { ok: true, mode: "included_now", nextDueDate: "2026-12-07", plano: "influencia" }, error: null }),
    });
    const dlg = await openItem(user, "Trocar plano");
    const btn = within(dlg).getByRole("button", { name: "Gerar cobrança" });
    await waitFor(() => expect(btn).toBeEnabled());
    await user.click(btn);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(toastMock.mock.calls[0][0]).toMatchObject({ title: "Plano atualizado", description: "Ele já vale e entra na cobrança da próxima mensalidade (dia 07/12)." });
  });

  it("lower: textos, botão 'Trocar para Presença' e toast lowered", async () => {
    const { user, onDone } = setup("autoridade");
    const dlg = await openItem(user, "Trocar plano");
    await user.click(within(dlg).getByRole("combobox", { name: "Novo plano" }));
    await user.click(await screen.findByRole("option", { name: /Presença/ }));
    expect(within(dlg).getByText("Acme segue no plano Autoridade até o fim do ciclo de pagamento que você já pagou. Depois passa para Presença. Se você pagar a próxima mensalidade antes do vencimento, a mudança vale no dia do pagamento.")).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Manter plano" })).toBeInTheDocument();
    const btn = within(dlg).getByRole("button", { name: "Mudar no fim do ciclo" });
    await waitFor(() => expect(btn).toBeEnabled());
    await user.click(btn);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "change_brand_plan", brand_id: "b1", plano: "presenca" } });
    expect(toastMock.mock.calls[0][0]).toMatchObject({ title: "Plano atualizado", description: "A nova mensalidade vale a partir da próxima cobrança." });
  });

  it("remover: quote sem plano, textos, toast, onDone com a marca", async () => {
    const { user, onDone } = setup("presenca", 2, { remove_brand: () => ({ data: { ok: true }, error: null }) });
    const dlg = await openItem(user, "Remover da assinatura");
    expect(within(dlg).getByText("Remover a Acme?")).toBeInTheDocument();
    await waitFor(() => expect(txt(within(dlg).getByTestId("agency-manage-summary").textContent)).toContain("Mensalidade hojeR$ 994A partir da próxima cobrançaR$ 497"));
    expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "quote", brand_id: "b1" } });
    expect(within(dlg).getByText("Nada é devolvido, porque o ciclo já foi pago e a marca segue usando até lá. Se você pagar a próxima mensalidade antes do vencimento, a marca sai no dia do pagamento.")).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Voltar" })).toBeInTheDocument();
    expect(txt(document.body.textContent)).not.toMatch(FORBIDDEN);
    await user.click(within(dlg).getByRole("button", { name: "Remover no fim do ciclo" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ removedBrandId: "b1" }));
    expect(toastMock.mock.calls[0][0]).toMatchObject({ title: "Marca removida", description: "Acme saiu agora, porque a mensalidade em aberto ainda não tinha sido paga. Sua mensalidade passou a R$ 497." });
  });

  it("uma marca só: remover desabilitado com a linha de ajuda e nada enviado", async () => {
    const { user } = setup("presenca", 1);
    await user.click(screen.getByRole("button", { name: /Gerenciar/ }));
    const item = await screen.findByRole("menuitem", { name: "Remover da assinatura" });
    expect(item).toHaveAttribute("data-disabled");
    expect(screen.getByText(MIN_ONE_BRAND_TEXT)).toBeInTheDocument();
    await user.click(item);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("ok:false: toast destrutivo com mensagem do servidor, diálogo aberto, sem duplo envio", async () => {
    let release: (v: unknown) => void = () => {};
    const { user, onDone } = setup("presenca", 2, { change_brand_plan: () => new Promise((r) => { release = r; }) });
    const dlg = await openItem(user, "Trocar plano");
    const btn = within(dlg).getByRole("button", { name: "Gerar cobrança" });
    await waitFor(() => expect(btn).toBeEnabled());
    await user.click(btn);
    const busyBtn = within(dlg).getByRole("button", { name: "Enviando" });
    expect(busyBtn).toBeDisabled();
    await user.click(busyBtn);
    expect(invoke.mock.calls.filter((c) => c[1].body.action === "change_brand_plan")).toHaveLength(1);
    release({ data: { ok: false, reason: "pedido_em_andamento", message: "Já existe um pedido em andamento." }, error: null });
    await waitFor(() => expect(toastMock).toHaveBeenCalled());
    expect(toastMock.mock.calls[0][0]).toMatchObject({ title: "Não foi possível trocar o plano", description: "Já existe um pedido em andamento.", variant: "destructive" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("não-2xx sem corpo legível: fallback de remoção, diálogo aberto", async () => {
    const { user, onDone } = setup("presenca", 2, { remove_brand: () => ({ data: null, error: new Error("Edge Function returned a non-2xx status code") }) });
    const dlg = await openItem(user, "Remover da assinatura");
    const btn = within(dlg).getByRole("button", { name: "Remover no fim do ciclo" });
    await waitFor(() => expect(btn).toBeEnabled());
    await user.click(btn);
    await waitFor(() => expect(toastMock).toHaveBeenCalled());
    expect(toastMock.mock.calls[0][0]).toMatchObject({ title: "Não foi possível remover a marca", description: "Não foi possível remover a marca agora. Tente de novo em instantes.", variant: "destructive" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
    expect(allToastText()).not.toMatch(FORBIDDEN);
  });
});

describe("healActiveBrandAfterRemoval", () => {
  it("marca ativa removida → aponta para a primeira restante", async () => {
    expect(await healActiveBrandAfterRemoval("u1", "b1")).toBe("b2");
    expect(invalidate).toHaveBeenCalled();
    expect(setActive).toHaveBeenCalledWith("u1", "b2");
  });
  it("outra marca removida → nada muda", async () => {
    expect(await healActiveBrandAfterRemoval("u1", "b9")).toBeNull();
    expect(setActive).not.toHaveBeenCalled();
  });
});

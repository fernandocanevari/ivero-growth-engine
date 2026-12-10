import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const invoke = vi.fn();
const toastMock = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => toastMock(...a) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock("@/lib/brand-scope", () => ({ getBrandScope: async () => null, invalidateBrandScope: vi.fn(), setActiveBrand: vi.fn() }));

import { AgencyBrandManage } from "./AgencyBrandManage";

type Reply = { data: unknown; error: Error | null };
const txt = (s: string | null | undefined) => (s ?? "").replace(/\u00a0/g, " ");
const oldParagraph = "Ao confirmar, geramos a cobrança proporcional aos dias que faltam do ciclo. A marca volta assim que o pagamento for confirmado.";
const raiseParagraph = "O plano novo começa assim que o pagamento da parte proporcional for confirmado. Vamos gerar essa cobrança agora, com o link para pagar.";
const nextCycleParagraph = "A mensalidade nova começa a valer na próxima cobrança.";
const chargeA = { kind: "charge", value: 1162.98, daysLeft: 78, referenceDue: "2027-02-26" };
const quoteReply = (extra: Record<string, unknown> = {}): Reply => ({
  data: { before: { total: 994, discountPct: 0 }, current: { total: 994, discountPct: 0 }, after: { total: 1341.9, discountPct: 0 }, ...extra },
  error: null,
});
const immediateReply = (daysLeft: number): Reply => quoteReply({ charge: { kind: "immediate", daysLeft, referenceDue: "2026-12-12" } });

function setup(reactivate = true, plano: "presenca" | "autoridade" = "presenca") {
  const queryClient = new QueryClient();
  const onDone = vi.fn();
  render(<QueryClientProvider client={queryClient}><AgencyBrandManage brand={{ id: "b1", name: "Acme", plano }} contractedCount={2} onDone={onDone} reactivate={reactivate} /></QueryClientProvider>);
  return { queryClient, onDone, user: userEvent.setup() };
}

async function open(user: ReturnType<typeof userEvent.setup>, reactivate = true) {
  if (reactivate) await user.click(screen.getByRole("button", { name: "Reativar marca" }));
  else {
    await user.click(screen.getByRole("button", { name: /Gerenciar/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Trocar plano" }));
  }
  return screen.findByRole("dialog");
}

beforeEach(() => { invoke.mockReset(); toastMock.mockReset(); });

describe("P149 immediate reactivation or plan raise without extra charge", () => {
  it.each([
    { daysLeft: 2, expected: "Faltam só 2 dias para a próxima mensalidade, então a Acme volta agora, sem cobrança extra." },
    { daysLeft: 1, expected: "Falta só 1 dia para a próxima mensalidade, então a Acme volta agora, sem cobrança extra." },
    { daysLeft: 0, expected: "A próxima mensalidade vence hoje, então a Acme volta agora, sem cobrança extra." },
  ])("a. Reactivate with $daysLeft day(s): immediate text, paragraph, button and unchanged summary", async ({ daysLeft, expected }) => {
    invoke.mockResolvedValue(immediateReply(daysLeft));
    const { user } = setup();
    const dlg = await open(user);
    const line = await within(dlg).findByTestId("agency-immediate-today");
    expect(txt(line.textContent)).toBe(expected);
    expect(within(dlg).getByRole("button", { name: "Reativar agora" })).toBeEnabled();
    expect(within(dlg).getByText(nextCycleParagraph)).toBeInTheDocument();
    expect(within(dlg).queryByText(oldParagraph)).toBeNull();
    expect(within(dlg).queryByTestId("agency-charge-today")).toBeNull();
    const summary = within(dlg).getByTestId("agency-manage-summary");
    expect(txt(summary.textContent)).toBe("Mensalidade atualR$ 994A partir da próxima cobrança, com a AcmeR$ 1.341,90");
    expect(summary.contains(line)).toBe(false);
    expect(summary.nextElementSibling).toBe(line);
  });

  it("b. Raise with 2 days left: Influência starts now with no extra charge", async () => {
    invoke.mockResolvedValue(immediateReply(2));
    const { user } = setup(false);
    const dlg = await open(user, false);
    const line = await within(dlg).findByTestId("agency-immediate-today");
    expect(txt(line.textContent)).toBe("Faltam só 2 dias para a próxima mensalidade, então o plano Influência vale agora, sem cobrança extra.");
    expect(within(dlg).getByRole("button", { name: "Trocar plano agora" })).toBeEnabled();
    expect(within(dlg).getByText(nextCycleParagraph)).toBeInTheDocument();
    expect(within(dlg).queryByText(raiseParagraph)).toBeNull();
    expect(within(dlg).queryByTestId("agency-charge-today")).toBeNull();
    const summary = within(dlg).getByTestId("agency-manage-summary");
    expect(txt(summary.textContent)).toBe("Mensalidade atualR$ 994A partir da próxima cobrançaR$ 1.341,90");
    expect(summary.contains(line)).toBe(false);
    expect(summary.nextElementSibling).toBe(line);
  });

  it("b. Lowering ignores immediate with 2 days left and keeps Mudar no fim do ciclo", async () => {
    invoke.mockResolvedValue(immediateReply(2));
    const { user } = setup(false, "autoridade");
    const dlg = await open(user, false);
    await waitFor(() => expect(within(dlg).getByRole("button", { name: "Mudar no fim do ciclo" })).toBeEnabled());
    expect(within(dlg).queryByTestId("agency-immediate-today")).toBeNull();
    expect(within(dlg).queryByTestId("agency-charge-today")).toBeNull();
    expect(within(dlg).queryByText(nextCycleParagraph)).toBeNull();
    expect(within(dlg).getByText("Acme segue no plano Autoridade até o fim do ciclo que você já pagou. Depois passa para Presença. Se você pagar a próxima mensalidade antes, a mudança vale no dia do pagamento.")).toBeInTheDocument();
  });

  it.each([true, false])("c. Plan switch (reactivate=%s): hide 2-day immediate while pending, then show R$ 1.162,98 charge", async (reactivate) => {
    let release: (reply: Reply) => void = () => {};
    const pendingPlan = reactivate ? "influencia" : "autoridade";
    invoke.mockImplementation(async (_fn: string, { body }: { body: Record<string, unknown> }) => {
      if (body.plano === pendingPlan) return new Promise<Reply>((resolve) => { release = resolve; });
      return immediateReply(2);
    });
    const { user } = setup(reactivate);
    const dlg = await open(user, reactivate);
    await within(dlg).findByTestId("agency-immediate-today");
    await user.click(within(dlg).getByRole("combobox", { name: reactivate ? "Plano" : "Novo plano" }));
    await user.click(await screen.findByRole("option", { name: reactivate ? /Influência/ : /Autoridade/ }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "quote", brand_id: "b1", plano: pendingPlan } }));
    expect(within(dlg).queryByTestId("agency-immediate-today")).toBeNull();
    expect(within(dlg).queryByTestId("agency-charge-today")).toBeNull();
    expect(within(dlg).getByRole("button", { name: reactivate ? "Reativar e pagar" : "Gerar cobrança" })).toBeDisabled();
    expect(within(dlg).getByText(reactivate ? oldParagraph : raiseParagraph)).toBeInTheDocument();
    await act(async () => { release(quoteReply({ charge: chargeA })); });
    await waitFor(() => expect(within(dlg).getByRole("button", { name: reactivate ? "Reativar e pagar R$ 1.162,98" : "Gerar cobrança de R$ 1.162,98" })).toBeEnabled());
    expect(within(dlg).getByTestId("agency-charge-today")).toBeInTheDocument();
    expect(within(dlg).queryByTestId("agency-immediate-today")).toBeNull();
  });

  it.each([-1, 1.5, "2", undefined])("d. Malformed immediate daysLeft=%s keeps original reactivation text and button", async (daysLeft) => {
    invoke.mockResolvedValue(quoteReply({ charge: { kind: "immediate", ...(daysLeft === undefined ? {} : { daysLeft }), referenceDue: "2026-12-12" } }));
    const { user } = setup();
    const dlg = await open(user);
    await waitFor(() => expect(within(dlg).getByRole("button", { name: "Reativar e pagar" })).toBeEnabled());
    expect(within(dlg).queryByTestId("agency-immediate-today")).toBeNull();
    expect(within(dlg).queryByTestId("agency-charge-today")).toBeNull();
    expect(within(dlg).getByText(oldParagraph)).toBeInTheDocument();
    expect(within(dlg).queryByText(nextCycleParagraph)).toBeNull();
  });

  it.each([true, false])("e. Immediate confirmation preserves request body and onDone (reactivate=%s)", async (reactivate) => {
    invoke.mockImplementation(async (_fn: string, { body }: { body: Record<string, unknown> }) => body.action === "quote"
      ? immediateReply(2)
      : { data: { ok: true, mode: "included_now", nextDueDate: "2026-12-12" }, error: null });
    const { user, onDone } = setup(reactivate);
    const dlg = await open(user, reactivate);
    const button = await within(dlg).findByRole("button", { name: reactivate ? "Reativar agora" : "Trocar plano agora" });
    await user.click(button);
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: reactivate ? "add_brand" : "change_brand_plan", brand_id: "b1", plano: reactivate ? "presenca" : "influencia" } });
    expect(invoke.mock.calls.filter((c) => c[1].body.action !== "quote")).toHaveLength(1);
    expect(toastMock.mock.calls[0][0].title).toBe(reactivate ? "Marca reativada" : "Plano atualizado");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

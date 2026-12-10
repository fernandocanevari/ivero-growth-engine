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
const chargeA = { kind: "charge", value: 1162.98, daysLeft: 78, referenceDue: "2027-02-26" };
const oldParagraph = "Ao confirmar, geramos a cobrança proporcional aos dias que faltam do ciclo. A marca volta assim que o pagamento for confirmado.";
const raiseParagraph = "O plano novo começa assim que o pagamento da parte proporcional for confirmado. Vamos gerar essa cobrança agora, com o link para pagar.";
const quoteReply = (extra: Record<string, unknown> = {}): Reply => ({
  data: { before: { total: 994, discountPct: 0 }, current: { total: 994, discountPct: 0 }, after: { total: 1341.9, discountPct: 0 }, ...extra },
  error: null,
});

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

describe("P148 proportional amount before confirmation", () => {
  it("a. Reactivate: R$ 1.162,98 for 78 days until 26/02, summary unchanged", async () => {
    invoke.mockResolvedValue(quoteReply({ charge: chargeA }));
    const { user } = setup();
    const dlg = await open(user);
    const line = await within(dlg).findByTestId("agency-charge-today");
    expect(txt(line.textContent)).toBe("Hoje você paga só a parte proporcional: R$ 1.162,98, referente aos 78 dias até 26/02. A partir daí, a mensalidade já vem com a Acme.");
    expect(within(dlg).getByRole("button", { name: "Reativar e pagar R$ 1.162,98" })).toBeEnabled();
    expect(within(dlg).queryByText(oldParagraph)).toBeNull();
    expect(within(dlg).getByText("A marca volta assim que o pagamento for confirmado.")).toBeInTheDocument();
    const summary = within(dlg).getByTestId("agency-manage-summary");
    expect(txt(summary.textContent)).toBe("Mensalidade atualR$ 994A partir da próxima cobrança, com a AcmeR$ 1.341,90");
    expect(summary.contains(line)).toBe(false);
    expect(summary.nextElementSibling).toBe(line);
    expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "quote", brand_id: "b1", plano: "presenca" } });
  });

  it.each([
    ["null", { charge: null }],
    ["immediate", { charge: { kind: "immediate", daysLeft: 1, referenceDue: "2027-02-26" } }],
    ["absent", {}],
    ["malformed value abc and daysLeft 0", { charge: { ...chargeA, value: "abc", daysLeft: 0 } }],
    ["numeric string value", { charge: { ...chargeA, value: "1162.98" } }],
    ["zero value", { charge: { ...chargeA, value: 0 } }],
    ["negative value", { charge: { ...chargeA, value: -1 } }],
    ["infinite value", { charge: { ...chargeA, value: Infinity } }],
    ["NaN value", { charge: { ...chargeA, value: NaN } }],
    ["zero days", { charge: { ...chargeA, daysLeft: 0 } }],
    ["fractional days", { charge: { ...chargeA, daysLeft: 1.5 } }],
    ["string days", { charge: { ...chargeA, daysLeft: "78" } }],
    ["non-string referenceDue", { charge: { ...chargeA, referenceDue: null } }],
  ])("b. Reactivate with %s keeps original paragraph and exact button", async (_label, extra) => {
    invoke.mockResolvedValue(quoteReply(extra));
    const { user } = setup();
    const dlg = await open(user);
    await waitFor(() => expect(within(dlg).getByRole("button", { name: "Reativar e pagar" })).toBeEnabled());
    expect(within(dlg).queryByTestId("agency-charge-today")).toBeNull();
    expect(within(dlg).getByText(oldParagraph)).toBeInTheDocument();
  });

  it("c. Raise: R$ 1.162,98 for 78 days with Influência, original paragraph unchanged", async () => {
    invoke.mockResolvedValue(quoteReply({ charge: chargeA }));
    const { user } = setup(false);
    const dlg = await open(user, false);
    const line = await within(dlg).findByTestId("agency-charge-today");
    expect(txt(line.textContent)).toBe("Hoje você paga só a parte proporcional: R$ 1.162,98, referente aos 78 dias até 26/02. A partir daí, a mensalidade já vem com o plano Influência.");
    expect(within(dlg).getByRole("button", { name: "Gerar cobrança de R$ 1.162,98" })).toBeEnabled();
    expect(within(dlg).getByText(raiseParagraph)).toBeInTheDocument();
    const summary = within(dlg).getByTestId("agency-manage-summary");
    expect(txt(summary.textContent)).toBe("Mensalidade atualR$ 994A partir da próxima cobrançaR$ 1.341,90");
    expect(summary.nextElementSibling).toBe(line);
  });

  it("c. Lowering ignores even a R$ 1.162,98 charge and keeps Mudar no fim do ciclo", async () => {
    invoke.mockResolvedValue(quoteReply({ charge: chargeA }));
    const { user } = setup(false, "autoridade");
    const dlg = await open(user, false);
    await waitFor(() => expect(within(dlg).getByRole("button", { name: "Mudar no fim do ciclo" })).toBeEnabled());
    expect(within(dlg).queryByTestId("agency-charge-today")).toBeNull();
    expect(within(dlg).getByText("Acme segue no plano Autoridade até o fim do ciclo que você já pagou. Depois passa para Presença. Se você pagar a próxima mensalidade antes, a mudança vale no dia do pagamento.")).toBeInTheDocument();
  });

  it.each([true, false])("d. Plan switch (reactivate=%s): hide A R$ 1.162,98 pending B, then show B R$ 2.340,50", async (reactivate) => {
    let release: (reply: Reply) => void = () => {};
    const pendingPlan = reactivate ? "influencia" : "autoridade";
    invoke.mockImplementation(async (_fn: string, { body }: { body: Record<string, unknown> }) => {
      if (body.plano === pendingPlan) return new Promise<Reply>((resolve) => { release = resolve; });
      return quoteReply({ charge: chargeA });
    });
    const { user } = setup(reactivate);
    const dlg = await open(user, reactivate);
    await within(dlg).findByTestId("agency-charge-today");
    await user.click(within(dlg).getByRole("combobox", { name: reactivate ? "Plano" : "Novo plano" }));
    await user.click(await screen.findByRole("option", { name: reactivate ? /Influência/ : /Autoridade/ }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "quote", brand_id: "b1", plano: pendingPlan } }));
    expect(within(dlg).queryByTestId("agency-charge-today")).toBeNull();
    expect(within(dlg).getByRole("button", { name: reactivate ? "Reativar e pagar" : "Gerar cobrança" })).toBeDisabled();
    expect(txt(dlg.textContent)).not.toContain("R$ 1.162,98");
    await act(async () => { release(quoteReply({ charge: { ...chargeA, value: 2340.5 } })); });
    await waitFor(() => expect(within(dlg).getByRole("button", { name: reactivate ? "Reativar e pagar R$ 2.340,50" : "Gerar cobrança de R$ 2.340,50" })).toBeEnabled());
    expect(txt(within(dlg).getByTestId("agency-charge-today").textContent)).toContain("R$ 2.340,50");
    expect(txt(dlg.textContent)).not.toContain("R$ 1.162,98");
  });

  it.each([true, false])("e. One day (reactivate=%s): R$ 5, referente a 1 dia até 26/02", async (reactivate) => {
    invoke.mockResolvedValue(quoteReply({ charge: { ...chargeA, value: 5, daysLeft: 1 } }));
    const { user } = setup(reactivate);
    const dlg = await open(user, reactivate);
    const line = await within(dlg).findByTestId("agency-charge-today");
    expect(txt(line.textContent)).toContain("R$ 5, referente a 1 dia até 26/02.");
    expect(txt(line.textContent)).not.toContain("1 dias");
  });

  it.each([true, false])("f. R$ 1.162,98 label preserves confirmation request and onDone (reactivate=%s)", async (reactivate) => {
    invoke.mockImplementation(async (_fn: string, { body }: { body: Record<string, unknown> }) => body.action === "quote"
      ? quoteReply({ charge: chargeA })
      : { data: { ok: true, mode: "pending_payment", diferenca: 1162.98, dueDate: "2027-02-26", invoiceUrl: null }, error: null });
    const { user, onDone } = setup(reactivate);
    const dlg = await open(user, reactivate);
    const button = await within(dlg).findByRole("button", { name: reactivate ? "Reativar e pagar R$ 1.162,98" : "Gerar cobrança de R$ 1.162,98" });
    await user.click(button);
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: reactivate ? "add_brand" : "change_brand_plan", brand_id: "b1", plano: reactivate ? "presenca" : "influencia" } });
    expect(invoke.mock.calls.filter((c) => c[1].body.action !== "quote")).toHaveLength(1);
    expect(toastMock.mock.calls[0][0].title).toBe("Cobrança gerada");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Fetching the same plan hides R$ 1.162,98 while preserving summary and original text", async () => {
    let release: (reply: Reply) => void = () => {};
    let refetching = false;
    // The existing reactivate effect first selects the brand's plan; let both initial quotes resolve.
    invoke.mockImplementation(() => refetching
      ? new Promise<Reply>((resolve) => { release = resolve; })
      : Promise.resolve(quoteReply({ charge: chargeA })));
    const { queryClient, user } = setup();
    const dlg = await open(user);
    await within(dlg).findByTestId("agency-charge-today");
    const summaryText = within(dlg).getByTestId("agency-manage-summary").textContent;
    const initialCalls = invoke.mock.calls.length;
    refetching = true;
    let refetch: Promise<void> = Promise.resolve();
    act(() => { refetch = queryClient.refetchQueries({ queryKey: ["agency-brand-quote", "b1", "reactivate", "presenca"] }); });
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(initialCalls + 1));
    expect(within(dlg).queryByTestId("agency-charge-today")).toBeNull();
    expect(within(dlg).getByRole("button", { name: "Reativar e pagar" })).toBeEnabled();
    expect(within(dlg).getByText(oldParagraph)).toBeInTheDocument();
    expect(within(dlg).getByTestId("agency-manage-summary").textContent).toBe(summaryText);
    await act(async () => { release(quoteReply({ charge: chargeA })); await refetch; });
    expect(await within(dlg).findByTestId("agency-charge-today")).toBeInTheDocument();
  });
});

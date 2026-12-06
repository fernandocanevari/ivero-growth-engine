import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const invoke = vi.fn();
const toastMock = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => toastMock(...a) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock("@/lib/brand-scope", () => ({ getBrandScope: async () => null, invalidateBrandScope: () => {}, setActiveBrand: () => {} }));

import { AgencyBrandManage } from "./AgencyBrandManage";
import { AgencyNextDueContext } from "./AgencySubscriptionOverview";

const Q = { before: { total: 1794, discountPct: 0 }, current: { total: 2061.9, discountPct: 10 }, after: { total: 897, discountPct: 0 } };
const NO_CURRENT = { before: { total: 1794, discountPct: 0 }, after: { total: 897, discountPct: 0 } };
const txt = (s: string | null | undefined) => (s ?? "").replace(/\u00a0/g, " ");
function setup(plano: "presenca" | "autoridade", due: string | null, handlers: Record<string, () => unknown> = {}, quoteData: unknown = Q, reactivate = false) {
  invoke.mockImplementation(async (_f: string, { body }: { body: Record<string, unknown> }) => {
    const h = handlers[body.action as string];
    if (h) return h();
    return { data: quoteData, error: null };
  });
  const onDone = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AgencyNextDueContext.Provider value={due}>
        <AgencyBrandManage brand={{ id: "b1", name: "Acme", plano }} contractedCount={3} onDone={onDone} reactivate={reactivate} />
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

describe("AgencyBrandManage P128 — Mensalidade atual no Remover", () => {
  it("1) Remover mostra current e o valor a partir da saída", async () => {
    const { user } = setup("presenca", "2027-01-26");
    const dlg = await open(user, "Remover da assinatura");
    await waitFor(() => expect(summary(dlg)).toBe("Mensalidade atualR$ 2.061,90A partir de 26/01R$ 897"));
  });
  it("2) sem current cai para before", async () => {
    const { user } = setup("presenca", "2027-01-26", {}, NO_CURRENT);
    const dlg = await open(user, "Remover da assinatura");
    await waitFor(() => expect(summary(dlg)).toBe("Mensalidade atualR$ 1.794A partir de 26/01R$ 897"));
  });
  it("3) Trocar plano mostra Mensalidade atual e o valor a partir da data", async () => {
    const { user } = setup("presenca", "2027-01-26");
    const dlg = await open(user, "Trocar plano");
    await waitFor(() => expect(summary(dlg)).toContain("Mensalidade atualR$ 2.061,90A partir de 26/01R$ "));
  });
  it("4) Reativar segue com Mensalidade hoje e before", async () => {
    const { user } = setup("presenca", "2027-01-26", {}, Q, true);
    await user.click(screen.getByRole("button", { name: "Reativar marca" }));
    const dlg = await screen.findByRole("dialog");
    await waitFor(() => expect(summary(dlg)).toContain("Mensalidade hojeR$ 1.794"));
    expect(summary(dlg)).not.toContain("Mensalidade atual");
  });
});

describe("AgencyBrandManage P132 — aviso de perda de desconto no Remover", () => {
  it("D) Remover avisa a perda do desconto e mantém o resumo", async () => {
    const { user } = setup("presenca", "2027-01-26");
    const dlg = await open(user, "Remover da assinatura");
    const note = await within(dlg).findByTestId("agency-remove-discount-lost");
    expect(txt(note.textContent)).toBe("Um aviso: a partir de 26/01, a agência deixa de ter o desconto de 10% por volume.");
    expect(summary(dlg)).toBe("Mensalidade atualR$ 2.061,90A partir de 26/01R$ 897");
  });
  it("E) sem mudança de desconto ou sem dados de desconto, nada aparece", async () => {
    const same = { before: { total: 2061.9, discountPct: 10 }, current: { total: 2509.2, discountPct: 10 }, after: { total: 2061.9, discountPct: 10 } };
    const a = setup("presenca", "2027-01-26", {}, same);
    let dlg = await open(a.user, "Remover da assinatura");
    await waitFor(() => expect(summary(dlg)).toContain("R$ 2.509,20"));
    expect(within(dlg).queryByTestId("agency-remove-discount-lost")).toBeNull();
    cleanup();
    const b = setup("presenca", "2027-01-26", {}, { before: { total: 1794 }, after: { total: 897 } });
    dlg = await open(b.user, "Remover da assinatura");
    await waitFor(() => expect(summary(dlg)).toContain("R$ 897"));
    expect(within(dlg).queryByTestId("agency-remove-discount-lost")).toBeNull();
  });
  it("F) Trocar plano e Reativar não mostram o aviso", async () => {
    const a = setup("presenca", "2027-01-26");
    const dlg = await open(a.user, "Trocar plano");
    await waitFor(() => expect(summary(dlg)).toContain("Mensalidade atualR$ 2.061,90A partir de 26/01R$ "));
    expect(screen.queryByTestId("agency-remove-discount-lost")).toBeNull();
    cleanup();
    const b = setup("presenca", "2027-01-26", {}, Q, true);
    await b.user.click(screen.getByRole("button", { name: "Reativar marca" }));
    const d2 = await screen.findByRole("dialog");
    await waitFor(() => expect(summary(d2)).toContain("Mensalidade hojeR$ 1.794"));
    expect(screen.queryByTestId("agency-remove-discount-lost")).toBeNull();
  });
});

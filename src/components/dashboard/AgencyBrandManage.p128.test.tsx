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
  it("3) Trocar plano segue com before", async () => {
    const { user } = setup("presenca", "2027-01-26");
    const dlg = await open(user, "Trocar plano");
    await waitFor(() => expect(summary(dlg)).toContain("R$ 1.794 → R$ "));
    expect(summary(dlg)).not.toContain("Mensalidade atual");
  });
  it("4) Reativar segue com Mensalidade hoje e before", async () => {
    const { user } = setup("presenca", "2027-01-26", {}, Q, true);
    await user.click(screen.getByRole("button", { name: "Reativar marca" }));
    const dlg = await screen.findByRole("dialog");
    await waitFor(() => expect(summary(dlg)).toContain("Mensalidade hojeR$ 1.794"));
    expect(summary(dlg)).not.toContain("Mensalidade atual");
  });
});

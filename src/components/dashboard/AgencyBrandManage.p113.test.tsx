import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const invoke = vi.fn();
const toastMock = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => toastMock(...a) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock("@/lib/brand-scope", () => ({ getBrandScope: async () => null, invalidateBrandScope: () => {}, setActiveBrand: () => {} }));

import { AgencyBrandManage } from "./AgencyBrandManage";

function setup(leavingOn?: string | null) {
  invoke.mockResolvedValue({ data: { ok: true, after: { total: 497 } }, error: null });
  const onDone = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AgencyBrandManage brand={{ id: "b1", name: "Acme", plano: "presenca" }} contractedCount={2} onDone={onDone} leavingOn={leavingOn} />
    </QueryClientProvider>,
  );
  return { onDone, user: userEvent.setup() };
}

beforeEach(() => { invoke.mockReset(); toastMock.mockReset(); });

describe("P113 Gerenciar de marca com saída agendada", () => {
  it("mostra a frase e Manter marca, sem Trocar plano/Remover", async () => {
    const { user } = setup("2027-01-26");
    await user.click(screen.getByRole("button", { name: /Gerenciar/ }));
    expect(await screen.findByText("A Acme sai da assinatura em 26/01.")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Manter marca" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Trocar plano" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Remover da assinatura" })).toBeNull();
  });

  it("Manter marca chama keep_brand uma vez", async () => {
    const { user, onDone } = setup("2027-01-26");
    await user.click(screen.getByRole("button", { name: /Gerenciar/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Manter marca" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "keep_brand", brand_id: "b1" } });
  });

  it("sem leavingOn o menu continua igual", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: /Gerenciar/ }));
    expect(await screen.findByRole("menuitem", { name: "Trocar plano" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Remover da assinatura" })).toBeInTheDocument();
  });
});

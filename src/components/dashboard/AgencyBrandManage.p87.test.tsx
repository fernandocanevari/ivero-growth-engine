import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn(async () => ({ data: null, error: null })) } } }));
vi.mock("@/lib/brand-scope", () => ({
  getBrandScope: async () => ({ brandId: "b1", isAgency: true }),
  invalidateBrandScope: vi.fn(),
  setActiveBrand: vi.fn(),
}));

import { AgencyBrandManage } from "./AgencyBrandManage";

describe("P87 remove item focus colour", () => {
  it("Remover has soft red focus bg; Trocar plano keeps default", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AgencyBrandManage brand={{ id: "b1", name: "Acme", plano: "presenca" }} contractedCount={2} onDone={vi.fn()} />
      </QueryClientProvider>,
    );
    await userEvent.setup().click(screen.getByRole("button", { name: /Gerenciar/ }));
    const remove = await screen.findByRole("menuitem", { name: "Remover da assinatura" });
    expect(remove).toHaveClass("focus:bg-destructive/10", "text-destructive");
    expect(screen.getByRole("menuitem", { name: "Trocar plano" })).not.toHaveClass("focus:bg-destructive/10");
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/hooks/useAuthUserId", () => ({ useAuthUserId: () => ({ userId: "u1" }) }));
vi.mock("@/lib/brand-scope", () => ({ invalidateBrandScope: () => {} }));

import { useRemovedAgencyBrands } from "./useRemovedAgencyBrands";

const wrap = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
};

describe("P81 useRemovedAgencyBrands via rpc", () => {
  beforeEach(() => rpc.mockReset());

  it("maps two rows, one with a pending payment", async () => {
    rpc.mockResolvedValue({ error: null, data: [
      { brand_id: "b1", brand_name: "Alfa", website: "alfa.com", sector: "Varejo", plano: "influencia", removed_at: "2026-11-20T10:00:00Z",
        upgrade_pendente_plano: "influencia", upgrade_pendente_diferenca: "123.45", upgrade_pendente_payment_id: "pay_1", upgrade_pendente_invoice_url: "https://inv/1",
        score: 72, vitrine_terms: 3 },
      { brand_id: "b2", brand_name: "Beta", website: "beta.com", sector: "Saúde", plano: null, removed_at: null,
        upgrade_pendente_plano: null, upgrade_pendente_diferenca: null, upgrade_pendente_payment_id: null, upgrade_pendente_invoice_url: null,
        score: null, vitrine_terms: 0 },
    ] });
    const { result } = renderHook(() => useRemovedAgencyBrands(), { wrapper: wrap() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpc).toHaveBeenCalledWith("list_removed_agency_brands");
    expect(result.current.data).toEqual([
      { id: "b1", brand_name: "Alfa", website: "alfa.com", sector: "Varejo", plano: "influencia", removed_at: "2026-11-20T10:00:00Z",
        score: 72, vitrineTerms: 3, pendente: { plano: "influencia", invoiceUrl: "https://inv/1", diferenca: 123.45, paymentId: "pay_1" } },
      { id: "b2", brand_name: "Beta", website: "beta.com", sector: "Saúde", plano: null, removed_at: null,
        score: null, vitrineTerms: 0, pendente: null },
    ]);
  });

  it("rpc error puts the query in error state", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    const { result } = renderHook(() => useRemovedAgencyBrands(), { wrapper: wrap() });
    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

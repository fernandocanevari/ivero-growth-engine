import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const navigate = vi.fn();
vi.mock("react-router-dom", () => ({ useNavigate: () => navigate }));
vi.mock("@/hooks/useAgencyBrands", () => ({
  useAgencyBrands: () => ({ data: [{ id: "b1", brand_name: "Atacadão", plano: null }], isLoading: false, isError: false }),
  useActiveBrandId: () => "b1",
}));

import { AgencyUnplannedBrandGate } from "./AgencyUnplannedBrandGate";

describe("AgencyUnplannedBrandGate P157", () => {
  beforeEach(() => navigate.mockReset());

  it("awaitingFirstPayment shows the first-payment lock", () => {
    render(<AgencyUnplannedBrandGate awaitingFirstPayment><p>painel</p></AgencyUnplannedBrandGate>);
    expect(screen.getByText("Falta confirmar o primeiro pagamento")).toBeInTheDocument();
    expect(screen.getByText("Assim que o pagamento for confirmado, a gente libera o painel, o diagnóstico e tudo o que a Ivero faz pela sua marca.")).toBeInTheDocument();
    expect(screen.getByTestId("agency-unplanned-choose")).toHaveTextContent("Ver cobrança");
    expect(screen.queryByText("Escolher plano")).toBeNull();
    expect(screen.getByTestId("agency-unplanned-all")).toHaveTextContent("Ver todas as marcas");
    fireEvent.click(screen.getByTestId("agency-unplanned-choose"));
    expect(navigate).toHaveBeenCalledWith("/dashboard/marcas/assinatura");
  });
  it("without the prop keeps the old title and button", () => {
    render(<AgencyUnplannedBrandGate><p>painel</p></AgencyUnplannedBrandGate>);
    expect(screen.getByText("Falta escolher o plano do Atacadão")).toBeInTheDocument();
    expect(screen.getByTestId("agency-unplanned-choose")).toHaveTextContent("Escolher plano");
    expect(screen.queryByText("Falta confirmar o primeiro pagamento")).toBeNull();
  });
});

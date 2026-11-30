import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const navigate = vi.fn();
let brands: Array<Record<string, unknown>> = [];
let activeId: string | null = "b1";
let loading = false;
vi.mock("react-router-dom", () => ({ useNavigate: () => navigate }));
vi.mock("@/hooks/useAgencyBrands", () => ({
  useAgencyBrands: () => ({ data: brands, isLoading: loading, isError: false }),
  useActiveBrandId: () => activeId,
}));

import { AgencyUnplannedBrandGate } from "./AgencyUnplannedBrandGate";

const ui = () => render(<AgencyUnplannedBrandGate><p>painel</p></AgencyUnplannedBrandGate>);

describe("AgencyUnplannedBrandGate (P84)", () => {
  beforeEach(() => {
    navigate.mockReset();
    brands = [{ id: "b1", brand_name: "Atacadão", plano: null }];
    activeId = "b1";
    loading = false;
  });

  it("(a) active brand without plano shows the lock, not children", () => {
    ui();
    expect(screen.getByTestId("agency-unplanned-lock")).toBeInTheDocument();
    expect(screen.getByText("Falta escolher o plano do Atacadão")).toBeInTheDocument();
    expect(screen.getByText("Esta marca ainda não faz parte da assinatura da agência. Escolha um plano para ela e libere o painel, o diagnóstico e tudo o que a Ivero faz pela sua marca.")).toBeInTheDocument();
    expect(screen.getByTestId("agency-unplanned-choose")).toHaveTextContent("Escolher plano");
    expect(screen.getByTestId("agency-unplanned-all")).toHaveTextContent("Ver todas as marcas");
    expect(screen.queryByText("painel")).toBeNull();
  });
  it("(b) brand with plano renders children", () => {
    brands = [{ id: "b1", brand_name: "Atacadão", plano: "presenca" }];
    ui();
    expect(screen.getByText("painel")).toBeInTheDocument();
    expect(screen.queryByTestId("agency-unplanned-lock")).toBeNull();
  });
  it("(c) no active id renders children", () => {
    activeId = null;
    ui();
    expect(screen.getByText("painel")).toBeInTheDocument();
  });
  it("(d) loading shows skeleton only", () => {
    loading = true;
    const { container } = ui();
    expect(container.querySelector(".animate-pulse")).not.toBeNull();
    expect(screen.queryByText("painel")).toBeNull();
    expect(screen.queryByTestId("agency-unplanned-lock")).toBeNull();
  });
  it("(e) brand without name uses the generic title", () => {
    brands = [{ id: "b1", brand_name: "", plano: null }];
    ui();
    expect(screen.getByText("Falta escolher o plano desta marca")).toBeInTheDocument();
  });
  it("(f) buttons navigate", () => {
    ui();
    fireEvent.click(screen.getByTestId("agency-unplanned-choose"));
    expect(navigate).toHaveBeenLastCalledWith("/dashboard/marcas/assinatura");
    fireEvent.click(screen.getByTestId("agency-unplanned-all"));
    expect(navigate).toHaveBeenLastCalledWith("/dashboard/marcas");
  });
});

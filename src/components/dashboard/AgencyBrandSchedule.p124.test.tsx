import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/access-cache", () => ({ invalidateAccessCache: () => {} }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() } } }));

import { AgencyBrandSchedule } from "./AgencyBrandSchedule";

const txt = (s: string | null | undefined) => (s ?? "").replace(/\u00a0/g, " ");
const setup = (p: Partial<Parameters<typeof AgencyBrandSchedule>[0]> = {}) => render(
  <QueryClientProvider client={new QueryClient()}>
    <AgencyBrandSchedule brandId="b1" brandName="ibis" plano="autoridade" {...p} />
  </QueryClientProvider>,
);
const OLD1 = "Até lá a marca continua com você. Já na próxima mensalidade não tem mais.";
const OLD2 = "Se você pagar a próxima mensalidade antes, a marca sai no dia do pagamento.";
const firstP = () => screen.getByTestId("agency-brand-schedule").querySelectorAll("p")[0];

describe("AgencyBrandSchedule P124", () => {
  it("(1) merged text with afterTotal", () => {
    setup({ saidaAgendadaEm: "2027-01-26", afterTotal: { valor: 1794, brandsCount: 2 } });
    expect(txt(firstP().textContent)).toBe("A marca ibis continua com você até 26/01. Depois disso, a mensalidade passa para R$ 1.794, com 2 marcas.");
    expect(screen.queryByText(OLD1)).toBeNull();
    expect(screen.getByText(OLD2)).toBeInTheDocument();
  });
  it("(2) singular", () => {
    setup({ saidaAgendadaEm: "2027-01-26", afterTotal: { valor: 897, brandsCount: 1 } });
    expect(txt(firstP().textContent).endsWith("com 1 marca.")).toBe(true);
  });
  it("(3) without afterTotal: old texts", () => {
    setup({ saidaAgendadaEm: "2027-01-26" });
    expect(screen.getByText(OLD1)).toBeInTheDocument();
    expect(screen.getByText(OLD2)).toBeInTheDocument();
  });
  it("(4) lower plan ignores afterTotal", () => {
    setup({ planoAgendado: "presenca", planoAgendadoEm: "2027-01-26", afterTotal: { valor: 1, brandsCount: 1 } });
    expect(screen.getByText(/^Até lá segue no plano /)).toBeInTheDocument();
  });
  it("(5) visual", () => {
    const { unmount } = setup({ saidaAgendadaEm: "2027-01-26" });
    expect(screen.getByTestId("agency-brand-schedule")).toHaveClass("bg-[#FFF4DC]");
    const pill = screen.getByText("Termina em 26/01");
    expect(pill).toHaveClass("bg-[#FAEEDA]", "text-[#633806]");
    expect(screen.getByRole("button", { name: "Manter marca" })).toHaveClass("bg-[#534AB7]");
    unmount();
    setup({ planoAgendado: "presenca", planoAgendadoEm: "2027-01-26" });
    expect(screen.getByTestId("agency-brand-schedule")).toHaveClass("bg-[#EEF5FD]");
  });
});

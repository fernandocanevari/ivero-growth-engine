/** P103b — retorno da reativação de AGÊNCIA (?retomada=1) em /bem-vindo. Mock copiado de BemVindoPage.resume.test. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const navigateMock = vi.fn();
vi.mock("react-router-dom", () => ({ useNavigate: () => navigateMock }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ isAdmin: false }) }));
let accountType = { isAgency: true, isLoading: false };
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => accountType }));
let subState: Record<string, unknown> = {};
vi.mock("@/hooks/useSubscriptionStatus", () => ({
  useSubscriptionStatus: () => ({ refresh: vi.fn(), isLoading: false, ...subState }),
}));

import { createFromMock, type TableHandler } from "@/test/supabase-query-mock";

let row: Record<string, unknown> | null = null;
const handlers: Record<string, TableHandler> = {
  user_roles: () => ({ data: null, error: null }),
  analysis_history: () => ({ data: [{ id: "a" }], error: null }),
  brand_settings: () => ({ data: { onboarding_completed_at: "2026-01-01" }, error: null }),
  assinaturas: () => ({ data: row, error: null }),
};
const fromMock = createFromMock(handlers);
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: "u1" } } }) },
    from: (t: string) => fromMock(t),
    functions: { invoke: vi.fn().mockResolvedValue({ data: null }) },
  },
}));

class IO { observe() {} unobserve() {} disconnect() {} }
(globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = IO;

import BemVindoPage from "./BemVindoPage";

const ROW = {
  status: "ativo", plano: "presenca", plano_pretendido: "autoridade", ciclo_contratado: "mensal",
  ciclos_pagos: 0, data_vencimento: "2026-12-20T15:00:00+00:00", asaas_subscription_id: "sub_new",
  upgrade_pendente_plano: null, checkout_context: null,
};
const setUrl = (q: string) => window.history.replaceState({}, "", `/bem-vindo${q}`);

beforeEach(() => {
  vi.clearAllMocks();
  fromMock.reset();
  sessionStorage.clear();
  accountType = { isAgency: true, isLoading: false };
  subState = { effectiveStatus: "ativo", plano: "presenca", planoPretendido: "autoridade", dataVencimento: ROW.data_vencimento };
});

describe("BemVindoPage — retomada de agência", () => {
  it("g. agência + retomada: confirmação própria, sem blocos individuais", async () => {
    setUrl("?from=asaas&retomada=1");
    row = ROW;
    render(<BemVindoPage />);
    expect((await screen.findByTestId("agency-confirm-title")).textContent).toBe("Que bom ter você de volta");
    expect(screen.getByTestId("agency-resume-pill").textContent).toBe("Nada foi cobrado hoje");
    expect(screen.getByText("A primeira cobrança é em 20/12. Até lá, tudo segue como está e suas marcas e planos ficam do jeito que você deixou.")).toBeTruthy();
    expect(screen.getByText("Ver minhas marcas")).toBeTruthy();
    expect(screen.getByText("Ver minhas marcas").closest("button")!.className).not.toMatch(/\bpy-6\b|\btext-base\b/);
    expect(screen.getByText("Ver minha assinatura")).toBeTruthy();
    expect(screen.queryByText(/Quer usar o/)).toBeNull();
    expect(screen.queryByText("Sua assinatura voltou")).toBeNull();
    expect(screen.queryByText("Seu plano hoje")).toBeNull();
    expect(screen.queryByTestId("resume-pill")).toBeNull();
    expect(screen.queryByTestId("trial-card-pill")).toBeNull();
  });

  it("h. individual + retomada: bloco individual como antes", async () => {
    accountType = { isAgency: false, isLoading: false };
    setUrl("?from=asaas&retomada=1");
    row = ROW;
    render(<BemVindoPage />);
    expect(await screen.findByText("Sua assinatura voltou")).toBeTruthy();
    expect(screen.getByTestId("resume-pill").textContent).toBe("Nada foi cobrado hoje");
    expect(screen.getByText("Quer usar o Autoridade já?")).toBeTruthy();
    expect(screen.queryByTestId("agency-confirm")).toBeNull();
  });

  it("i. agência sem retomada: variante antiga, sem pílula de retomada", async () => {
    setUrl("?from=asaas");
    row = { ...ROW, ciclos_pagos: 1, plano_pretendido: null };
    render(<BemVindoPage />);
    expect((await screen.findByTestId("agency-confirm-title")).textContent).toBe("Tudo certo por aqui");
    expect(screen.getByText("Pagamento confirmado. Suas marcas já podem começar.")).toBeTruthy();
    expect(screen.queryByTestId("agency-resume-pill")).toBeNull();
  });
});

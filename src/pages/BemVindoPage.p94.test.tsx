/** P94: agência que volta do Asaas não vê a boas-vindas de primeira compra. */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import React from "react";

const navigateMock = vi.fn();
vi.mock("react-router-dom", () => ({ useNavigate: () => navigateMock }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ isAdmin: false }) }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({
  useSubscriptionStatus: () => ({ refresh: vi.fn(), isLoading: false, effectiveStatus: "ativo", plano: "presenca" }),
}));
let accountType = { isAgency: true, isLoading: false };
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => accountType }));

import { createFromMock, type TableHandler } from "@/test/supabase-query-mock";

let brandRow: Record<string, unknown> | null = null;
let row: Record<string, unknown> = {};
const handlers: Record<string, TableHandler> = {
  user_roles: () => ({ data: null, error: null }),
  analysis_history: () => ({ data: [], error: null }),
  brand_settings: () => ({ data: brandRow, error: null }),
  assinaturas: () => ({ data: row, error: null }),
};
const fromMock = createFromMock(handlers);
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: "u1" } } }) },
    from: (t: string) => fromMock(t),
    functions: { invoke: vi.fn().mockResolvedValue({ data: { reconciled: false } }) },
  },
}));

class IO { observe() {} unobserve() {} disconnect() {} }
(globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = IO;

import BemVindoPage from "./BemVindoPage";

const mk = (status: string, anterior: string | null, trial_ends_at: string | null = null) => ({
  status, asaas_subscription_id: "sub_1", plano: "presenca", plano_pretendido: null, data_vencimento: null,
  ciclos_pagos: 0, trial_ends_at, asaas_subscription_id_anterior: anterior,
});
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const OLD = ["Parabéns", "primeiro passo", "Iniciar meu diagnóstico agora", "Sua jornada começa aqui"];

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  fromMock.reset();
  sessionStorage.clear();
  brandRow = null;
  accountType = { isAgency: true, isLoading: false };
  window.history.replaceState({}, "", "/bem-vindo?from=asaas");
});
afterEach(() => { vi.useRealTimers(); });

describe("BemVindoPage — agência (P94)", () => {
  it("(a) reativada: volta + botões das marcas e da assinatura", async () => {
    row = mk("ativo", "sub_old");
    render(<BemVindoPage />);
    await flush(); await flush(100);
    expect(screen.getByTestId("agency-confirm-title").textContent).toBe("Que bom ter você de volta");
    expect(screen.getByText("Sua assinatura voltou. Suas marcas e planos estão do jeito que você deixou.")).toBeTruthy();
    for (const t of OLD) expect(screen.queryByText(new RegExp(t))).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ver minhas marcas" }));
    expect(navigateMock).toHaveBeenCalledWith("/dashboard/marcas");
    fireEvent.click(screen.getByRole("button", { name: "Ver minha assinatura" }));
    expect(navigateMock).toHaveBeenCalledWith("/dashboard/marcas/assinatura");
  });
  it("(b) trial: Tudo certo + pill + data da primeira cobrança", async () => {
    row = mk("trial", null, "2026-12-03T15:00:00.000Z");
    render(<BemVindoPage />);
    await flush(); await flush(100);
    expect(screen.getByTestId("agency-confirm-title").textContent).toBe("Tudo certo por aqui");
    expect(screen.getByTestId("trial-card-pill").textContent).toContain("Nada foi cobrado hoje");
    expect(screen.getByText("A primeira cobrança é em 03/12, quando o seu teste termina. Até lá, tudo segue como está.")).toBeTruthy();
    expect(screen.queryByText(/Parabéns/)).toBeNull();
  });
  it("(c) primeira ativação paga", async () => {
    row = mk("ativo", null);
    render(<BemVindoPage />);
    await flush(); await flush(100);
    expect(screen.getByTestId("agency-confirm-title").textContent).toBe("Tudo certo por aqui");
    expect(screen.getByText("Pagamento confirmado. Suas marcas já podem começar.")).toBeTruthy();
  });
  it("(d) individual: página de primeira compra e confirmação enxuta inalteradas", async () => {
    accountType = { isAgency: false, isLoading: false };
    row = mk("ativo", "sub_old");
    const { unmount } = render(<BemVindoPage />);
    await flush(); await flush(100);
    expect(screen.getByText(/Parabéns! Sua marca acaba de dar o primeiro passo/)).toBeTruthy();
    expect(screen.queryByTestId("agency-confirm")).toBeNull();
    unmount();
    brandRow = { onboarding_completed_at: "2026-01-01" };
    render(<BemVindoPage />);
    await flush(); await flush(100);
    expect(screen.getByText("Pagamento confirmado")).toBeTruthy();
    expect(screen.queryByTestId("agency-confirm")).toBeNull();
  });
  it("(e) tipo de conta carregando: só o aviso de carregamento", async () => {
    accountType = { isAgency: false, isLoading: true };
    row = mk("ativo", "sub_old");
    render(<BemVindoPage />);
    await flush(); await flush(100);
    expect(screen.getByText("Confirmando seu cartão…")).toBeTruthy();
    expect(screen.queryByTestId("agency-confirm")).toBeNull();
    expect(screen.queryByText(/Parabéns/)).toBeNull();
  });
});

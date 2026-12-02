/** P97: BemVindo só confirma cartão quando a assinatura Asaas está vinculada. */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import React from "react";

const navigateMock = vi.fn();
vi.mock("react-router-dom", () => ({ useNavigate: () => navigateMock }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ isAdmin: false }) }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({
  useSubscriptionStatus: () => ({ refresh: vi.fn(), isLoading: false, effectiveStatus: "ativo", plano: "presenca" }),
}));
let accountType = { isAgency: false, isLoading: false };
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => accountType }));

import { createFromMock, type TableHandler } from "@/test/supabase-query-mock";

type R = { data: Record<string, unknown> | null; error: unknown };
let rows: R[] = [];
let assinaturaCalls = 0;
const handlers: Record<string, TableHandler> = {
  user_roles: () => ({ data: null, error: null }),
  analysis_history: () => ({ data: [{ id: "a" }], error: null }),
  brand_settings: () => ({ data: { onboarding_completed_at: "2026-01-01" }, error: null }),
  assinaturas: () => {
    assinaturaCalls++;
    return (rows.length > 1 ? rows.shift()! : rows[0]) as never;
  },
};
const fromMock = createFromMock(handlers);
const invokeMock = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: "u1" } } }) },
    from: (t: string) => fromMock(t),
    functions: { invoke: (...a: unknown[]) => invokeMock(...a) },
  },
}));

class IO { observe() {} unobserve() {} disconnect() {} }
(globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = IO;

import BemVindoPage from "./BemVindoPage";

const mk = (status: string, id: string | null, trial_ends_at: string | null = "2026-12-09T15:00:00.000Z"): R => ({
  data: { status, asaas_subscription_id: id, plano: "presenca", plano_pretendido: null, data_vencimento: null,
    ciclos_pagos: 0, trial_ends_at, asaas_subscription_id_anterior: null },
  error: null,
});
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const CONFIRMING = /Confirmando seu cartão…/;
const expectNoConfirmation = () => {
  expect(screen.queryByText(/Tudo certo por aqui/)).toBeNull();
  expect(screen.queryByText("Cartão cadastrado")).toBeNull();
  expect(screen.queryByText(/Nada foi cobrado hoje/)).toBeNull();
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  fromMock.reset();
  sessionStorage.clear();
  assinaturaCalls = 0;
  accountType = { isAgency: false, isLoading: false };
  invokeMock.mockResolvedValue({ data: { reconciled: false } });
  window.history.replaceState({}, "", "/bem-vindo?from=asaas");
});
afterEach(() => { vi.useRealTimers(); });

describe("BemVindoPage — P97 trial só confirma com assinatura vinculada", () => {
  it("(a) trial sem id não libera e chama reconcile na 5ª tentativa", async () => {
    rows = [mk("trial", null)];
    render(<BemVindoPage />);
    await flush();
    expect(screen.getByText(CONFIRMING)).toBeTruthy();
    expectNoConfirmation();
    await flush(3 * 3000);
    expect(invokeMock).not.toHaveBeenCalled();
    expect(screen.getByText(CONFIRMING)).toBeTruthy();
    expectNoConfirmation();
    await flush(3000);
    expect(invokeMock).toHaveBeenCalledWith("reconcile-asaas");
    expect(screen.getByText(CONFIRMING)).toBeTruthy();
    expectNoConfirmation();
  });
  it("(b) agência trial com id libera com data", async () => {
    accountType = { isAgency: true, isLoading: false };
    rows = [mk("trial", "sub_1")];
    render(<BemVindoPage />);
    await flush(); await flush(100);
    expect(screen.getByText(/Tudo certo por aqui/)).toBeTruthy();
    expect(screen.getByTestId("trial-card-pill").textContent).toContain("Nada foi cobrado hoje");
    expect(screen.getByText(/A primeira cobrança é em 09\/12/)).toBeTruthy();
  });
  it("(c) individual trial com id: Cartão cadastrado + pill + frase", async () => {
    rows = [mk("trial", "sub_1")];
    render(<BemVindoPage />);
    await flush(); await flush(100);
    expect(screen.getByText("Cartão cadastrado")).toBeTruthy();
    expect(screen.getByTestId("trial-card-pill").textContent).toContain("Nada foi cobrado hoje");
    expect(screen.getByTestId("trial-card-sentence").textContent).toContain("09/12");
  });
  it("(d) ativo libera com e sem id", async () => {
    for (const id of ["sub_1", null]) {
      rows = [mk("ativo", id)];
      const { unmount } = render(<BemVindoPage />);
      await flush(); await flush(100);
      expect(screen.getByText(/Pagamento confirmado/)).toBeTruthy();
      unmount();
    }
  });
  it("(e) trial sem id em todas as tentativas termina em processamento", async () => {
    rows = [mk("trial", null)];
    render(<BemVindoPage />);
    await flush(); await flush(5 * 60 * 1000);
    expect(screen.getByText(/Pagamento em processamento/)).toBeTruthy();
    expectNoConfirmation();
  });
  it("(f) reconciled + releitura trial com id (agência) mostra confirmação de trial", async () => {
    accountType = { isAgency: true, isLoading: false };
    invokeMock.mockResolvedValue({ data: { reconciled: true } });
    rows = [mk("trial", null), mk("trial", null), mk("trial", null), mk("trial", null), mk("trial", null), mk("trial", "sub_1")];
    render(<BemVindoPage />);
    await flush(); await flush(4 * 3000);
    expect(screen.getByText(/Tudo certo por aqui/)).toBeTruthy();
    expect(screen.getByTestId("trial-card-pill").textContent).toContain("Nada foi cobrado hoje");
    expect(screen.queryByText("Pagamento confirmado. Suas marcas já podem começar.")).toBeNull();
    expect(assinaturaCalls).toBe(6);
  });
  it("(g) reconciled + releitura ainda trial sem id continua confirmando", async () => {
    invokeMock.mockResolvedValue({ data: { reconciled: true } });
    rows = [mk("trial", null)];
    render(<BemVindoPage />);
    await flush(); await flush(4 * 3000);
    expect(assinaturaCalls).toBe(6);
    expect(screen.getByText(CONFIRMING)).toBeTruthy();
    expectNoConfirmation();
  });
  it("(h) reconciled + releitura com erro libera como antes", async () => {
    invokeMock.mockResolvedValue({ data: { reconciled: true } });
    rows = [mk("trial", null), mk("trial", null), mk("trial", null), mk("trial", null), mk("trial", null), { data: null, error: { message: "x" } }];
    render(<BemVindoPage />);
    await flush(); await flush(4 * 3000);
    expect(screen.getByText(/Pagamento confirmado/)).toBeTruthy();
    expectNoConfirmation();
  });
  it("(i) reconciled com linha cancelado: sem leitura extra", async () => {
    invokeMock.mockResolvedValue({ data: { reconciled: true } });
    rows = [mk("cancelado", "sub_1")];
    render(<BemVindoPage />);
    await flush(); await flush(4 * 3000);
    expect(assinaturaCalls).toBe(5);
    expect(screen.getByText(/Pagamento confirmado/)).toBeTruthy();
  });
  it("(j) retomada=1 continua esperando ativo (trial com id não libera)", async () => {
    window.history.replaceState({}, "", "/bem-vindo?from=asaas&tipo=upgrade&retomada=1");
    rows = [mk("trial", "sub_1")];
    render(<BemVindoPage />);
    await flush(); await flush(3000);
    expectNoConfirmation();
    expect(screen.queryByText(/Pagamento confirmado/)).toBeNull();
  });
});

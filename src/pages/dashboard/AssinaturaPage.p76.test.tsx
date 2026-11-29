/** P76 — polimento visual da tela individual. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import React from "react";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: vi.fn(async () => ({ data: null, error: null })) } },
}));
vi.mock("react-router-dom", () => ({
  Navigate: () => null,
  useSearchParams: () => [new URLSearchParams("")],
}));
vi.mock("framer-motion", () => ({
  motion: { div: ({ initial: _i, animate: _a, transition: _t, ...p }: Record<string, unknown>) => <div {...(p as React.ComponentProps<"div">)} /> },
}));
vi.mock("@/hooks/useAccountType", () => ({
  useAccountType: () => ({ isAgency: false, isLoading: false }),
}));
const refresh = vi.fn(async () => {});
const BASE = {
  plano: "presenca", status: "cancelado", canceladoAcessoAte: "2026-12-03T02:59:59.999Z",
  dataVencimento: "2026-12-03T02:59:59.999Z", trialEndsAt: null,
  effectiveStatus: "cancelado", isLoading: false, refresh,
  cicloContratado: "anual", ciclosPagos: 1, compromissoMeses: 12,
  carenciaAte: null, isPaid: true, multaPendente: null as null | { valor: number; ciclos: number },
};
let STATUS: typeof BASE = { ...BASE };
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => STATUS }));
const BILLING = { invoices: [], next: null, overdue: null, isLoading: false, reload: vi.fn(async () => {}) };
vi.mock("@/hooks/useBillingInvoices", () => ({
  useBillingInvoices: () => BILLING,
  INVOICE_STATUS_LABEL: { CONFIRMED: "Pago", PENDING: "Aguardando pagamento", OVERDUE: "Vencida" },
}));
vi.mock("@/hooks/useUpgradeEntry", () => ({ useUpgradeEntry: () => ({ openUpgrade: vi.fn() }) }));
vi.mock("@/components/dashboard/UpgradeModal", () => ({ UpgradeModal: () => null }));
vi.mock("@/lib/analytics", () => ({ track: () => {} }));
vi.mock("@/lib/reconcile-pending", () => ({ reconcilePendingPayment: async () => null }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));

import AssinaturaPage from "./AssinaturaPage";

const text = () => (document.body.textContent ?? "").replace(/\u00a0/g, " ");
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;
import { supabase } from "@/integrations/supabase/client";
import { billingStatusPillClass } from "@/components/dashboard/agency-billing-theme";

const ATIVO = { ...BASE, status: "ativo", effectiveStatus: "ativo", cicloContratado: "mensal", canceladoAcessoAte: null as unknown as string };
const scheduled = { id: "subscription:s", dueDate: "2099-12-10", value: 497, status: "PENDING", invoiceUrl: null, receiptUrl: null, billingType: "CREDIT_CARD", kind: "monthly", scheduled: true };
const inv = (id: string, status: string) => ({ ...scheduled, id, status, dueDate: "2026-11-10", scheduled: undefined, invoiceUrl: "https://x/" + id });
const card = (name: string) => {
  const h = name === "Próxima cobrança" ? screen.getByText("Próxima Cobrança", { exact: true }) : screen.getByRole("heading", { name });
  const c = h.closest(".p-6") as HTMLElement | null;
  if (!c) throw new Error("no card " + name);
  return c;
};

beforeEach(() => {
  STATUS = { ...ATIVO } as typeof BASE;
  BILLING.next = scheduled; (BILLING as { invoices: unknown[] }).invoices = [inv("p1", "CONFIRMED")];
  vi.clearAllMocks();
});

describe("AssinaturaPage P76 visual", () => {
  it("1. Próxima cobrança: textos, pílulas e acento rosa", () => {
    render(<AssinaturaPage />);
    const c = card("Próxima cobrança");
    const w = within(c);
    expect(w.getByText("R$ 497")).toBeTruthy();
    expect(w.getByText("Vencimento em 10/12/2099")).toBeTruthy();
    expect(w.getByText("Agendada para 10/12").className).toContain("bg-[#FAEEDA]");
    expect(w.getByText("Cartão de crédito").className).toContain("bg-[#E1F5EE]");
    expect(c.className).toContain("p-6");
    expect(c.className).toContain("border-t-[#D4537E]");
  });

  it("2. Plano atual: acento roxo, sem gradiente", () => {
    render(<AssinaturaPage />);
    const c = card("Plano Presença");
    expect(c.className).toContain("border-t-[#534AB7]");
    expect(c.className).not.toContain("bg-gradient-to-br");
    expect(screen.getByRole("heading", { name: "Plano Presença" }).textContent).toBe("Plano Presença");
  });

  it("3. Atualizar cartão teal e mesma chamada", () => {
    render(<AssinaturaPage />);
    const c = card("Forma de pagamento");
    expect(c.className).toContain("p-6");
    const btn = within(c).getByRole("button", { name: /Atualizar cartão/ });
    expect(btn.className).toContain("bg-[#0F6E56]");
    fireEvent.click(btn);
    const calls = (supabase.functions.invoke as ReturnType<typeof vi.fn>).mock.calls.filter((x) => x[0] === "manage-subscription" && (x[1] as { body: { action: string } }).body.action === "update_card");
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toEqual({ body: { action: "update_card" } });
  });

  it("4. Histórico: linhas e pílulas por status", () => {
    (BILLING as { invoices: unknown[] }).invoices = [inv("a", "CONFIRMED"), inv("b", "PENDING"), inv("c", "DELETED")];
    render(<AssinaturaPage />);
    const c = card("Histórico de faturas");
    expect(within(c).getAllByRole("row")).toHaveLength(3);
    expect(within(c).getByText("Pago").className).toContain("bg-[#EAF3DE]");
    expect(within(c).getByText("Aguardando pagamento").className).toContain("bg-[#FAEEDA]");
    expect(billingStatusPillClass("OVERDUE")).toContain("bg-[#F7C1C1]");
    expect(billingStatusPillClass("WHATEVER")).toContain("bg-[#F1EFE8]");
    expect(billingStatusPillClass(null)).toContain("bg-[#F1EFE8]");
  });

  it("5. cards de aviso intactos", () => {
    STATUS = { ...ATIVO, upgradePendente: { plano: "influencia", diferenca: 266.67, invoiceUrl: "https://a/i", em: new Date().toISOString() } } as unknown as typeof BASE;
    const { unmount } = render(<AssinaturaPage />);
    const up = screen.getByTestId("upgrade-pending-card");
    expect(up.className).toContain("border-amber-300");
    expect(up.className).toContain("bg-amber-50");
    unmount();
    STATUS = { ...BASE, multaPendente: { valor: 100, ciclos: 1 } };
    render(<AssinaturaPage />);
    expect(screen.getByTestId("penalty-card").className).toContain("border-destructive/40");
  });

  it("6. selo Teste grátis roxo", () => {
    STATUS = { ...BASE, status: "trial", effectiveStatus: "trial", canceladoAcessoAte: null as unknown as string, trialEndsAt: "2099-12-10T00:00:00Z" as unknown as null, isPaid: false };
    BILLING.next = null;
    render(<AssinaturaPage />);
    const b = screen.getByText("Teste grátis", { exact: true });
    expect(b.className).toContain("bg-[#EEEDFE]");
    expect(b.className).toContain("text-[#3C3489]");
  });
});

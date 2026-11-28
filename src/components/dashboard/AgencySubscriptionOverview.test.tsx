import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

const invoke = vi.fn();
const toast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => toast(...a) }));
vi.mock("@/lib/access-cache", () => ({ invalidateAccessCache: () => {} }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } },
}));

import { AgencySubscriptionOverview, AgencyInvoiceHistory, type AgencyOverviewProps } from "./AgencySubscriptionOverview";
import type { BillingInvoice } from "@/hooks/useBillingInvoices";
import { formatBRL } from "@/lib/pricing-rules";

const base: AgencyOverviewProps = {
  effectiveStatus: "ativo", plano: "presenca", trialEndsAt: null, carenciaAte: null, isPaid: true, statusLoading: false,
  brandsCount: 3, valorTotal: 1341.9, descontoPct: 10, invoices: [], next: null, overdue: null, invoicesLoading: false,
};
const NEXT: BillingInvoice = { id: "p1", dueDate: "2099-12-10", value: 1341.9, status: "PENDING", invoiceUrl: "https://i/1", receiptUrl: null, billingType: "CREDIT_CARD", kind: "monthly" };
const txt = (el: HTMLElement) => (el.textContent ?? "").replace(/\u00a0/g, " ");

beforeEach(() => { invoke.mockReset(); toast.mockReset(); });

describe("Assinatura atual", () => {
  it("N marcas, desconto só com pct > 0, sem selos quando ativo", () => {
    render(<AgencySubscriptionOverview {...base} />);
    const card = screen.getByTestId("agency-current-card");
    expect(txt(card)).toContain("3 marcas");
    expect(txt(card)).toContain("Desconto por volume de 10% já incluído.");
    expect(txt(card)).toContain(formatBRL(1341.9).replace(/\u00a0/g, " "));
    expect(within(card).queryByText("Teste grátis")).toBeNull();
    expect(within(card).queryByText("Pagamento pendente")).toBeNull();
  });
  it("singular e sem linha de desconto com 0%", () => {
    render(<AgencySubscriptionOverview {...base} brandsCount={1} descontoPct={0} valorTotal={497} />);
    const card = screen.getByTestId("agency-current-card");
    expect(txt(card)).toContain("1 marca");
    expect(txt(card)).not.toContain("Desconto por volume");
  });
  it("selos de teste e de pagamento pendente", () => {
    const { unmount } = render(<AgencySubscriptionOverview {...base} effectiveStatus="trial" />);
    expect(within(screen.getByTestId("agency-current-card")).getByText("Teste grátis")).toBeInTheDocument();
    unmount();
    render(<AgencySubscriptionOverview {...base} effectiveStatus="inadimplente" />);
    expect(within(screen.getByTestId("agency-current-card")).getByText("Pagamento pendente")).toBeInTheDocument();
  });
});

describe("Próxima cobrança", () => {
  it("variante próxima", () => {
    render(<AgencySubscriptionOverview {...base} next={NEXT} />);
    const c = screen.getByTestId("agency-next-charge");
    expect(txt(c)).toContain("Vencimento em 10/12/2099");
    expect(txt(c)).toContain("Cartão de crédito");
  });
  it("variante vencida com Pagar agora e aviso no topo", () => {
    render(<AgencySubscriptionOverview {...base} effectiveStatus="inadimplente" overdue={{ id: "o1", value: 994, dueDate: "2026-11-10", invoiceUrl: "https://i/o" }} />);
    const c = screen.getByTestId("agency-next-charge");
    expect(txt(screen.getByTestId("overdue-next-charge"))).toContain("Mensalidade vencida em 10/11");
    expect(within(c).getByRole("link", { name: "Pagar agora" })).toHaveAttribute("href", "https://i/o");
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
  it("variante trial", () => {
    render(<AgencySubscriptionOverview {...base} effectiveStatus="trial" trialEndsAt="2026-12-05T12:00:00Z" />);
    expect(txt(screen.getByTestId("agency-next-charge"))).toMatch(/Primeira cobrança prevista para \d{2}\/12\/2026, ao fim do teste\./);
  });
  it("sem cobrança agendada", () => {
    render(<AgencySubscriptionOverview {...base} />);
    const c = screen.getByTestId("agency-next-charge");
    expect(txt(c)).toContain("Sem cobrança agendada");
    expect(txt(c)).toContain("Assim que a próxima fatura for gerada, ela aparece aqui.");
  });
});

describe("Atualizar cartão", () => {
  it("sucesso abre a página do provedor", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    invoke.mockResolvedValue({ data: { ok: true, url: "https://card" }, error: null });
    render(<AgencySubscriptionOverview {...base} />);
    fireEvent.click(screen.getByRole("button", { name: /Atualizar cartão/ }));
    await waitFor(() => expect(open).toHaveBeenCalledWith("https://card", "_blank", "noopener"));
    expect(invoke).toHaveBeenCalledWith("manage-subscription", { body: { action: "update_card" } });
    open.mockRestore();
  });
  it("trial sem cobrança", async () => {
    invoke.mockResolvedValue({ data: { ok: false, reason: "trial_sem_cobranca", message: "x" }, error: null });
    render(<AgencySubscriptionOverview {...base} effectiveStatus="trial" />);
    fireEvent.click(screen.getByRole("button", { name: /Atualizar cartão/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: "Forma de pagamento", description: "Você ainda está no período de teste — a forma de pagamento será solicitada quando o trial terminar." }));
  });
  it("mensagem do servidor", async () => {
    invoke.mockResolvedValue({ data: { ok: false, reason: "sem_cobranca_pendente", message: "Não há cobrança pendente." }, error: null });
    render(<AgencySubscriptionOverview {...base} />);
    fireEvent.click(screen.getByRole("button", { name: /Atualizar cartão/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: "Forma de pagamento", description: "Não há cobrança pendente." }));
  });
  it("falha não-JSON mostra o texto padrão", async () => {
    invoke.mockResolvedValue({ data: null, error: { message: "Edge Function returned a non-2xx status code", context: new Response("oops", { status: 500 }) } });
    render(<AgencySubscriptionOverview {...base} />);
    fireEvent.click(screen.getByRole("button", { name: /Atualizar cartão/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: "Forma de pagamento", description: "Escolha um plano para cadastrar a forma de pagamento." }));
  });
});

describe("Histórico de faturas", () => {
  const inv = (id: string, status: string, extra: Partial<BillingInvoice> = {}): BillingInvoice =>
    ({ id, dueDate: "2026-11-10", value: 994, status, invoiceUrl: `https://inv/${id}`, receiptUrl: null, billingType: "CREDIT_CARD", kind: "monthly", ...extra });
  it("linhas, rótulos, link Abrir e DELETED oculto", () => {
    render(<AgencyInvoiceHistory isLoading={false} invoices={[
      inv("m1", "CONFIRMED", { receiptUrl: "https://rec/m1" }),
      inv("a1", "PENDING", { kind: "difference", agencyLabel: "Marca adicionada" }),
      inv("d1", "DELETED"),
    ]} />);
    const rows = screen.getAllByTestId("agency-invoice-row");
    expect(rows).toHaveLength(2);
    expect(txt(rows[0])).toContain("Mensalidade");
    expect(within(rows[0]).getByRole("link", { name: /Abrir/ })).toHaveAttribute("href", "https://rec/m1");
    expect(txt(rows[1])).toContain("Marca adicionada");
    expect(within(rows[1]).getByRole("link", { name: /Abrir/ })).toHaveAttribute("href", "https://inv/a1");
  });
  it("estado vazio", () => {
    render(<AgencyInvoiceHistory isLoading={false} invoices={[]} />);
    expect(screen.getByText("Nenhuma cobrança ainda.")).toBeInTheDocument();
  });
});

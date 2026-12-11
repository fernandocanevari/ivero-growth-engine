/**
 * P70 — blocos de "ver e pagar" da assinatura da agência. Mesma estrutura e
 * mesmos textos da tela individual (AssinaturaPage), adaptados de "um plano"
 * para "várias marcas". Gestão de marcas fica fora daqui.
 */
import { createContext, useEffect, useState, type ReactNode, type MutableRefObject } from "react";
import { Calendar, CreditCard, Download, ExternalLink, Layers, Loader2, Receipt, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { invalidateAccessCache } from "@/lib/access-cache";
import { useBillingInvoices, INVOICE_STATUS_LABEL, type BillingInvoice, type OverdueInvoice } from "@/hooks/useBillingInvoices";
import { OverdueNoticeView } from "@/components/dashboard/OverdueNotice";
import { overdueNextChargeText, PAYMENT_PENDING_BADGE, PAY_NOW_LABEL } from "@/lib/overdue-copy";
import { nextChargeStatusLabel } from "@/lib/billing-display";
import { formatDateBR } from "@/lib/date-display";
import { formatBRL } from "@/lib/pricing-rules";
import { readFunctionErrorMessage } from "@/lib/function-error";
import { AgencyCancelDialog } from "@/components/dashboard/AgencyCancelDialog";
import { AGENCY_TONES, STATUS_PILL, formatDdMm, invoicePillClass, type AgencyTone } from "@/components/dashboard/agency-billing-theme";

/** P79: próximo vencimento mensal (YYYY-MM-DD) para os diálogos das marcas; null fora da moldura. */
export const AgencyNextDueContext = createContext<string | null>(null);
export const AgencyInvoicesContext = createContext<BillingInvoice[]>([]);
/** P110: abre o mesmo diálogo de cancelamento do botão "Cancelar" do topo; null quando ele não aparece. */
export const AgencyCancelLinkContext = createContext<(() => void) | null>(null);

/** P74: cabeçalho de seção com ícone e linha na cor do tom. */
export function AgencySectionHeader({ icon: Icon, title, tone, testId }: { icon: LucideIcon; title: string; tone: AgencyTone; testId?: string }) {
  const t = AGENCY_TONES[tone];
  return (
    <div className="flex items-center gap-3" data-testid={testId}>
      <span className={`flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg ${t.chip}`}>
        <Icon size={17} />
      </span>
      <h3 className="text-base font-semibold text-foreground">{title}</h3>
      <span className={`h-0.5 flex-1 rounded-full ${t.line}`} />
    </div>
  );
}

const PAID_STATUSES = ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"];
const INVOICE_KIND_LABEL: Record<"monthly" | "difference" | "penalty", string> = {
  monthly: "Mensalidade",
  difference: "Diferença da mudança de plano",
  penalty: "Diferença do desconto anual",
};
const formatDate = (iso: string | null) => formatDateBR(iso);

export interface AgencyOverviewProps {
  effectiveStatus: string;
  plano: string | null;
  trialEndsAt: string | null;
  carenciaAte: string | null;
  isPaid: boolean;
  statusLoading: boolean;
  /** Marcas ativas COM plano (o mesmo conjunto que o servidor cobra). */
  brandsCount: number;
  valorTotal: number | null;
  descontoPct: number | null;
  invoices: BillingInvoice[];
  next: BillingInvoice | null;
  overdue: OverdueInvoice | null;
  invoicesLoading: boolean;
  onCardUpdated?: () => void;
  /** P124: a próxima mudança aparece na linha da marca (não no card). */
  nextChangeInRow?: boolean;
  /** P72: abre a confirmação de cancelamento (botão "Cancelar" no card). */
  onCancelClick?: () => void;
  /** P83: mudança agendada para o próximo ciclo (data, novo total, marcas). */
  nextChange?: { date: string; valor: number; brandsCount: number } | null;
  /** P107: única marca saindo na data de nextChange. */
  leaving?: { name: string; date: string } | null;
  hidePaymentCard?: boolean;
  /** P157: primeira mensalidade ainda não paga (agência). */
  awaitingFirstPayment?: boolean;
}

const CANCELLABLE_STATUSES = ["trial", "ativo", "inadimplente"];

export function AgencyPaymentMethod({ effectiveStatus, plano, next, invoices, invoicesLoading, isOverdue, onCardUpdated, awaitingFirstPayment = false }: {
  effectiveStatus: string;
  plano: string | null;
  next: BillingInvoice | null;
  invoices: BillingInvoice[];
  invoicesLoading: boolean;
  isOverdue: boolean;
  onCardUpdated?: () => void;
  /** P158: primeira mensalidade ainda não paga (agência). */
  awaitingFirstPayment?: boolean;
}) {
  const [busy, setBusy] = useState(false);

  const handleUpdateCard = async () => {
    setBusy(true);
    const { data, error } = await supabase.functions.invoke("manage-subscription", {
      body: { action: "update_card" },
    });
    invalidateAccessCache();
    setBusy(false);
    if (data?.ok && data?.url) {
      window.open(data.url as string, "_blank", "noopener");
      onCardUpdated?.();
      return;
    }
    const trialSemCobranca =
      data?.reason === "trial_sem_cobranca" ||
      (data?.reason === "sem_assinatura_asaas" && effectiveStatus === "trial" && !!plano);
    toast({
      title: "Forma de pagamento",
      description: trialSemCobranca
        ? "Você ainda está no período de teste — a forma de pagamento será solicitada quando o trial terminar."
        : await readFunctionErrorMessage(error, data, "Escolha um plano para cadastrar a forma de pagamento."),
    });
  };

  return (
    <div className="space-y-3">
    <AgencySectionHeader icon={CreditCard} title="Forma de pagamento" tone="teal" testId="agency-section-payment" />
    <Card className="p-6">
      <div className="flex items-center justify-between mb-4 gap-4 flex-wrap">
        <div>
          <p className="text-xs text-muted-foreground">A atualização do cartão acontece na página segura do nosso provedor.</p>
        </div>
        <Button size="sm" className={AGENCY_TONES.teal.solid} onClick={handleUpdateCard} disabled={busy}>
          {busy ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <ExternalLink className="w-3.5 h-3.5 mr-1.5" />}
          Atualizar cartão
        </Button>
      </div>
      {invoicesLoading ? (
        <Skeleton className="h-16 w-full" data-testid="payment-method-loading" />
      ) : next?.billingType === "CREDIT_CARD" ? (
        <div className="rounded-lg border border-border p-4 flex items-center gap-3">
          <CreditCard className="w-5 h-5 text-muted-foreground" />
          <div>
            <p className="text-sm font-medium text-foreground">{awaitingFirstPayment ? "Cartão de crédito" : "Cartão de crédito ativo"}</p>
            <p className="text-xs text-muted-foreground">{awaitingFirstPayment ? "Atualize o cartão e pague a mensalidade pendente." : "Cobrança recorrente da assinatura da agência."}</p>
          </div>
        </div>
      ) : isOverdue || invoices.some((i) => i.billingType === "CREDIT_CARD") ? (
        <div className="rounded-lg border border-border p-4 flex items-center gap-3">
          <CreditCard className="w-5 h-5 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">Cartão de crédito</p>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-border p-6 text-center">
          <CreditCard className="w-8 h-8 mx-auto text-muted-foreground/40 mb-2" />
          <p className="text-sm text-muted-foreground">Nenhum cartão cadastrado ainda.</p>
          <p className="text-xs text-muted-foreground/70 mt-1">Cadastre uma forma de pagamento ao escolher um plano.</p>
        </div>
      )}
    </Card>
    </div>
  );
}

export function AgencySubscriptionOverview(p: AgencyOverviewProps) {
  const { effectiveStatus, next, overdue, invoices, invoicesLoading, statusLoading } = p;
  const isOverdue = effectiveStatus === "inadimplente" && !!overdue;
  const overdueInGrace = isOverdue && p.isPaid;
  const pct = Number(p.descontoPct ?? 0);
  const valor = p.valorTotal !== null && p.valorTotal !== undefined ? Number(p.valorTotal) : null;
  const hasCancelButton = !!p.onCancelClick && CANCELLABLE_STATUSES.includes(effectiveStatus);

  return (
    <>
      {isOverdue && overdue && (
        <OverdueNoticeView overdue={overdue} carenciaAte={p.carenciaAte} inGrace={overdueInGrace} firstPayment={!!p.awaitingFirstPayment} />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Assinatura atual */}
        <Card className={`p-6 ${AGENCY_TONES.purple.accent}`} data-testid="agency-current-card">
          <div className="flex items-start justify-between mb-4">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-muted-foreground" />
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Assinatura atual
              </span>
            </div>
            {effectiveStatus === "trial" && (
              <Badge className="bg-primary/15 text-primary border-0 hover:bg-primary/20">Teste grátis</Badge>
            )}
            {effectiveStatus === "inadimplente" && (
              <Badge variant="outline" className="border-destructive/40 text-destructive">{PAYMENT_PENDING_BADGE}</Badge>
            )}
          </div>
          <h2 className="text-2xl font-bold text-foreground mb-3">
            {p.brandsCount === 1 ? "1 marca" : `${p.brandsCount} marcas`}<span> na assinatura</span>
          </h2>
          <div className={`flex items-baseline gap-2 ${pct > 0 ? "mb-1" : hasCancelButton ? "mb-6" : ""}`}>
            <span className={`text-3xl font-bold ${AGENCY_TONES.purple.strong}`}>{valor !== null ? formatBRL(valor) : "—"}</span>
            {pct > 0 && <sup className={`-ml-1.5 text-xl font-bold ${AGENCY_TONES.purple.strong}`} aria-hidden="true">*</sup>}
            <span className="text-sm text-muted-foreground">/ mês</span>
          </div>
          {pct > 0 && (
            <p className={`text-xs text-muted-foreground${hasCancelButton ? " mb-6" : ""}`} data-testid="agency-current-discount-note">* Desconto por volume de {pct}% já incluído.</p>
          )}
          {p.onCancelClick && CANCELLABLE_STATUSES.includes(effectiveStatus) && (
            <Button variant="outline" size="sm" onClick={p.onCancelClick}>Cancelar</Button>
          )}
        </Card>

        {/* Próxima cobrança */}
        <Card className={`p-6 ${AGENCY_TONES.pink.accent}`} data-testid="agency-next-charge">
          <div className="flex items-center gap-2 mb-4">
            <Calendar className="w-4 h-4 text-muted-foreground" />
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Próxima Cobrança</span>
          </div>
          {invoicesLoading || statusLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-7 w-40" />
              <Skeleton className="h-4 w-56" />
            </div>
          ) : isOverdue && overdue ? (
            <>
              <h2 className="text-2xl font-bold text-foreground mb-1">{formatBRL(overdue.value)}</h2>
              <p className="text-sm text-muted-foreground mb-4" data-testid="overdue-next-charge">
                {overdueNextChargeText(overdue.value, overdue.dueDate)}
              </p>
              {overdue.invoiceUrl && (
                <Button asChild size="sm">
                  <a href={overdue.invoiceUrl} target="_blank" rel="noopener noreferrer">{PAY_NOW_LABEL}</a>
                </Button>
              )}
            </>
          ) : next ? (
            <>
              <h2 className="text-2xl font-bold text-foreground mb-1">{formatBRL(next.value)}</h2>
              <p className="text-sm text-muted-foreground mb-4">Vencimento em {formatDate(next.dueDate)}</p>
              <div className="space-y-2 pt-4 border-t border-border">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Status</span>
                  <span className={next.status === "OVERDUE" ? STATUS_PILL.softRed : next.status === "PENDING" || PAID_STATUSES.includes(next.status) ? STATUS_PILL.green : STATUS_PILL.neutral}>
                    {nextChargeStatusLabel(next, INVOICE_STATUS_LABEL[next.status] ?? next.status)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Forma de pagamento</span>
                  <span className={STATUS_PILL.neutral}>
                    {next.billingType === "CREDIT_CARD" ? "Cartão de crédito" : next.billingType ?? "—"}
                  </span>
                </div>
              </div>
            </>
          ) : effectiveStatus === "trial" && p.trialEndsAt ? (
            <>
              <h2 className="text-2xl font-bold text-foreground mb-1">{valor !== null ? formatBRL(valor) : "A definir"}</h2>
              <p className="text-sm text-muted-foreground">
                Primeira cobrança prevista para {formatDate(p.trialEndsAt)}, ao fim do teste.
              </p>
            </>
          ) : (
            <>
              <h2 className="text-2xl font-bold text-foreground mb-1">Sem cobrança agendada</h2>
              <p className="text-sm text-muted-foreground">
                {effectiveStatus === "ativo" || effectiveStatus === "inadimplente"
                  ? "Assim que a próxima fatura for gerada, ela aparece aqui."
                  : "Escolha um plano para ativar a cobrança recorrente."}
              </p>
            </>
          )}
        </Card>
      </div>

      {p.nextChange && !p.nextChangeInRow && (
        <div className="flex items-start gap-3 rounded-xl border border-[#FAC775] bg-[#FFF4DC] px-4 py-3" data-testid="agency-next-change-band"><span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FAC775] text-[#633806]"><Calendar className="h-4 w-4" /></span><NextChangeLine nextChange={p.nextChange} leaving={p.leaving} className="self-center" /></div>
      )}

      {/* Forma de pagamento */}
      {!p.hidePaymentCard && (
        <AgencyPaymentMethod
          effectiveStatus={effectiveStatus}
          plano={p.plano}
          next={next}
          invoices={invoices}
          invoicesLoading={invoicesLoading}
          isOverdue={isOverdue}
          awaitingFirstPayment={!!p.awaitingFirstPayment}
          onCardUpdated={p.onCardUpdated}
        />
      )}
    </>
  );
}

export function AgencyInvoiceHistory({ invoices, isLoading }: { invoices: BillingInvoice[]; isLoading: boolean }) {
  const rows = invoices.filter((inv) => inv.status !== "DELETED");
  return (
    <div className="space-y-3">
    <AgencySectionHeader icon={Receipt} title="Histórico de faturas" tone="blue" testId="agency-section-history" />
    <Card className="p-6" data-testid="agency-invoice-history">
      <div className="flex items-center justify-between mb-4">
        <div>
          <p className="text-xs text-muted-foreground">Todas as cobranças e recibos da sua conta.</p>
        </div>
      </div>
      {isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-8 text-center">
          <p className="text-sm text-muted-foreground">Nenhuma cobrança ainda.</p>
          <p className="text-xs text-muted-foreground/70 mt-1">As faturas aparecem aqui após a primeira cobrança do seu plano.</p>
        </div>
      ) : (
        <div className="rounded-lg border border-border overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 border-b border-border">
              <tr className="text-left">
                <th className="px-4 py-2.5 font-medium text-xs uppercase tracking-wider text-muted-foreground">Data</th>
                <th className="px-4 py-2.5 font-medium text-xs uppercase tracking-wider text-muted-foreground">Valor</th>
                <th className="px-4 py-2.5 font-medium text-xs uppercase tracking-wider text-muted-foreground">Status</th>
                <th className="px-4 py-2.5 font-medium text-xs uppercase tracking-wider text-muted-foreground text-right">Recibo</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((inv) => {
                const link = PAID_STATUSES.includes(inv.status) ? inv.receiptUrl ?? inv.invoiceUrl : inv.invoiceUrl;
                const kind = inv.agencyLabel ?? INVOICE_KIND_LABEL[inv.kind ?? "monthly"] ?? INVOICE_KIND_LABEL.monthly;
                return (
                  <tr key={inv.id} className="border-b border-border last:border-0" data-testid="agency-invoice-row">
                    <td className="px-4 py-3 text-foreground">
                      {formatDate(inv.dueDate)}
                      <span className="block text-xs text-muted-foreground">{kind}</span>
                    </td>
                    <td className="px-4 py-3 text-foreground font-medium">{formatBRL(inv.value)}</td>
                    <td className="px-4 py-3">
                      <span className={invoicePillClass(inv.status)}>{INVOICE_STATUS_LABEL[inv.status] ?? inv.status}</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button variant="ghost" size="sm" className="text-xs h-7" disabled={!link} asChild={!!link}>
                        {link ? (
                          <a href={link} target="_blank" rel="noopener noreferrer">
                            <Download className="w-3 h-3 mr-1" />
                            Abrir
                          </a>
                        ) : (
                          <span>—</span>
                        )}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
    </div>
  );
}

/**
 * Moldura da agência já com assinatura: aviso + cards em cima, conteúdo da
 * página no meio e histórico embaixo. Só aqui as faturas são carregadas.
 */
export function AgencyBillingFrame({
  children, reloadRef, cancel, ...overview
}: Omit<AgencyOverviewProps, "invoices" | "next" | "overdue" | "invoicesLoading" | "onCancelClick"> & {
  children: ReactNode;
  reloadRef?: MutableRefObject<(() => void) | null>;
  /** P72: dados do diálogo de cancelamento (mesma cadeia de datas da individual). */
  cancel?: { ciclosPagos: number; dataVencimento: string | null; onCancelled: () => void };
}) {
  const { invoices, next, overdue, isLoading, reload } = useBillingInvoices();
  const [cancelOpen, setCancelOpen] = useState(false);
  useEffect(() => {
    if (!reloadRef) return;
    reloadRef.current = () => void reload();
    return () => { reloadRef.current = null; };
  }, [reloadRef, reload]);
  return (
    <>
      <AgencySubscriptionOverview
        {...overview}
        invoices={invoices}
        next={next}
        overdue={overdue}
        invoicesLoading={isLoading}
        hidePaymentCard
        onCardUpdated={() => { overview.onCardUpdated?.(); void reload(); }}
      />
      <AgencyNextDueContext.Provider value={next?.dueDate ?? null}>
        <AgencyInvoicesContext.Provider value={invoices}>
        <AgencyCancelLinkContext.Provider value={cancel && CANCELLABLE_STATUSES.includes(overview.effectiveStatus) ? () => setCancelOpen(true) : null}>
          {children}
        </AgencyCancelLinkContext.Provider>
        </AgencyInvoicesContext.Provider>
      </AgencyNextDueContext.Provider>
      <AgencyPaymentMethod
        effectiveStatus={overview.effectiveStatus}
        plano={overview.plano}
        next={next}
        invoices={invoices}
        invoicesLoading={isLoading}
        isOverdue={overview.effectiveStatus === "inadimplente" && !!overdue}
        awaitingFirstPayment={!!overview.awaitingFirstPayment}
        onCardUpdated={() => { overview.onCardUpdated?.(); void reload(); }}
      />
      <AgencyInvoiceHistory invoices={invoices} isLoading={isLoading} />
      {cancel && CANCELLABLE_STATUSES.includes(overview.effectiveStatus) && (
        <div className="border-t border-border pt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center" data-testid="agency-cancel-footer">
          <p className="text-sm text-muted-foreground">Precisa cancelar? Antes de confirmar, a gente mostra como fica.</p>
          <button type="button" className="text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground" data-testid="agency-cancel-footer-link" onClick={() => setCancelOpen(true)}>Cancelar assinatura</button>
        </div>
      )}
      {cancel && (
        <AgencyCancelDialog
          open={cancelOpen}
          onOpenChange={setCancelOpen}
          effectiveStatus={overview.effectiveStatus}
          ciclosPagos={cancel.ciclosPagos}
          dataVencimento={cancel.dataVencimento}
          nextDueDate={next?.dueDate ?? null}
          trialEndsAt={overview.trialEndsAt}
          carenciaAte={overview.carenciaAte}
          onCancelled={() => { cancel.onCancelled(); void reload(); }}
        />
      )}
    </>
  );
}

/** Linha "Em DD/MM passa para R$ X, com N marcas" (P83), usada pelo card ativo e pelo cancelado (P105). */
function NextChangeLine({ nextChange, className, leaving }: { nextChange: { date: string; valor: number; brandsCount: number }; className: string; leaving?: { name: string; date: string } | null }) {
  const count = nextChange.brandsCount === 1 ? "1 marca" : `${nextChange.brandsCount} marcas`;
  if (leaving) {
    return (
      <p className={`text-sm text-muted-foreground ${className}`} data-testid="agency-current-next-change">A marca {leaving.name} continua com você até {formatDdMm(leaving.date)}. Depois disso, a mensalidade passa para {formatBRL(nextChange.valor)}, com {count}.</p>
    );
  }
  return (
    <p className={`text-sm text-muted-foreground ${className}`} data-testid="agency-current-next-change">Em {formatDdMm(nextChange.date)} passa para {formatBRL(nextChange.valor)}, com {nextChange.brandsCount === 1 ? "1 marca" : `${nextChange.brandsCount} marcas`}.</p>
  );
}

/**
 * P72 — agência cancelada com acesso em curso: só leitura. Sem cancelar, sem
 * forma de pagamento; histórico de faturas mantido.
 */
export function AgencyCancelledFrame({ brandsCount, acessoAte, children, reactivate, nextChange, leaving }: {
  brandsCount: number;
  nextChange?: { date: string; valor: number; brandsCount: number } | null;
  leaving?: { name: string; date: string } | null;
  acessoAte: string | null;
  children: ReactNode;
  reactivate?: { total: number; busy: boolean; onClick: () => void; hasUnplanned: boolean };
}) {
  const { invoices, isLoading } = useBillingInvoices();
  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className={`p-6 ${AGENCY_TONES.purple.accent}`} data-testid="agency-current-card">
          <div className="flex items-start justify-between mb-4">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-muted-foreground" />
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Assinatura atual</span>
            </div>
            <Badge variant="outline" className="border-destructive/40 text-destructive">Cancelada</Badge>
          </div>
          <h2 className="text-2xl font-bold text-foreground mb-1">{brandsCount === 1 ? "1 marca" : `${brandsCount} marcas`}<span> na assinatura</span></h2>
          {nextChange && <NextChangeLine nextChange={nextChange} leaving={leaving} className="mt-2" />}
          <div className="border-t border-border pt-4 mt-4 space-y-3" data-testid="agency-cancelled-summary">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-muted-foreground">Seu acesso vai até</span>
              <span className="font-medium text-foreground" data-testid="agency-cancelled-access-date">{formatDate(acessoAte)}</span>
            </div>
            {reactivate ? (
              <>
                <p className="text-sm text-muted-foreground" data-testid="agency-reactivate-note">
                  Mudou de ideia? Reative sem pagar nada hoje: a primeira cobrança só vem em {formatDate(acessoAte)}.
                </p>
                <Button variant="hero" size="sm" data-testid="agency-reactivate-button" disabled={reactivate.busy} onClick={reactivate.onClick}>
                  {reactivate.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Reativar assinatura"}
                </Button>
                {reactivate.hasUnplanned && (
                  <p className="text-xs text-muted-foreground" data-testid="agency-reactivate-unplanned">
                    Marcas sem plano ficam de fora por enquanto.
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Depois dessa data, é só voltar aqui para reativar. Suas marcas e planos continuam guardados.
              </p>
            )}
          </div>
        </Card>
        <Card className={`p-6 ${AGENCY_TONES.pink.accent}`} data-testid="agency-next-charge">
          <div className="flex items-center gap-2 mb-4">
            <Calendar className="w-4 h-4 text-muted-foreground" />
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Próxima Cobrança</span>
          </div>
          {reactivate ? (
            <>
              <h2 className="text-2xl font-bold text-foreground mb-1">Sem cobrança agendada</h2>
              <p className="text-sm text-muted-foreground">Se você reativar, a primeira cobrança é em {formatDate(acessoAte)}.</p>
            </>
          ) : (
            <>
              <h2 className="text-2xl font-bold text-foreground mb-1">Cobrança encerrada</h2>
              <p className="text-sm text-muted-foreground">Não haverá novas cobranças.</p>
            </>
          )}
        </Card>
      </div>
      {children}
      <AgencyInvoiceHistory invoices={invoices} isLoading={isLoading} />
    </>
  );
}

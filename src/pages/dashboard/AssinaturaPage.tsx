import { invalidateAccessCache } from "@/lib/access-cache";
import { useUpgradeEntry } from "@/hooks/useUpgradeEntry";
import { useEffect, useRef, useState, useCallback } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";

import {
  CreditCard, Download, Layers, ArrowRight, Calendar, Loader2,
  ArrowUpRight, HelpCircle, Receipt, ExternalLink, Lock, Flag, Clock, Info,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  Accordion, AccordionContent, AccordionItem, AccordionTrigger,
} from "@/components/ui/accordion";
import { UpgradeModal } from "@/components/dashboard/UpgradeModal";
import { track } from "@/lib/analytics";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import * as subscriptionStatusModule from "@/hooks/useSubscriptionStatus";
import { useSubscriptionStatus } from "@/hooks/useSubscriptionStatus";
import { useBillingInvoices, INVOICE_STATUS_LABEL } from "@/hooks/useBillingInvoices";

const INVOICE_KIND_LABEL: Record<"monthly" | "difference" | "penalty", string> = {
  monthly: "Mensalidade",
  difference: "Diferença da mudança de plano",
  penalty: "Diferença do desconto anual",
};
import { PLANOS, formatBRL } from "@/lib/pricing-rules";
import { reconcilePendingPayment } from "@/lib/reconcile-pending";
import { useAccountType } from "@/hooks/useAccountType";
import { AGENCY_BILLING_ROUTE } from "@/lib/subscription-status";
import {
  CANCEL_UNVERIFIED_MESSAGE,
  cancelDialogTrialCopy,
  cancelToastTrialCopy,
  cancelledCardTrialCopy,
  isCancelledTrial,
  isTrialBeforeCancel,
} from "@/lib/cancel-copy";
import { OverdueNoticeView } from "@/components/dashboard/OverdueNotice";
import { overdueNextChargeText, PAYMENT_PENDING_BADGE, PAY_NOW_LABEL } from "@/lib/overdue-copy";
import { formatPenaltyBRL } from "@/lib/penalty";
import { formatDateBR } from "@/lib/date-display";
import { BillingInfoBlocks, BILLING_CARD_CTA_CLASS } from "@/components/dashboard/BillingInfoBlocks";
import { nextChargeStatusLabel, upgradePendingDueDay, upgradeDueBlockText, showChosenPlanNotice } from "@/lib/billing-display";
import { payPenaltyAndOpen } from "@/lib/penalty-flow";
import { BILLING_PILL, billingStatusPillClass } from "@/components/dashboard/agency-billing-theme";

/**
 * AssinaturaPage — área financeira do cliente, ligada ao Asaas de verdade.
 *
 * Faturas, próxima cobrança e forma de pagamento vêm de `manage-subscription`
 * (GET /subscriptions/{id}/payments). Cancelamento e troca de cartão também
 * passam por essa função. Nunca coletamos dados de cartão aqui: a atualização
 * acontece na página hospedada pelo Asaas.
 */

const formatDate = (iso: string | null) => formatDateBR(iso);

const PAID_STATUSES = ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"];

/**
 * Guarda de tipo de conta: agência nunca vê a assinatura individual. O
 * redirecionamento acontece ANTES de montar o conteúdo — assim nenhuma
 * chamada de faturas (manage-subscription/list_invoices) é disparada.
 * Enquanto o tipo da conta ainda carrega, mostramos o skeleton (sem flash).
 */
export default function AssinaturaPage() {
  const { isAgency, isLoading: accountTypeLoading } = useAccountType();
  if (accountTypeLoading) {
    return (
      <div className="space-y-4" data-testid="assinatura-loading">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }
  if (isAgency) return <Navigate to={AGENCY_BILLING_ROUTE} replace />;
  return <AssinaturaPageContent />;
}

// Avisa as outras telas (sidebar, layout) para relerem a assinatura. Lido pelo
// namespace porque testes antigos simulam o hook sem esta função.
function notifyOthers() {
  const mod = subscriptionStatusModule as Record<string, unknown>;
  if ("notifySubscriptionChanged" in mod && typeof mod.notifySubscriptionChanged === "function") {
    (mod.notifySubscriptionChanged as () => void)();
  }
}

function AssinaturaPageContent() {
  const {
    plano, status, canceladoAcessoAte, dataVencimento, trialEndsAt,
    effectiveStatus, isLoading: statusLoading, refresh: refreshStatus,
    cicloContratado, ciclosPagos, countedPaymentIds, compromissoMeses, carenciaAte, isPaid, multaPendente,
    upgradePendente, planoPretendido, hasAsaasSubscription, cicloPretendido,
  } = useSubscriptionStatus();
  // Pedido de upgrade aguardando a diferença: só para conta individual ativa,
  // dentro do prazo e com link de pagamento.
  const upgradeDueDay =
    effectiveStatus === "ativo" && upgradePendente?.invoiceUrl ? upgradePendingDueDay(upgradePendente.em) : null;
  const upgradeCard = upgradeDueDay && upgradePendente
    ? {
      ...upgradePendente,
      dueDay: upgradeDueDay,
      name: PLANOS[upgradePendente.plano as keyof typeof PLANOS]?.name ?? upgradePendente.plano,
    }
    : null;
  // Conta reativada com plano maior escolhido e sem upgrade pendente.
  const chosenPlanInfo =
    showChosenPlanNotice({ status: effectiveStatus, plano, planoPretendido, hasUpgradePending: !!upgradePendente }) && planoPretendido
      ? PLANOS[planoPretendido as keyof typeof PLANOS] ?? null
      : null;
  // P26: multa de cancelamento em aberto bloqueia "Reativar plano".
  const penaltyBlocksReactivation = status === "cancelado" && !!multaPendente;
  const [payingPenalty, setPayingPenalty] = useState(false);
  const { invoices, next, overdue, isLoading: invoicesLoading, reload } = useBillingInvoices();
  // Mensalidade vencida: aviso, selo e card de cobrança mudam (tolerância ou pausa).
  const isOverdue = effectiveStatus === "inadimplente" && !!overdue;
  const overdueInGrace = isOverdue && isPaid;
  const [searchParams] = useSearchParams();
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  // "Liberar o {plano} agora": abre o mesmo fluxo de troca de plano do modal.
  const [releasePlan, setReleasePlan] = useState<"presenca" | "influencia" | "autoridade" | null>(null);
  // Do clique até o pedido terminar (diálogo ou erro): botão travado, sem duplo envio.
  const [releasing, setReleasing] = useState(false);
  const releasingRef = useRef(false);
  const { openUpgrade } = useUpgradeEntry(useCallback(() => setUpgradeOpen(true), []));
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelMotivo, setCancelMotivo] = useState("");
  const [busy, setBusy] = useState<"cancel" | "card" | null>(null);

  const planoInfo = plano ? PLANOS[plano] : null;
  // Mesma data que o card de próxima cobrança mostra como "Agendada para dd/MM".
  const chosenStartDay =
    next?.dueDate && nextChargeStatusLabel(next, "").startsWith("Agendada") ? next.dueDate : null;

  // Compromisso anual: valor promocional em troca de 12 ciclos. Cancelar antes
  // gera cobrança da diferença dos meses já usufruídos com desconto.
  const isAnual = cicloContratado === "anual";
  // Trial que já cadastrou o cartão escolhendo o Anual: o ciclo só vira
  // "anual" no 1º pagamento, mas a cobrança agendada já é a do Anual.
  const trialAnualComCartao =
    effectiveStatus === "trial" && !!hasAsaasSubscription && cicloPretendido === "anual" && !!planoInfo;
  const valorMensalAtual = planoInfo
    ? trialAnualComCartao ? planoInfo.annualPrice : isAnual ? planoInfo.annualPrice : planoInfo.monthlyPrice
    : null;
  // Convite e botão grande para "Mudar plano" (só quando há plano acima).
  const promoteChangePlan =
    status !== "cancelado" && (effectiveStatus === "trial" || effectiveStatus === "ativo") && plano !== "autoridade";
  const ciclosRestantes = Math.max(0, compromissoMeses - ciclosPagos);

  // P26-fix2: o valor da multa no diálogo vem SEMPRE do servidor
  // (manage-subscription/preview_cancel) — o mesmo cálculo do cancelamento.
  // Nunca mostramos um valor estimado aqui.
  const [cancelPreview, setCancelPreview] = useState<
    | { status: "loading" }
    | { status: "error" }
    | { status: "ready"; valor: number; ciclos: number; emCompromisso: boolean }
  >({ status: "loading" });
  const [previewAttempt, setPreviewAttempt] = useState(0);
  useEffect(() => {
    if (!cancelOpen) return;
    let alive = true;
    setCancelPreview({ status: "loading" });
    supabase.functions
      .invoke("manage-subscription", { body: { action: "preview_cancel" } })
      .then(({ data, error }) => {
        if (!alive) return;
        if (error || !data?.ok || !data?.multa) {
          setCancelPreview({ status: "error" });
          return;
        }
        setCancelPreview({
          status: "ready",
          valor: Number(data.multa.valor ?? 0),
          ciclos: Number(data.multa.ciclos ?? 0),
          emCompromisso: !!data.emCompromisso,
        });
      })
      .catch(() => alive && setCancelPreview({ status: "error" }));
    return () => {
      alive = false;
    };
  }, [cancelOpen, previewAttempt]);

  // Cancelamento no teste grátis: textos próprios (nada foi pago).
  const trialDialogCopy = cancelDialogTrialCopy(
    isTrialBeforeCancel(effectiveStatus, ciclosPagos),
    trialEndsAt,
  );
  const neverPaidOverdue = effectiveStatus === "inadimplente" && ciclosPagos === 0 && (countedPaymentIds?.length ?? 0) === 0;
  const graceActive = !!carenciaAte && new Date(carenciaAte).getTime() > Date.now();
  const trialCardCopy = cancelledCardTrialCopy(
    isCancelledTrial({ status, ciclosPagos, trialEndsAt, accessUntil: canceladoAcessoAte }),
    canceladoAcessoAte,
  );

  // Voltando do checkout (upgrade/contratação): os cards precisam refletir a
  // cobrança nova sem depender de F5.
  const returnedFromCheckout =
    searchParams.get("from") === "asaas" || searchParams.get("tipo") === "upgrade";
  // Recarrega uma única vez ao voltar do checkout. As funções ficam em refs
  // porque a identidade do refreshStatus muda quando a sessão resolve — usar
  // como dependência re-disparava o fetch e fazia o card piscar.
  const refreshRef = useRef(refreshStatus);
  refreshRef.current = refreshStatus;
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const didRefreshRef = useRef(false);
  useEffect(() => {
    if (!returnedFromCheckout || didRefreshRef.current) return;
    didRefreshRef.current = true;
    void refreshRef.current();
    void reloadRef.current();
  }, [returnedFromCheckout]);

  // Ao voltar para a aba (pagou a multa ou a diferença em outra aba), relê a
  // assinatura e as cobranças em qualquer estado. No máximo uma vez a cada 10 s:
  // focus + visibilitychange juntos contam como um retorno só.
  const lastReturnReloadRef = useRef(0);
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === "hidden") return;
      const now = Date.now();
      if (lastReturnReloadRef.current && now - lastReturnReloadRef.current < 10_000) return;
      lastReturnReloadRef.current = now;
      void refreshRef.current();
      void reloadRef.current();
      notifyOthers();
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, []);

  // Upgrade aguardando a diferença: relê a linha a cada 8 s até o pedido sumir
  // (aí recarrega as cobranças uma vez), por no máximo 10 min por pedido. Mesmo
  // padrão do intervalo de 20 s: criado UMA vez, estado lido por ref.
  const upgradePollKey =
    !statusLoading && effectiveStatus === "ativo" && upgradePendente?.invoiceUrl
      ? `${upgradePendente.plano}|${upgradePendente.em ?? ""}|${upgradePendente.invoiceUrl}`
      : null;
  const upgradePollKeyRef = useRef<string | null>(null);
  upgradePollKeyRef.current = upgradePollKey;
  const upgradePollStartRef = useRef<Map<string, number>>(new Map());
  const upgradePolledRef = useRef<Set<string>>(new Set());
  const upgradePollBusyRef = useRef(false);
  useEffect(() => {
    if (upgradePollKey && !upgradePollStartRef.current.has(upgradePollKey)) {
      upgradePollStartRef.current.set(upgradePollKey, Date.now());
    }
  }, [upgradePollKey]);
  const prevUpgradeKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevUpgradeKeyRef.current;
    prevUpgradeKeyRef.current = upgradePollKey;
    if (prev && prev !== upgradePollKey && upgradePolledRef.current.has(prev)) {
      upgradePolledRef.current.delete(prev);
      void reloadRef.current();
    }
  }, [upgradePollKey]);
  useEffect(() => {
    const id = setInterval(() => {
      const key = upgradePollKeyRef.current;
      if (!key || upgradePollBusyRef.current) return;
      if (document.visibilityState === "hidden") return;
      const started = upgradePollStartRef.current.get(key) ?? Date.now();
      if (Date.now() - started >= 600_000) return;
      upgradePollBusyRef.current = true;
      upgradePolledRef.current.add(key);
      notifyOthers();
      void Promise.resolve(refreshRef.current()).finally(() => {
        upgradePollBusyRef.current = false;
      });
    }, 8_000);
    return () => clearInterval(id);
  }, []);

  const handlePayPenalty = async () => {
    setPayingPenalty(true);
    const outcome = await payPenaltyAndOpen();
    setPayingPenalty(false);
    if (outcome === "cleared") void refreshStatus();
  };

  const refreshBilling = () => {
    void refreshStatus();
    void reload();
    notifyOthers();
  };

  // Pagamento pendente: o webhook do Asaas pode não ter chegado. Consultamos o
  // provedor direto ao abrir a tela (e sob demanda no botão), então o card
  // "Próxima cobrança" sai de "pendente" sozinho, sem F5.
  const [checkingPayment, setCheckingPayment] = useState(false);
  const runReconcile = async (force: boolean) => {
    if (force) setCheckingPayment(true);
    const result = await reconcilePendingPayment({ force });
    if (force) setCheckingPayment(false);
    if (!result) return;
    if (result.reconciled || result.expired) {
      void refreshStatus();
      void reload();
    }
    if (force) {
      if (result.reconciled) {
        toast({
          title: "Pagamento confirmado",
          description: "Sua assinatura está ativa.",
        });
      } else if (result.expired) {
        toast({
          title: "Tentativa de pagamento não concluída",
          description: "Você pode contratar novamente quando quiser.",
        });
      } else {
        toast({
          title: "Ainda sem confirmação",
          description: "O banco não confirmou o pagamento. Tente novamente em alguns minutos.",
        });
      }
    }
  };

  // Enquanto o pagamento estiver pendente, revalidamos em segundo plano: o card
  // sai de "pendente" para "ativo" sozinho, sem o cliente precisar recarregar.
  // O intervalo é criado UMA vez e lê o status por ref — se dependesse do
  // status/loading, cada revalidação recriava o timer e ele nunca disparava.
  const pendingRef = useRef(false);
  pendingRef.current = !statusLoading && effectiveStatus === "pendente";
  const runReconcileRef = useRef(runReconcile);
  runReconcileRef.current = runReconcile;

  const autoReconciledRef = useRef(false);
  useEffect(() => {
    if (!pendingRef.current || autoReconciledRef.current) return;
    autoReconciledRef.current = true;
    void runReconcileRef.current(false);
  }, [statusLoading, effectiveStatus]);

  useEffect(() => {
    const id = setInterval(() => {
      if (!pendingRef.current) return;
      void refreshRef.current();
      void reloadRef.current();
      void runReconcileRef.current(false);
    }, 20_000);
    return () => clearInterval(id);
  }, []);


  const handleChangePlan = () => {
    track("upgrade_plan_clicked", {
      plan: "open_modal",
      surface: "assinatura_page_change_plan",
    });
    openUpgrade();
  };

  const handleUpdateCard = async () => {
    setBusy("card");
    const { data, error } = await supabase.functions.invoke("manage-subscription", {
      body: { action: "update_card" },
    });
    invalidateAccessCache();
    setBusy(null);
    if (data?.ok && data?.url) {
      window.open(data.url as string, "_blank", "noopener");
      return;
    }
    // Cliente em trial já escolheu plano — só ainda não há cobrança/assinatura
    // no provedor. A copy genérica ("escolha um plano") ficaria errada aqui.
    // A function já classifica esse caso como "trial_sem_cobranca"; mantemos o
    // reconhecimento local para o caso "sem_assinatura_asaas" por retrocompat.
    const trialSemCobranca =
      data?.reason === "trial_sem_cobranca" ||
      (data?.reason === "sem_assinatura_asaas" && effectiveStatus === "trial" && !!plano);
    // Condição de negócio esperada: a function responde 200 com ok:false + message.
    toast({
      title: "Forma de pagamento",
      description: trialSemCobranca
        ? "Você ainda está no período de teste — a forma de pagamento será solicitada quando o trial terminar."
        : ((data?.message as string) ??
          error?.message ??
          "Escolha um plano para cadastrar a forma de pagamento."),
    });
  };


  const handleCancel = async () => {
    setBusy("cancel");
    const { data, error } = await supabase.functions.invoke("manage-subscription", {
      body: { action: "cancel", motivo: cancelMotivo },
    });
    invalidateAccessCache();
    setBusy(null);
    if (error || data?.error) {
      // Resposta non-2xx: o corpo vem em error.context (FunctionsHttpError).
      let errBody: { code?: string } | null = (data as { code?: string } | null) ?? null;
      const ctx = (error as { context?: Response } | null)?.context;
      if (!errBody && ctx && typeof ctx.json === "function") {
        try { errBody = await ctx.clone().json(); } catch { /* corpo não-JSON */ }
      }
      const unverified = errBody?.code === "cancel_unverified";
      toast({
        title: "Não foi possível cancelar",
        description: unverified
          ? CANCEL_UNVERIFIED_MESSAGE
          : error?.message ?? (data?.error as string) ?? "Tente novamente em instantes.",
        variant: "destructive",
      });
      return;
    }
    track("subscription_canceled", { plan: plano ?? "none", surface: "assinatura_page" });
    setCancelOpen(false);
    refreshBilling();

    const trialToast = cancelToastTrialCopy(data);
    if (trialToast) {
      toast(trialToast);
    } else {
      toast({
        title: "Assinatura cancelada",
        description: [
          data?.acessoAte
            ? `Seu acesso continua até ${formatDate(data.acessoAte as string)}.`
            : "Seu acesso permanece até o fim do período já pago.",
          (data?.multa as { value?: number } | null)?.value
            ? (data.multa as { error?: string }).error
              ? `A diferença do desconto anual, de ${formatPenaltyBRL(
                  (data.multa as { value: number }).value,
                )}, pode ser paga nesta página.`
              : `Geramos a cobrança da diferença de fidelidade: ${formatBRL(
                  (data.multa as { value: number }).value,
                )}.`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      });
    }
    const multaUrl = (data?.multa as { invoiceUrl?: string | null } | null)?.invoiceUrl;
    if (multaUrl) window.open(multaUrl, "_blank", "noopener");
    void reload();
  };

  if (statusLoading) {
    return (
      <div className="space-y-6" data-testid="assinatura-status-loading">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold font-display text-foreground">
              Assinatura & Pagamento
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Gerencie seu plano, forma de pagamento e histórico de faturas.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="p-6">
            <div className="space-y-3">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-8 w-48" />
              <Skeleton className="h-4 w-full" />
            </div>
          </Card>
          <Card className="p-6">
            <div className="space-y-3">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-8 w-48" />
              <Skeleton className="h-4 w-full" />
            </div>
          </Card>
        </div>
        <Card className="p-6">
          <div className="space-y-3">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-full" />
          </div>
        </Card>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="space-y-6"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold font-display text-foreground">
            Assinatura & Pagamento
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Gerencie seu plano, forma de pagamento e histórico de faturas.
          </p>
        </div>
      </div>

      {isOverdue && overdue && (
        <OverdueNoticeView overdue={overdue} carenciaAte={carenciaAte} inGrace={overdueInGrace} />
      )}

      {upgradeCard && (() => {
        const startsOn = planoPretendido === upgradeCard.plano && ciclosPagos === 0 && dataVencimento
          ? formatDateBR(dataVencimento).slice(0, 5) : null;
        const blocks: { label: string; value: string; id: string }[] = [
          { id: "valor", label: "Falta pagar", value: `R$ ${upgradeCard.diferenca.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
          { id: "prazo", label: "Prazo", value: upgradeDueBlockText(upgradeCard.dueDay) },
          ...(startsOn ? [{ id: "comeca", label: "Se não pagar, começa em", value: startsOn }] : []),
        ];
        return (
        <Card className="p-6 border-amber-300 bg-amber-50 space-y-4" data-testid="upgrade-pending-card">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-amber-800 min-w-0">
              <Clock className="h-5 w-5 shrink-0" aria-hidden="true" />
              Upgrade para {upgradeCard.name} em andamento
            </h2>
            <Button
              className={BILLING_CARD_CTA_CLASS}
              onClick={() => window.open(upgradeCard.invoiceUrl as string, "_blank", "noopener")}
            >
              <CreditCard className="h-4 w-4 mr-2" aria-hidden="true" />
              Pagar diferença
            </Button>
          </div>
          <BillingInfoBlocks blocks={blocks} borderClassName="border-amber-200" testIdPrefix="upgrade-block" />
          <p className="text-xs text-muted-foreground">
            Pagando agora, o {upgradeCard.name} vale na hora. Passou o prazo, o pedido expira e você segue no {planoInfo?.name ?? "plano atual"}. O cartão é digitado de novo na página segura do pagamento.
          </p>
        </Card>
        );
      })()}

      {effectiveStatus === "ativo" && isAnual && !(penaltyBlocksReactivation && multaPendente) && compromissoMeses > 0 &&
        (ciclosPagos === compromissoMeses - 1 || ciclosPagos >= compromissoMeses) && (
        <Card className="p-6 border-primary/30 bg-primary/5 space-y-4" data-testid="renewal-notice">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-foreground min-w-0">
              <Info className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
              {ciclosPagos >= compromissoMeses
                ? `Você completou seus ${compromissoMeses} meses`
                : `Falta pouco para completar seus ${compromissoMeses} meses`}
            </h2>
            {ciclosPagos >= compromissoMeses && (
              <Button variant="outline" onClick={() => setCancelOpen(true)} data-testid="renewal-cancel">
                Cancelar plano
              </Button>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {ciclosPagos >= compromissoMeses
              ? next
                ? `Na próxima cobrança, em ${formatDate(next.dueDate)} (${formatBRL(next.value)}), começa um novo compromisso de ${compromissoMeses} meses, no mesmo valor. Se preferir não continuar, você pode cancelar até essa data sem nenhuma cobrança extra.`
                : `Na próxima cobrança começa um novo compromisso de ${compromissoMeses} meses, no mesmo valor. Se preferir não continuar, você pode cancelar antes dela sem nenhuma cobrança extra.`
              : `Você já pagou ${compromissoMeses - 1} dos ${compromissoMeses} meses do seu compromisso. Depois do ${compromissoMeses}º pagamento, seu plano continua no mesmo valor e, na cobrança do ${compromissoMeses + 1}º mês, começa um novo compromisso de ${compromissoMeses} meses. A gente avisa por aqui de novo quando chegar a hora.`}
          </p>
        </Card>
      )}

      {chosenPlanInfo && (
        <Card className="p-6 border-primary/30 bg-primary/5 space-y-4" data-testid="chosen-plan-card">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-foreground min-w-0">
              <Info className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
              Você escolheu o plano {chosenPlanInfo.name}
            </h2>
            <Button
              className={`${BILLING_CARD_CTA_CLASS} whitespace-nowrap`}
              disabled={releasing}
              onClick={() => {
                if (releasingRef.current) return;
                releasingRef.current = true;
                setReleasing(true);
                setReleasePlan(chosenPlanInfo.key);
                setUpgradeOpen(true);
              }}
            >
              {releasing ? (
                <><Loader2 className="h-5 w-5 mr-2 animate-spin" aria-hidden="true" />Gerando o pedido…</>
              ) : (
                <>Já quero usar o plano {chosenPlanInfo.name}<ArrowRight className="h-5 w-5 ml-2" aria-hidden="true" /></>
              )}
            </Button>
          </div>
          <BillingInfoBlocks
            borderClassName="border-border"
            testIdPrefix="chosen-block"
            blocks={[
              { id: "atual", label: "Seu plano hoje", value: planoInfo?.name ?? "plano atual" },
              { id: "escolhido", label: "Plano escolhido", value: chosenPlanInfo.name },
              { id: "comeca", label: "Começa em", value: chosenStartDay ? formatDateBR(chosenStartDay).slice(0, 5) : "na próxima cobrança" },
            ]}
          />
          <p className="text-xs text-muted-foreground">
            Quer usar agora? Pague só a diferença dos dias que faltam. O cartão é digitado de novo na página segura do pagamento.
          </p>
        </Card>
      )}

      {/* Top: Plano atual + Próxima cobrança */}
      <div className={status === "cancelado" ? "grid grid-cols-1 md:grid-cols-2 gap-4" : "grid grid-cols-1 lg:grid-cols-2 gap-4"}>
        {/* Plano atual */}
        <Card className={status === "cancelado" ? "p-6 border-t-4 border-t-[#534AB7] flex flex-col" : "p-6 border-t-4 border-t-[#534AB7]"}>
          <div className="flex items-start justify-between mb-4">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-muted-foreground" />
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Plano Atual
              </span>
            </div>
            {status === "trial" && (
              <Badge className="bg-[#EEEDFE] text-[#3C3489] border-0 hover:bg-[#EEEDFE]">
                Teste grátis
              </Badge>
            )}
            {status === "cancelado" && (
              <Badge variant="outline" className="border-destructive/40 text-destructive">
                Cancelada
              </Badge>
            )}
            {effectiveStatus === "inadimplente" && (
              <Badge variant="outline" className="border-destructive/40 text-destructive">
                {PAYMENT_PENDING_BADGE}
              </Badge>
            )}
          </div>

          <h2 className="text-2xl font-bold text-[#3C3489] mb-1">
            Plano {planoInfo?.name ?? "—"}
          </h2>
          <p className="text-sm text-muted-foreground mb-4">
            {planoInfo?.tagline ?? "Escolha um plano para desbloquear os recursos avançados."}
          </p>
          {status !== "cancelado" && (
          <div className="flex items-baseline gap-2 mb-6">
            <span className="text-3xl font-bold text-foreground">
              {valorMensalAtual !== null ? formatBRL(valorMensalAtual) : "—"}
            </span>
            <span className="text-sm text-muted-foreground">/ mês</span>
          </div>
          )}

          {planoInfo && status !== "cancelado" && (
            trialAnualComCartao ? (
            <p className="text-xs text-muted-foreground mb-4" data-testid="trial-annual-note">
              {chosenStartDay
                ? `Seu compromisso de ${compromissoMeses} meses começa na primeira cobrança, em ${formatDate(chosenStartDay)}. Até lá, se mudar de ideia, é só cancelar, sem custo.`
                : `Seu compromisso de ${compromissoMeses} meses começa na primeira cobrança. Até lá, se mudar de ideia, é só cancelar, sem custo.`}
            </p>
            ) : (
            <p className="text-xs text-muted-foreground mb-4">
              {isAnual ? (
                <>
                  Cobrança mensal com{" "}
                  <span className="font-semibold text-foreground">
                    compromisso de {compromissoMeses} meses
                  </span>
                  {ciclosPagos > 0 && (
                    <>
                      {" "}— {Math.min(ciclosPagos, compromissoMeses)} de {compromissoMeses} ciclos pagos
                      {ciclosRestantes > 0 && `, faltam ${ciclosRestantes}`}
                    </>
                  )}
                  .
                </>
              ) : (
                <>Cobrança mensal sem compromisso — cancele quando quiser.</>
              )}
            </p>
            )
          )}

          {canceladoAcessoAte && status !== "cancelado" && (
            <p className="text-xs text-muted-foreground mb-4">
              {trialCardCopy ?? (
                <>
                  Cancelada — seu acesso continua até{" "}
                  <span className="font-semibold text-foreground">
                    {formatDate(canceladoAcessoAte)}
                  </span>
                  .
                </>
              )}
            </p>
          )}

          {/* P28 — cancelada: data de acesso (único lugar na página) e compromisso */}
          {status === "cancelado" && (
            <div className="border-t border-border pt-4 mb-6 space-y-3" data-testid="cancelled-summary">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">Seu acesso vai até</span>
                <span className="font-medium text-foreground" data-testid="cancelled-access-date">
                  {formatDate(canceladoAcessoAte)}
                </span>
              </div>
              {isAnual && compromissoMeses > 0 && ciclosPagos >= 1 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">Compromisso</span>
                    <span className="font-medium text-foreground">
                      {Math.min(ciclosPagos, compromissoMeses)} de {compromissoMeses} meses
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-surface-1 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-accent"
                      data-testid="commitment-progress-fill"
                      style={{
                        width: `${Math.max(Math.min(ciclosPagos / compromissoMeses, 1), 0.04) * 100}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {promoteChangePlan ? (
          <div className="flex flex-col">
            <p className="rounded-md bg-primary/10 text-primary text-sm px-3 py-2 mb-3" data-testid="change-plan-invite">
              Quer ir mais longe? Veja o que cada plano libera para a sua marca.
            </p>
            <Button size="lg" onClick={handleChangePlan} className="gap-1.5 w-full">
              Mudar plano
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Button>
            <Button
              variant="link"
              onClick={() => setCancelOpen(true)}
              className="self-center mt-1 text-xs text-muted-foreground underline"
            >
              Cancelar
            </Button>
          </div>
          ) : (
          <div
            className={status === "cancelado" ? "flex flex-wrap items-center gap-x-3 gap-y-2 mt-auto" : "flex flex-wrap items-center gap-x-3 gap-y-2"}
            data-testid={status === "cancelado" ? "reactivate-cta" : undefined}
          >
            <Button
              onClick={handleChangePlan}
              className={status === "cancelado" ? "gap-1.5 w-full" : "gap-1.5"}
              disabled={penaltyBlocksReactivation}
              aria-describedby={penaltyBlocksReactivation ? "multa-explicacao" : undefined}
              title={penaltyBlocksReactivation ? "Pague a diferença para reativar" : undefined}
            >
              {penaltyBlocksReactivation && (
                <Lock className="w-3.5 h-3.5" aria-hidden="true" data-testid="reativar-lock" />
              )}
              {status === "cancelado" ? "Reativar plano" : "Mudar plano"}
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Button>
            {status !== "cancelado" && (
              <Button variant="outline" onClick={() => setCancelOpen(true)}>
                Cancelar
              </Button>
            )}
          </div>
          )}
        </Card>

        {/* P28 — multa pendente: um único card no lugar de "Próxima cobrança" */}
        {penaltyBlocksReactivation && multaPendente ? (
          <Card className="p-6 border-destructive/40 flex flex-col" data-testid="penalty-card">
            <div className="flex items-center gap-2 mb-4">
              <Flag className="w-4 h-4 text-destructive" aria-hidden="true" />
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Antes de voltar
              </span>
            </div>
            <p className="text-sm text-muted-foreground">Diferença do desconto anual</p>
            <p className="text-[28px] leading-tight font-medium text-foreground mb-3" data-testid="penalty-value">
              {formatPenaltyBRL(multaPendente.valor)}
            </p>
            <p id="multa-explicacao" className="text-sm text-muted-foreground mb-6">
              É a diferença do desconto anual dos meses em que você usou o preço promocional.
              Depois de pagar, é só reativar.
            </p>
            <div className="mt-auto" data-testid="penalty-cta">
              <Button className="w-full" onClick={() => void handlePayPenalty()} disabled={payingPenalty}>
                {payingPenalty ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                ) : (
                  <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
                )}
                Pagar agora
              </Button>
            </div>
          </Card>
        ) : (
        /* Próxima cobrança */
        <Card className="p-6 border-t-4 border-t-[#D4537E]">
          <div className="flex items-center gap-2 mb-4">
            <Calendar className="w-4 h-4 text-muted-foreground" />
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Próxima Cobrança
            </span>
          </div>

          {invoicesLoading || statusLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-7 w-40" />
              <Skeleton className="h-4 w-56" />
            </div>
          ) : isOverdue && overdue ? (
            <>
              <h2 className="text-2xl font-bold text-foreground mb-1">
                {formatBRL(overdue.value)}
              </h2>
              <p className="text-sm text-muted-foreground mb-4" data-testid="overdue-next-charge">
                {overdueNextChargeText(overdue.value, overdue.dueDate)}
              </p>
              {overdue.invoiceUrl && (
                <Button asChild size="sm">
                  <a href={overdue.invoiceUrl} target="_blank" rel="noopener noreferrer">
                    {PAY_NOW_LABEL}
                  </a>
                </Button>
              )}
            </>
          ) : next ? (
            <>
              <h2 className="text-2xl font-bold text-[#72243E] mb-1">
                {formatBRL(next.value)}
              </h2>
              <p className="text-sm text-muted-foreground mb-4">
                Vencimento em {formatDate(next.dueDate)}
              </p>
              <div className="space-y-2 pt-4 border-t border-border">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Status</span>
                  <span className={billingStatusPillClass(next.status)} data-pill="next-status">
                    {nextChargeStatusLabel(next, INVOICE_STATUS_LABEL[next.status] ?? next.status)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Forma de pagamento</span>
                  <span className={BILLING_PILL.teal} data-pill="next-method">
                    {next.billingType === "CREDIT_CARD" ? "Cartão de crédito" : next.billingType ?? "—"}
                  </span>
                </div>
              </div>
            </>
          ) : effectiveStatus === "trial" && trialEndsAt ? (
            <>
              <h2 className="text-2xl font-bold text-[#72243E] mb-1">
                {valorMensalAtual !== null ? formatBRL(valorMensalAtual) : "A definir"}
              </h2>
              <p className="text-sm text-muted-foreground">
                Primeira cobrança prevista para {formatDate(trialEndsAt)}, ao fim do teste
                {planoInfo ? ` do plano ${planoInfo.name}` : ""}.
              </p>
            </>
          ) : effectiveStatus === "pendente" ? (
            <>
              <h2 className="text-2xl font-bold text-foreground mb-1">Pagamento pendente</h2>
              <p className="text-sm text-muted-foreground">
                Estamos aguardando a confirmação do seu pagamento. Assim que ele for
                confirmado, a cobrança recorrente aparece aqui.
              </p>
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={() => void runReconcile(true)}
                disabled={checkingPayment}
              >
                {checkingPayment && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                Verificar pagamento agora
              </Button>
            </>
          ) : effectiveStatus === "cancelado" ? (
            <>
              <h2 className="text-2xl font-bold text-foreground mb-1">Cobrança encerrada</h2>
              <p className="text-sm text-muted-foreground">
                {canceladoAcessoAte
                  ? "Não haverá novas cobranças."
                  : "Não haverá novas cobranças. Contrate um plano para voltar a usar."}
              </p>
            </>
          ) : effectiveStatus === "trial_expirado" ? (
            <>
              <h2 className="text-2xl font-bold text-foreground mb-1">Teste encerrado</h2>
              <p className="text-sm text-muted-foreground">
                Contrate um plano para ativar a cobrança recorrente e recuperar o acesso.
              </p>
              <Button size="sm" className="mt-4" onClick={handleChangePlan}>
                Contratar novamente
              </Button>
            </>
          ) : (
            <>
              <h2 className="text-2xl font-bold text-foreground mb-1">
                Sem cobrança agendada
              </h2>
              <p className="text-sm text-muted-foreground">
                {effectiveStatus === "ativo" || effectiveStatus === "inadimplente"
                  ? "Assim que a próxima fatura for gerada, ela aparece aqui."
                  : "Escolha um plano para ativar a cobrança recorrente."}
              </p>
            </>
          )}

        </Card>
        )}
      </div>

      {/* Forma de pagamento */}
      <Card className="p-6">
        <div className="flex items-center justify-between mb-4 gap-4 flex-wrap">
          <div>
            <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
              <span aria-hidden="true" className="h-[30px] w-[30px] rounded-lg bg-[#E1F5EE] flex items-center justify-center shrink-0">
                <CreditCard className="w-4 h-4 text-[#0F6E56]" aria-hidden="true" />
              </span>
              Forma de pagamento
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              A atualização do cartão acontece na página segura do nosso provedor.
            </p>
          </div>
          <Button variant="outline" size="sm" className="bg-[#0F6E56] text-white border-[#0F6E56] hover:bg-[#0B5A46] hover:text-white" onClick={handleUpdateCard} disabled={busy === "card"}>
            {busy === "card" ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
            )}
            Atualizar cartão
          </Button>
        </div>
        <div aria-hidden="true" className="h-0.5 w-full bg-[#9FE1CB] rounded-full mb-4" />

        {invoicesLoading ? (
          <Skeleton className="h-16 w-full" data-testid="payment-method-loading" />
        ) : next?.billingType === "CREDIT_CARD" ? (
          <div className="rounded-lg border border-[#9FE1CB] bg-[#E1F5EE] p-4 flex items-center gap-3">
            <CreditCard className="w-5 h-5 text-[#0F6E56]" />
            <div>
              <p className="text-sm font-medium text-[#085041]">Cartão de crédito ativo</p>
              <p className="text-xs text-[#0F6E56]">
                Cobrança recorrente do plano {planoInfo?.name ?? "—"}.
              </p>
            </div>
          </div>
        ) : isOverdue || invoices.some((i) => i.billingType === "CREDIT_CARD") ? (
          <div className="rounded-lg border border-[#9FE1CB] p-4 flex items-center gap-3">
            <CreditCard className="w-5 h-5 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">Cartão de crédito</p>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-[#9FE1CB] p-6 text-center">
            <CreditCard className="w-8 h-8 mx-auto text-muted-foreground/40 mb-2" />
            <p className="text-sm text-muted-foreground">Nenhum cartão cadastrado ainda.</p>
            <p className="text-xs text-muted-foreground/70 mt-1">
              Cadastre uma forma de pagamento ao escolher um plano.
            </p>
          </div>
        )}
      </Card>

      {/* Histórico de faturas */}
      <Card className="p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
              <span aria-hidden="true" className="h-[30px] w-[30px] rounded-lg bg-[#E6F1FB] flex items-center justify-center shrink-0">
                <Receipt className="w-4 h-4 text-[#185FA5]" aria-hidden="true" />
              </span>
              Histórico de faturas
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Todas as cobranças e recibos da sua conta.
            </p>
          </div>
        </div>
        <div aria-hidden="true" className="h-0.5 w-full bg-[#B5D4F4] rounded-full mb-4" />

        {invoicesLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : invoices.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#B5D4F4] p-8 text-center">
            <p className="text-sm text-muted-foreground">Nenhuma cobrança ainda.</p>
            <p className="text-xs text-muted-foreground/70 mt-1">
              As faturas aparecem aqui após a primeira cobrança do seu plano.
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-border overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F1F5FA] border-b border-border">
                <tr className="text-left">
                  <th className="px-4 py-2.5 font-medium text-xs uppercase tracking-wider text-muted-foreground">
                    Data
                  </th>
                  <th className="px-4 py-2.5 font-medium text-xs uppercase tracking-wider text-muted-foreground">
                    Valor
                  </th>
                  <th className="px-4 py-2.5 font-medium text-xs uppercase tracking-wider text-muted-foreground">
                    Status
                  </th>
                  <th className="px-4 py-2.5 font-medium text-xs uppercase tracking-wider text-muted-foreground text-right">
                    Recibo
                  </th>
                </tr>
              </thead>
              <tbody>
                {invoices.filter((inv) => inv.status !== "DELETED").map((inv) => {
                  const link = PAID_STATUSES.includes(inv.status)
                    ? inv.receiptUrl ?? inv.invoiceUrl
                    : inv.invoiceUrl;
                  return (
                    <tr key={inv.id} className="border-b border-border last:border-0">
                      <td className="px-4 py-3 text-foreground">
                        {formatDate(inv.dueDate)}
                        <span className="block text-xs text-muted-foreground">
                          {INVOICE_KIND_LABEL[inv.kind ?? "monthly"] ?? INVOICE_KIND_LABEL.monthly}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-foreground font-medium">
                        {formatBRL(inv.value)}
                      </td>
                      <td className="px-4 py-3">
                        <span className={billingStatusPillClass(inv.status)}>
                          {INVOICE_STATUS_LABEL[inv.status] ?? inv.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-xs h-7 text-[#185FA5] hover:text-[#185FA5]"
                          disabled={!link}
                          asChild={!!link}
                        >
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

      {/* FAQ */}
      <Card className="p-6">
        <div className="flex items-center gap-2 mb-1">
          <span aria-hidden="true" className="h-[30px] w-[30px] rounded-lg bg-[#FAEEDA] flex items-center justify-center shrink-0">
            <HelpCircle className="w-4 h-4 text-[#854F0B]" aria-hidden="true" />
          </span>
          <h3 className="text-base font-semibold text-foreground">Perguntas frequentes</h3>
        </div>
        <p className="text-xs text-muted-foreground mb-4">
          Tudo o que você precisa saber sobre o trial e a cobrança.
        </p>
        <div aria-hidden="true" className="h-0.5 w-full bg-[#FAC775] rounded-full mb-4" />

        <Accordion type="single" collapsible className="w-full">
          <AccordionItem value="trial">
            <AccordionTrigger
              className="text-sm font-medium text-left"
              onClick={() => track("billing_faq_opened", { question: "como_funciona_trial" })}
            >
              Como funciona o trial de 7 dias?
            </AccordionTrigger>
            <AccordionContent className="text-sm text-muted-foreground leading-relaxed">
              Você tem 7 dias para testar a Ivero com acesso liberado ao{" "}
              <span className="font-medium text-foreground">Dashboard</span>,{" "}
              <span className="font-medium text-foreground">Diagnóstico IA</span>,{" "}
              <span className="font-medium text-foreground">Score GEO</span>,{" "}
              <span className="font-medium text-foreground">Configurações</span> e{" "}
              <span className="font-medium text-foreground">Assinatura</span>. Os
              recursos avançados (Monitoramento Multi-IA, Mapa de Prompts, Planos
              de Ação, Simulador, etc.) ficam bloqueados até a contratação de um
              plano pago — você consegue ver o que cada um entrega, mas o conteúdo
              só destrava com o upgrade.
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="cobranca">
            <AccordionTrigger
              className="text-sm font-medium text-left"
              onClick={() => track("billing_faq_opened", { question: "vou_ser_cobrada_no_trial" })}
            >
              Quando a primeira cobrança acontece?
            </AccordionTrigger>
            <AccordionContent className="text-sm text-muted-foreground leading-relaxed">
              Ao escolher um plano, você é levado à página segura de pagamento. Se ainda está no teste, a primeira cobrança fica para o fim dos 7 dias e nada é cobrado antes. Se o teste já terminou, a cobrança é feita na hora. Se você cancelou e ainda tem dias pagos, a cobrança só começa quando esses dias acabarem. Depois, a renovação é mensal e automática no cartão cadastrado.
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="trocar">
            <AccordionTrigger
              className="text-sm font-medium text-left"
              onClick={() => track("billing_faq_opened", { question: "como_mudar_de_plano" })}
            >
              Como faço para mudar de plano?
            </AccordionTrigger>
            <AccordionContent className="text-sm text-muted-foreground leading-relaxed">
              Clique em <span className="font-medium text-foreground">Mudar plano</span>{" "}
              e escolha o novo. Se for um plano maior, você paga só a diferença dos dias que faltam no ciclo. Assim que o pagamento é confirmado, o novo plano é liberado. Até a confirmação, você continua normalmente no plano que tem hoje. Se for um plano menor, o novo valor passa a valer nas próximas cobranças. No plano anual, por causa do compromisso de 12 meses, a redução a gente combina com você: é só chamar.
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="renovacao">
            <AccordionTrigger
              className="text-sm font-medium text-left"
              onClick={() => track("billing_faq_opened", { question: "renovacao_anual" })}
            >
              O que acontece quando completo os 12 meses do plano anual?
            </AccordionTrigger>
            <AccordionContent className="text-sm text-muted-foreground leading-relaxed">
              Seu compromisso é cumprido e, na cobrança seguinte, começa um novo compromisso de 12 meses, no mesmo valor. Até o dia dessa cobrança você pode cancelar sem nenhuma cobrança extra. A partir do 11º pagamento mostramos um aviso aqui na tela.
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="cartao">
            <AccordionTrigger
              className="text-sm font-medium text-left"
              onClick={() => track("billing_faq_opened", { question: "como_atualizar_cartao" })}
            >
              Como atualizo o cartão de crédito?
            </AccordionTrigger>
            <AccordionContent className="text-sm text-muted-foreground leading-relaxed">
              Use o botão{" "}
              <span className="font-medium text-foreground">Atualizar cartão</span>. Você
              é levado à página segura do nosso provedor de pagamentos — a Ivero
              nunca armazena os dados do seu cartão.
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="cancelar">
            <AccordionTrigger
              className="text-sm font-medium text-left"
              onClick={() => track("billing_faq_opened", { question: "como_cancelar" })}
            >
              Posso cancelar quando quiser?
            </AccordionTrigger>
            <AccordionContent className="text-sm text-muted-foreground leading-relaxed">
              Sim. No plano <span className="font-medium text-foreground">mensal</span>{" "}
              não há fidelidade: você mantém o acesso até o fim do ciclo já pago
              e nada é cobrado depois. No plano{" "}
              <span className="font-medium text-foreground">anual</span> (preço
              promocional), o compromisso é de 12 meses — cancelando antes, é
              cobrada a diferença entre o valor cheio e o promocional dos meses
              já utilizados com desconto.
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </Card>

      {/* Upgrade modal (planos reais) */}
      <UpgradeModal
        open={upgradeOpen}
        onOpenChange={(o) => { setUpgradeOpen(o); if (!o) setReleasePlan(null); }}
        onPlanChanged={refreshBilling}
        autoSelectPlan={releasePlan}
        onAutoSelectSettled={() => { releasingRef.current = false; setReleasing(false); }}
      />

      {/* Confirmação de cancelamento */}
      <Dialog open={cancelOpen} onOpenChange={(o) => !o && setCancelOpen(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cancelar assinatura?</DialogTitle>
            <DialogDescription className="pt-2 leading-relaxed">
              {trialDialogCopy ?? (neverPaidOverdue ? (
                <>
                  Ah, que pena! A recorrência é encerrada e nenhuma nova mensalidade será cobrada.
                  {graceActive && (
                    <>
                      {" "}Seu acesso continua até{" "}
                      <span className="font-semibold text-foreground">
                        {formatDate(carenciaAte)}
                      </span>.
                    </>
                  )}
                </>
              ) : (
                <>
                  A recorrência é encerrada e nada mais será cobrado. Seu acesso
                  continua até{" "}
                  <span className="font-semibold text-foreground">
                    {formatDate(dataVencimento ?? next?.dueDate ?? trialEndsAt ?? null)}
                  </span>{" "}
                  — o fim do período já pago.
                </>
              ))}
              {cancelPreview.status === "loading" && (
                <span className="block mt-3 text-foreground" data-testid="cancel-preview-loading">
                  Calculando…
                </span>
              )}
              {cancelPreview.status === "ready" && cancelPreview.emCompromisso && cancelPreview.valor > 0 && (
                <>
                  {" "}
                  <span className="block mt-3 text-foreground" data-testid="cancel-preview-multa">
                    Ah, que pena! Como o preço anual é promocional pelo compromisso de{" "}
                    {compromissoMeses} meses, será gerada uma cobrança única de{" "}
                    <span className="font-semibold">{formatPenaltyBRL(cancelPreview.valor)}</span>, a
                    diferença dos meses que você já usou. Conta pra gente o motivo logo abaixo?
                  </span>
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          {cancelPreview.status === "error" && (
            <div
              role="alert"
              data-testid="cancel-preview-error"
              className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-foreground"
            >
              <p>Não conseguimos confirmar agora o valor do cancelamento.</p>
              <Button
                size="sm"
                variant="outline"
                className="mt-2"
                onClick={() => setPreviewAttempt((n) => n + 1)}
              >
                Tentar de novo
              </Button>
            </div>
          )}
          <div className="space-y-2">
            <label className="text-xs font-medium text-muted-foreground">
              O que motivou o cancelamento? (opcional)
            </label>
            <Textarea
              value={cancelMotivo}
              onChange={(e) => setCancelMotivo(e.target.value)}
              placeholder="Sua resposta nos ajuda a melhorar a Ivero."
              rows={3}
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => setCancelOpen(false)}>
              Manter assinatura
            </Button>
            <Button
              variant="destructive"
              onClick={handleCancel}
              disabled={busy === "cancel" || cancelPreview.status !== "ready"}
            >
              {busy === "cancel" && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
              Confirmar cancelamento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}

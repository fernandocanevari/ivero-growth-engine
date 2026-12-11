import { formatDateBR } from "@/lib/date-display";
import { invalidateAccessCache } from "@/lib/access-cache";
import { useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, CalendarClock, CalendarDays, Loader2, Percent, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ToastAction } from "@/components/ui/toast";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { useAuthUserId } from "@/hooks/useAuthUserId";
import { useAccountType } from "@/hooks/useAccountType";
import { useAgencyBrands } from "@/hooks/useAgencyBrands";
import { PLANOS, formatBRL, type PlanoSugerido } from "@/lib/pricing-rules";
import { quoteAgency, VOLUME_TIERS, type Ciclo } from "@/lib/agency-pricing";
import { readFunctionErrorMessage } from "@/lib/function-error";
import { nextCycleSummary } from "@/lib/agency-next-cycle";
import { useSubscriptionStatus } from "@/hooks/useSubscriptionStatus";
import { AgencyBillingFrame, AgencyCancelledFrame, AgencySectionHeader } from "@/components/dashboard/AgencySubscriptionOverview";
import { Card } from "@/components/ui/card";
import { AgencyPendingPayment, AgencyPendingChip } from "@/components/dashboard/AgencyPendingPayment";
import { AGENCY_TONES, SCHEDULE_PILL, SUMMARY_ACCENT, formatDdMm } from "@/components/dashboard/agency-billing-theme";
import { BrandLogo } from "@/components/dashboard/BrandLogo";
import { AgencyBrandManage, healActiveBrandAfterRemoval } from "@/components/dashboard/AgencyBrandManage";
import { AgencyScheduleBand } from "@/components/dashboard/AgencyScheduleBand";
import { AgencyRemovedBrands } from "@/components/dashboard/AgencyRemovedBrands";
import { AgencyTrialBrandControls } from "@/components/dashboard/AgencyTrialBrandControls";
import { CpfCnpjDialog, isDocumentReason, loadOwnDocument, billingGroupForReason, ALL_BILLING_GROUPS } from "@/components/checkout/CpfCnpjDialog";
import type { BillingGroup, BillingInput } from "@/lib/billing-profile";
import { isAwaitingFirstPayment } from "@/lib/first-payment-pending";

const ACTIVATE_FALLBACK = "Não foi possível abrir o pagamento agora. Tente de novo em instantes.";
const ADD_BRAND_FALLBACK = "Não foi possível incluir a marca agora. Tente de novo em instantes.";
/** Status em que a agência já tem assinatura para ver e pagar. */
const SUBSCRIBED_STATUSES = ["trial", "ativo", "inadimplente"];

const KEYS: PlanoSugerido[] = ["presenca", "influencia", "autoridade"];
/** Agências contratam só no mensal no lançamento; quoteAgency segue aceitando "anual" para uso futuro. */
const AGENCY_CICLO: Ciclo = "mensal";

/** Motivo real do botão "Ativar" desabilitado — nunca fica apagado em silêncio. */
export function activateBlockReason(s: { brandsCount: number; semPlano: number; busy: boolean }): string | null {
  if (s.busy) return "Abrindo o pagamento…";
  if (s.brandsCount === 0) return "Cadastre ao menos uma marca para ativar a assinatura.";
  if (s.semPlano > 0) return s.semPlano === 1 ? "Escolha o plano da marca que está sem plano." : `Escolha o plano das ${s.semPlano} marcas que estão sem plano.`;
  return null;
}

/** "2026-12-05" → "05/12". */
const ddMM = (iso: unknown) => (typeof iso === "string" && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "");

export default function AgencyBillingPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { userId, isResolving: userResolving } = useAuthUserId();
  const { data: brands = [], isLoading } = useAgencyBrands();
  const { isAgency, isLoading: accountTypeLoading } = useAccountType();
  const [choice, setChoice] = useState<Record<string, PlanoSugerido>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const reloadInvoicesRef = useRef<(() => void) | null>(null);
  const [docOpen, setDocOpen] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [docGroups, setDocGroups] = useState<BillingGroup[]>(ALL_BILLING_GROUPS);
  const subStatus = useSubscriptionStatus();

  const { data: sub, isPending: subPending } = useQuery({
    queryKey: ["agency-sub", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data } = await supabase
        .from("assinaturas")
        .select("status, ciclo_contratado, asaas_subscription_id, valor_consolidado, desconto_volume_pct")
        .eq("user_id", userId!)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      return data as { status: string; ciclo_contratado: string; asaas_subscription_id: string | null; valor_consolidado: number | null; desconto_volume_pct: number | null } | null;
    },
  });
  const paid = sub?.status === "ativo" && !!sub?.asaas_subscription_id;

  useEffect(() => {
    setChoice((prev) => {
      const next = { ...prev };
      for (const b of brands) {
        if (!next[b.id]) next[b.id] = ((b.plano ?? b.plano_pretendido) as PlanoSugerido) || "presenca";
      }
      return next;
    });
  }, [brands]);

  const planosFor = (ids: string[]) => ids.map((id) => choice[id] ?? "presenca");
  const quote = useMemo(() => quoteAgency(planosFor(brands.map((b) => b.id)), AGENCY_CICLO), [brands, choice]); // eslint-disable-line react-hooks/exhaustive-deps
  // P70: assinatura paga = só marcas já contratadas (o mesmo conjunto que o servidor cobra).
  const contracted = useMemo(() => brands.filter((b) => !!b.plano), [brands]);
  const contractedQuote = useMemo(() => quoteAgency(contracted.map((b) => b.plano as PlanoSugerido), AGENCY_CICLO), [contracted]);
  // P83: com saída/downgrade agendado, o card mostra o valor de HOJE e a mudança do próximo ciclo.
  // P109: cancelada com acesso em curso conta como o servidor (plano ?? plano_pretendido); só nesse estado.
  const cancelledState = subStatus.effectiveStatus === "cancelado" && !!subStatus.canceladoAcessoAte;
  const cancelledBrands = useMemo(() => brands.filter((b) => !!(b.plano ?? b.plano_pretendido))
    .map((b) => ({ ...b, plano: b.plano ?? b.plano_pretendido })), [brands]);
  const cancelledQuote = useMemo(() => quoteAgency(cancelledBrands.map((b) => b.plano as PlanoSugerido), AGENCY_CICLO), [cancelledBrands]);
  const stateBrands = cancelledState ? cancelledBrands : contracted;
  const nextChange = nextCycleSummary(stateBrands);
  // P107: só quando exatamente uma marca sai e a data da mudança é a saída dela.
  const leavingList = stateBrands.filter((b) => !!b.saidaAgendadaEm);
  const leaving = nextChange && leavingList.length === 1 && typeof leavingList[0].brand_name === "string"
    && leavingList[0].brand_name.trim() !== "" && nextChange.date === leavingList[0].saidaAgendadaEm
    ? { name: leavingList[0].brand_name, date: leavingList[0].saidaAgendadaEm as string } : null;
  const leavingBrandId = leaving ? leavingList[0].id : null;
  // P105: retomada cobra o mesmo que a PRÓXIMA cobrança (sem marcas de saída, plano agendado) — espelha billingBrands do servidor.
  const resumeBrands = useMemo(() => stateBrands.filter((b) => !b.saidaAgendadaEm)
    .map((b) => ({ brand_id: b.id, plano: b.planoAgendado ?? b.plano })), [stateBrands]);
  // P106: cancelada com acesso mostra o que a retomada cobra (mesma lista de resumeBrands).
  const resumeQuote = useMemo(() => quoteAgency(resumeBrands.map((b) => b.plano as PlanoSugerido), AGENCY_CICLO), [resumeBrands]);

  const activate = async (collected?: BillingInput) => {
    setBusy("checkout");
    try {
      const missing = collected ? [] : await loadOwnDocument();
      if (missing.length) {
        setDocGroups(missing);
        setDocError(null);
        setDocOpen(true);
        setBusy(null);
        return;
      }
      const { data: prof } = await supabase.from("profiles").select("nome_completo, display_name, email").eq("user_id", userId!).maybeSingle();
      const { data, error } = await supabase.functions.invoke("create-checkout", {
        body: {
          plano: "presenca",
          nome: prof?.nome_completo || prof?.display_name || "Agência",
          email: prof?.email || "",
          ciclo: AGENCY_CICLO,
          agency: { brands: brands.map((b) => ({ brand_id: b.id, plano: choice[b.id] })) },
          ...(collected ?? {}),
        },
      });
      invalidateAccessCache();
      if (isDocumentReason(data)) {
        const group = billingGroupForReason(data);
        if (group) setDocGroups((prev) => [...new Set([...(collected ? prev : missing), group])]);
        setDocError(data?.message ?? null);
        setDocOpen(true);
        setBusy(null);
        return;
      }
      setDocOpen(false);
      if (data?.reason === "cliente_indisponivel") {
        toast({ title: "Erro ao ativar", description: data.message || ACTIVATE_FALLBACK, variant: "destructive" });
        setBusy(null);
        return;
      }
      // Agência é só mensal: bloqueio de pendência anual nunca vira texto próprio aqui.
      if (data?.ok === false && data?.reason === "multa_pendente") throw new Error(ACTIVATE_FALLBACK);
      if (error || !data?.checkoutUrl) throw new Error(await readFunctionErrorMessage(error, data, ACTIVATE_FALLBACK));
      window.location.href = data.checkoutUrl;
    } catch (e) {
      toast({ title: "Erro ao ativar", description: (e as Error).message || ACTIVATE_FALLBACK, variant: "destructive" });
      setBusy(null);
    }
  };

  // P103b: reativar agência cancelada com acesso em curso (retomada): mesmas marcas
  // contratadas nos planos atuais; mesmo fluxo de documento/checkout de activate.
  const [docMode, setDocMode] = useState<"activate" | "reactivate">("activate");
  const reactivate = async (collected?: BillingInput) => {
    setDocMode("reactivate");
    setBusy("checkout");
    const fail = (description: string) => {
      toast({ title: "Não foi possível reativar", description: description || ACTIVATE_FALLBACK, variant: "destructive" });
      setBusy(null);
    };
    try {
      const missing = collected ? [] : await loadOwnDocument();
      if (missing.length) {
        setDocGroups(missing);
        setDocError(null);
        setDocOpen(true);
        setBusy(null);
        return;
      }
      const { data: prof } = await supabase.from("profiles").select("nome_completo, display_name, email").eq("user_id", userId!).maybeSingle();
      const { data, error } = await supabase.functions.invoke("create-checkout", {
        body: {
          plano: "presenca",
          nome: prof?.nome_completo || prof?.display_name || "Agência",
          email: prof?.email || "",
          ciclo: AGENCY_CICLO,
          agency: { brands: resumeBrands },
          ...(collected ?? {}),
        },
      });
      invalidateAccessCache();
      if (isDocumentReason(data)) {
        const group = billingGroupForReason(data);
        if (group) setDocGroups((prev) => [...new Set([...(collected ? prev : missing), group])]);
        setDocError(data?.message ?? null);
        setDocOpen(true);
        setBusy(null);
        return;
      }
      setDocOpen(false);
      if (error || data?.ok === false || !data?.checkoutUrl) {
        fail(await readFunctionErrorMessage(error, data, ACTIVATE_FALLBACK));
        return;
      }
      window.location.href = data.checkoutUrl;
    } catch (e) {
      fail((e as Error).message || ACTIVATE_FALLBACK);
    }
  };

  const addBrand = async (brandId: string) => {
    setBusy(brandId);
    try {
      const { data, error } = await supabase.functions.invoke("agency-manage-brand", {
        body: { action: "add_brand", brand_id: brandId, plano: choice[brandId] },
      });
      if (error || !data?.ok) throw new Error(await readFunctionErrorMessage(error, data, ADD_BRAND_FALLBACK));
      if (data.mode === "pending_payment") {
        // P69: a marca só entra depois do pagamento — nunca dizer que foi incluída.
        const url = data.invoiceUrl as string | null;
        toast({
          title: "Cobrança gerada",
          description: `Cobrança de ${formatBRL(Number(data.diferenca))} gerada (parte proporcional até o fim do ciclo). A marca entra assim que o pagamento for confirmado, até ${ddMM(data.dueDate)}.`,
          action: url ? (
            <ToastAction altText="Pagar agora" onClick={() => window.open(url, "_blank", "noopener,noreferrer")}>Pagar agora</ToastAction>
          ) : undefined,
        });
      } else {
        toast({
          title: "Marca incluída",
          description: `Marca incluída. Ela já está na assinatura e entra na cobrança da próxima mensalidade (dia ${ddMM(data.nextDueDate)}).`,
        });
      }
      qc.invalidateQueries({ queryKey: ["agency-brands"] });
      qc.invalidateQueries({ queryKey: ["agency-sub"] });
      reloadInvoicesRef.current?.();
    } catch (e) {
      toast({ title: "Não foi possível incluir", description: (e as Error).message || ADD_BRAND_FALLBACK, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  // P71: mesma atualização do addBrand após trocar plano/remover marca.
  const onManageDone = async (r?: { removedBrandId?: string }) => {
    qc.invalidateQueries({ queryKey: ["agency-brands"] });
    qc.invalidateQueries({ queryKey: ["agency-sub"] });
    reloadInvoicesRef.current?.();
    invalidateAccessCache();
    if (r?.removedBrandId) {
      const next = await healActiveBrandAfterRemoval(userId, r.removedBrandId);
      if (next) qc.removeQueries({ predicate: (q) => !["auth-user-id", "auth-user", "user_roles", "assinaturas", "agency-brands"].includes(String(q.queryKey[0])) });
    }
  };

  // Guarda de tipo de conta: o faturamento consolidado é exclusivo de agências.
  // Enquanto o tipo carrega, skeleton (sem flash da página errada).
  if (isLoading || accountTypeLoading || subStatus.isLoading || userResolving || (!!userId && subPending)) return <div className="h-40 rounded-xl bg-muted/40 animate-pulse" />;
  if (!isAgency) return <Navigate to="/dashboard/assinatura" replace />;

  const pending = brands.filter((b) => !b.plano);
  const semPlano = brands.filter((b) => !choice[b.id]);
  const motivoBloqueio = activateBlockReason({ brandsCount: brands.length, semPlano: semPlano.length, busy: busy === "checkout" });
  const subscribed = !!sub?.asaas_subscription_id && SUBSCRIBED_STATUSES.includes(subStatus.effectiveStatus);
  // P72: cancelada com acesso em curso = só leitura; acesso encerrado = reativar.
  // P98: trial com assinatura Asaas vinculada (cartão cadastrado) = só leitura.
  const trialCard = sub?.status === "trial" && !!sub?.asaas_subscription_id && subStatus.effectiveStatus === "trial";
  const trialCardDate = trialCard ? formatDateBR(subStatus.trialEndsAt ?? null, "").slice(0, 5) : "";
  // P101: no trial com cartão, o servidor cobra só marcas com plano ou plano pretendido.
  const trialIncluded = brands.filter((b) => !!(b.plano ?? b.plano_pretendido));
  const trialQuote = quoteAgency(trialIncluded.map((b) => (b.plano ?? b.plano_pretendido) as PlanoSugerido), AGENCY_CICLO);
  const trialEnd = subStatus.trialEndsAt;
  const trialLocked = trialCard && (!trialEnd || !(Date.parse(String(trialEnd)) - Date.now() >= 24 * 60 * 60 * 1000));
  const cancelledRunning = subStatus.effectiveStatus === "cancelado" && !!subStatus.canceladoAcessoAte;
  const cancelledEnded = subStatus.effectiveStatus === "cancelado" && !subStatus.canceladoAcessoAte;
  const overdue = !!sub?.asaas_subscription_id && subStatus.effectiveStatus === "inadimplente";
  // P153: overdue before ever paying (first charge failed): count brands like the server (plano ?? plano_pretendido).
  const firstChargeOverdue = overdue && subStatus.ciclosPagos === 0;
  const useContracted = paid || cancelledRunning || overdue;
  const shownQuote = cancelledRunning ? resumeQuote : useContracted ? contractedQuote : quote;
  const shownCount = cancelledRunning ? resumeBrands.length : useContracted ? contracted.length : brands.length;
  const contractedValue = (id: string) => contractedQuote.values[contracted.findIndex((c) => c.id === id)] ?? 0;
  const tier = [...VOLUME_TIERS].filter((t) => t.pct > 0).sort((a, b) => a.min - b.min)[0];
  const volumeCount = cancelledRunning || cancelledEnded || overdue ? null
    : trialCard ? trialIncluded.length
    : paid ? contracted.length
    : !subscribed ? brands.length : null;
  const missing = tier && volumeCount !== null ? tier.min - volumeCount : 0;
  const volumeHint = tier && volumeCount !== null && volumeCount >= 1 && missing >= 1
    ? missing === 1
      ? `Falta só 1 marca para você ganhar ${tier.pct}% de desconto na mensalidade.`
      : `Faltam só ${missing} marcas para você ganhar ${tier.pct}% de desconto na mensalidade.`
    : null;
  const volumePhrase = tier ? `${tier.pct}% de desconto` : "";
  const volumeHintParts = volumePhrase && volumeHint ? volumeHint.split(volumePhrase) : null;

  return (
    <div className="max-w-3xl space-y-6">
      <Button variant="ghost" size="sm" className="gap-1.5 -ml-2" onClick={() => navigate("/dashboard/marcas")}>
        <ArrowLeft className="h-4 w-4" /> Todas as marcas
      </Button>
      <div>
        <h1 className="font-display text-2xl font-bold text-foreground">Assinatura da agência</h1>
        <p className="text-sm text-muted-foreground">
          Uma única cobrança mensal para todas as marcas, com desconto por volume.
        </p>
      </div>

      {volumeHint && (
        <div className="flex items-center gap-3 rounded-lg border border-primary/30 border-l-4 border-l-primary bg-primary/10 px-4 py-4" data-testid="agency-volume-hint">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground" aria-hidden="true">
            <Percent className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="text-base font-semibold text-foreground">
            {volumeHintParts && volumeHintParts.length === 2 ? (
              <>
                {volumeHintParts[0]}
                <strong className="font-bold text-primary">{volumePhrase}</strong>
                {volumeHintParts[1]}
              </>
            ) : (
              volumeHint
            )}
          </span>
        </div>
      )}

      {!subscribed && (
      <div className="flex flex-wrap gap-2 text-xs">
        {[...VOLUME_TIERS].reverse().map((t, i, arr) => t.pct === 0 ? null : (
          <span key={t.min} className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-muted-foreground">
            <Percent className="h-3 w-3" />
            {arr[i + 1] ? `${t.min}–${arr[i + 1].min - 1}` : `${t.min}+`} marcas: {t.pct}%
          </span>
        ))}
      </div>
      )}

      {(() => {
      const middle = (
      <>
      <div className="space-y-3">
      <AgencySectionHeader icon={Store} title="Marcas da agência" tone="pink" testId="agency-section-brands" />
      <Card className="divide-y divide-border">
        {brands.map((b) => {
          const locked = paid && !!b.plano;
          const avatar = (contracted: boolean) => (
            <BrandLogo name={b.brand_name} logoUrl={b.logo_url} className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full text-xs font-semibold ${contracted ? AGENCY_TONES.purple.chip : AGENCY_TONES.pink.chip}`} />
          );
          if (trialCard) {
            const tp = (b.plano ?? b.plano_pretendido) as PlanoSugerido | null | undefined;
            const tPlan = tp ? PLANOS[tp] : null;
            return (
              <div key={b.id} data-testid="agency-billing-row" className="flex flex-col gap-3 p-4 lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
                <div className="flex min-w-0 items-center gap-3 lg:col-start-1 lg:row-start-1">
                  {avatar(!!tPlan)}
                  <div className="min-w-0">
                    <p className="font-medium text-foreground truncate lg:overflow-visible lg:whitespace-normal lg:break-words">{b.brand_name || "Marca sem nome"}</p>
                    <p className="text-xs text-muted-foreground">
                      {tPlan ? `Plano ${tPlan.name} · ${formatBRL(tPlan.monthlyPrice)} por mês` : "Escolha o plano"}
                    </p>
                  </div>
                </div>
                <div className="pl-[46px] lg:contents">
                  <AgencyTrialBrandControls
                    brand={{ id: b.id, name: b.brand_name, plano: b.plano, plano_pretendido: b.plano_pretendido }}
                    inQuoteCount={trialIncluded.length}
                    locked={trialLocked}
                    firstChargeDate={trialCardDate}
                    onDone={onManageDone}
                  />
                </div>
              </div>
            );
          }
          if (cancelledRunning || overdue) {
            const fallbackPlano = cancelledRunning || firstChargeOverdue;
            const rowPlano = fallbackPlano ? (b.plano ?? b.plano_pretendido) : b.plano;
            const rowValue = fallbackPlano
              ? (cancelledQuote.values[cancelledBrands.findIndex((c) => c.id === b.id)] ?? 0)
              : contractedValue(b.id);
            return (
              <div key={b.id} data-testid="agency-billing-row" className="flex items-center justify-between gap-3 p-4">
                <div className="flex min-w-0 items-center gap-3">
                  {avatar(!!rowPlano)}
                  <div className="min-w-0">
                    <p className="font-medium text-foreground truncate">{b.brand_name || "Marca sem nome"}</p>
                    <p className="text-xs text-muted-foreground">
                      {rowPlano ? `Plano ${PLANOS[rowPlano as PlanoSugerido].name}` : "Sem plano contratado"}
                    </p>
                    {cancelledRunning && rowPlano && (b.saidaAgendadaEm || b.planoAgendado) && (
                      <span className={`mt-1 inline-block ${b.saidaAgendadaEm ? SCHEDULE_PILL.leaving : SCHEDULE_PILL.lower}`} data-testid="agency-cancelled-schedule">
                        {b.saidaAgendadaEm
                          ? `Termina em ${formatDdMm(b.saidaAgendadaEm)}`
                          : `Plano ${PLANOS[b.planoAgendado as PlanoSugerido]?.name ?? ""} inicia em ${formatDdMm(b.planoAgendadoEm)}`}
                      </span>
                    )}
                  </div>
                </div>
                {rowPlano && <span className="text-sm font-semibold text-foreground">{formatBRL(rowValue)}</span>}
              </div>
            );
          }
          const pendPlano = (b.pendente?.plano ?? b.plano) as PlanoSugerido | null;
          const pendPlan = pendPlano ? PLANOS[pendPlano] : null;
          return (
            <div key={b.id} data-testid="agency-billing-row" className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  {avatar(locked)}
                  <div className="min-w-0">
                    <p className="font-medium text-foreground truncate">{b.brand_name || "Marca sem nome"}</p>
                    <p className="text-xs text-muted-foreground">
                      {locked ? (
                        <>Plano {PLANOS[b.plano as PlanoSugerido].name} · <span className="text-green-700">contratado</span></>
                      ) : b.pendente && pendPlan ? (
                        `Plano ${pendPlan.name} · ${formatBRL(pendPlan.monthlyPrice)} por mês`
                      ) : paid ? "Sem plano contratado" : "Escolha o plano"}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 min-w-0">
                  {locked ? (
                    <>
                      {b.saidaAgendadaEm ? (
                        formatDdMm(b.saidaAgendadaEm) !== "" && (
                          <span data-testid="agency-brand-schedule-pill" className={`${SCHEDULE_PILL.leaving} shrink-0 whitespace-nowrap border border-[#EF9F27]`}><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />{`Termina em ${formatDdMm(b.saidaAgendadaEm)}`}</span>
                        )
                      ) : b.planoAgendado ? (
                        formatDdMm(b.planoAgendadoEm) !== "" && (
                          <span data-testid="agency-brand-schedule-pill" className={`${SCHEDULE_PILL.lower} shrink-0 whitespace-nowrap border border-[#85B7EB]`}><CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />{`Plano muda em ${formatDdMm(b.planoAgendadoEm)}`}</span>
                        )
                      ) : null}
                      <span className="text-sm font-semibold text-foreground">{formatBRL(contractedValue(b.id))}</span>
                      {b.pendente && <AgencyPendingChip />}
                      {!b.pendente && (
                        <AgencyBrandManage
                          brand={{ id: b.id, name: b.brand_name, plano: b.plano as PlanoSugerido }}
                          contractedCount={contracted.length}
                          onDone={onManageDone}
                          leavingOn={b.saidaAgendadaEm}
                        />
                      )}
                    </>
                  ) : (
                    <>
                      {!b.pendente && (
                        <Select value={choice[b.id]} onValueChange={(v) => setChoice((p) => ({ ...p, [b.id]: v as PlanoSugerido }))}>
                          <SelectTrigger className="w-full sm:w-64 [&>span]:line-clamp-none" aria-label={`Plano de ${b.brand_name}`}><SelectValue placeholder="Escolher plano" /></SelectTrigger>
                          <SelectContent>
                            {KEYS.map((k) => (
                              <SelectItem key={k} value={k}>
                                {PLANOS[k].name} · {formatBRL(PLANOS[k].monthlyPrice)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                      {paid && b.pendente && <AgencyPendingChip />}
                      {paid && !b.pendente && (
                        <Button size="sm" variant="hero" disabled={busy === b.id} onClick={() => addBrand(b.id)}>
                          {busy === b.id ? <Loader2 className="h-4 w-4 animate-spin" /> : "Incluir"}
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>
              {b.pendente && paid && <AgencyPendingPayment pendente={b.pendente} kind={locked ? "raise" : "new"} brandId={b.id} brandName={b.brand_name} newPlanName={b.pendente.plano ? PLANOS[b.pendente.plano as PlanoSugerido]?.name : undefined} onCancelled={onManageDone} />}
            </div>
          );
        })}
      </Card>
      {paid && <AgencyScheduleBand brands={contracted} onDone={() => onManageDone()} />}
      {overdue && <p className="text-xs text-muted-foreground" data-testid="agency-overdue-brands-note">Assim que a mensalidade for paga, você volta a ajustar as marcas por aqui.</p>}
      </div>

      <AgencyRemovedBrands overdue={overdue} />

      {!(subscribed && !trialCard) && (
      <Card className={`p-5 space-y-2 ${SUMMARY_ACCENT}`} data-testid="agency-quote">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">RESUMO MENSAL</p>
        {trialCard ? (
          <>
            <div className="flex justify-between text-sm"><span className="text-muted-foreground">Subtotal ({trialIncluded.length === 1 ? "1 marca" : `${trialIncluded.length} marcas`})</span><span>{formatBRL(trialQuote.subtotal)}</span></div>
            <div className="flex justify-between text-sm"><span className="text-muted-foreground">Desconto por volume ({trialQuote.discountPct}%)</span><span className="text-green-700">− {formatBRL(trialQuote.discount)}</span></div>
            <div className="flex items-baseline justify-between text-foreground pt-2 border-t border-border"><span className="font-semibold">Total mensal</span><span className={`text-2xl font-bold ${AGENCY_TONES.purple.strong}`}>{formatBRL(trialQuote.total)}</span></div>
            {trialIncluded.length > 0 && (
              <div className="flex items-start gap-3 rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-3" data-testid="agency-trial-firstcharge">
                <CalendarDays className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                <div>
                  <p className="font-medium text-emerald-800">{trialCardDate ? `Primeira cobrança em ${trialCardDate}` : "Primeira cobrança no fim do teste"}</p>
                  <p className="text-sm text-emerald-700">{`Será de ${formatBRL(trialQuote.total)} com as marcas de hoje.`}</p>
                </div>
              </div>
            )}
          </>
        ) : (
          <>
          <div className="flex justify-between text-sm"><span className="text-muted-foreground">Subtotal ({(trialCard || cancelledRunning) && shownCount === 1 ? "1 marca" : `${shownCount} marcas`})</span><span>{formatBRL(shownQuote.subtotal)}</span></div>
          <div className="flex justify-between text-sm"><span className="text-muted-foreground">Desconto por volume ({shownQuote.discountPct}%)</span><span className="text-green-700">− {formatBRL(shownQuote.discount)}</span></div>
          <div className="flex items-baseline justify-between text-foreground pt-2 border-t border-border"><span className="font-semibold">Total mensal</span><span className={`text-2xl font-bold ${AGENCY_TONES.purple.strong}`}>{formatBRL(shownQuote.total)}</span></div>
          </>
        )}
        {trialCard && (
          <p className="text-xs text-muted-foreground pt-2" data-testid="agency-trial-card-note">
            {trialCardDate
              ? `Seu cartão já está cadastrado. A primeira cobrança é em ${trialCardDate}, quando seu teste termina. Até lá, é só aproveitar.`
              : "Seu cartão já está cadastrado. A primeira cobrança acontece quando seu teste termina. Até lá, é só aproveitar."}
          </p>
        )}
        {trialCard && (
          <p className="text-xs text-muted-foreground pt-2" data-testid="agency-trial-edit-note">
            {trialLocked
              ? "Seu teste termina em menos de 24 horas, então as mudanças ficam travadas até a primeira cobrança. Depois dela, é só voltar aqui e ajustar."
              : "Até lá, você pode incluir marcas e trocar planos por aqui, sem custo extra."}
          </p>
        )}
        {!paid && !cancelledRunning && !overdue && !trialCard && (
          <>
            <Button variant="hero" className="w-full mt-3" disabled={!!motivoBloqueio} onClick={() => activate()}>
              {busy === "checkout" ? <Loader2 className="h-4 w-4 animate-spin" /> : cancelledEnded ? "Reativar assinatura da agência" : "Ativar assinatura da agência"}
            </Button>
            {cancelledEnded && (
              <p className="text-xs text-muted-foreground pt-1" data-testid="reactivate-charge-now">A cobrança acontece na hora, sem novo período de teste.</p>
            )}
            {motivoBloqueio && (
              <p className="text-xs text-muted-foreground pt-1" data-testid="activate-block-reason">{motivoBloqueio}</p>
            )}
          </>
        )}
        {paid && !overdue && pending.length === 0 && (
          <p className="text-xs text-muted-foreground pt-2">Todas as marcas estão na assinatura.</p>
        )}
      </Card>
      )}
      </>
      );
      if (cancelledRunning) {
        return (
          <AgencyCancelledFrame
            brandsCount={cancelledBrands.length}
            acessoAte={subStatus.canceladoAcessoAte ?? null}
            nextChange={nextChange}
            leaving={leaving}
            reactivate={cancelledBrands.length > 0 && resumeBrands.length > 0 ? {
              total: resumeQuote.total,
              busy: busy === "checkout",
              onClick: () => reactivate(),
              hasUnplanned: brands.some((b) => !(b.plano ?? b.plano_pretendido)),
            } : undefined}
          >
            {middle}
          </AgencyCancelledFrame>
        );
      }
      if (cancelledEnded) {
        return (
          <>
            <Card className="p-6" data-testid="agency-cancelled-ended">
              <h2 className="text-xl font-bold text-foreground mb-1">Sua assinatura foi cancelada</h2>
              <p className="text-sm text-muted-foreground">Suas marcas e planos continuam guardados. Para voltar, é só reativar.</p>
            </Card>
            {middle}
          </>
        );
      }
      if (!subscribed) return middle;
      return (
        <AgencyBillingFrame
          effectiveStatus={subStatus.effectiveStatus}
          plano={subStatus.plano}
          trialEndsAt={subStatus.trialEndsAt}
          carenciaAte={subStatus.carenciaAte}
          isPaid={subStatus.isPaid}
          statusLoading={subStatus.isLoading}
          awaitingFirstPayment={isAwaitingFirstPayment({ effectiveStatus: subStatus.effectiveStatus, ciclosPagos: subStatus.ciclosPagos, countedPaymentIds: subStatus.countedPaymentIds })}
          brandsCount={trialCard ? trialIncluded.length : firstChargeOverdue ? cancelledBrands.length : contracted.length}
          valorTotal={trialCard ? trialQuote.total : firstChargeOverdue ? (sub?.valor_consolidado ?? cancelledQuote.total) : nextChange ? contractedQuote.total : (sub?.valor_consolidado ?? null)}
          descontoPct={trialCard ? trialQuote.discountPct : firstChargeOverdue ? (sub?.desconto_volume_pct ?? cancelledQuote.discountPct) : nextChange ? contractedQuote.discountPct : (sub?.desconto_volume_pct ?? null)}
          nextChange={nextChange}
          leaving={leaving}
          nextChangeInRow={paid}
          reloadRef={reloadInvoicesRef}
          cancel={{
            ciclosPagos: subStatus.ciclosPagos ?? 0,
            dataVencimento: subStatus.dataVencimento ?? null,
            onCancelled: () => {
              qc.invalidateQueries({ queryKey: ["agency-brands"] });
              qc.invalidateQueries({ queryKey: ["agency-sub"] });
            },
          }}
          onCardUpdated={() => {
            qc.invalidateQueries({ queryKey: ["agency-brands"] });
            qc.invalidateQueries({ queryKey: ["agency-sub"] });
          }}
        >
          {middle}
        </AgencyBillingFrame>
      );
      })()}
      <CpfCnpjDialog
        open={docOpen}
        loading={busy === "checkout"}
        initialError={docError}
        groups={docGroups}
        onConfirm={(collected) => (docMode === "reactivate" ? reactivate(collected) : activate(collected))}
        onCancel={() => { setDocOpen(false); setBusy(null); }}
      />
    </div>
  );
}

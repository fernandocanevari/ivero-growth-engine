import { useContext, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ToastAction } from "@/components/ui/toast";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { PLANOS, formatBRL, type PlanoSugerido } from "@/lib/pricing-rules";
import { readFunctionErrorMessage } from "@/lib/function-error";
import { getBrandScope, invalidateBrandScope, setActiveBrand } from "@/lib/brand-scope";
import { AgencyNextDueContext, AgencyCancelLinkContext } from "@/components/dashboard/AgencySubscriptionOverview";
import { REACTIVATE_BUTTON, formatDdMm } from "@/components/dashboard/agency-billing-theme";
import { useKeepBrand } from "@/components/dashboard/AgencyBrandSchedule";

const KEYS: PlanoSugerido[] = ["presenca", "influencia", "autoridade"];
const RANK: Record<PlanoSugerido, number> = { presenca: 0, influencia: 1, autoridade: 2 };

export const MIN_ONE_BRAND_TEXT = "Esta é a única marca da assinatura, por isso ela não pode ser removida. Para encerrar, é só cancelar a assinatura.";
const QUOTE_ERROR = "Não conseguimos calcular agora. Tente de novo em instantes.";
const CHANGE_FALLBACK = "Não foi possível trocar o plano agora. Tente de novo em instantes.";
const REMOVE_FALLBACK = "Não foi possível remover a marca agora. Tente de novo em instantes.";
const ADD_BRAND_FALLBACK = "Não foi possível incluir a marca agora. Tente de novo em instantes.";

/** "2026-12-05" → "05/12". */
const ddMM = (iso: unknown) => (typeof iso === "string" && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "");

/**
 * Depois de remover a marca ATIVA: o cache de escopo ainda a lista (só recarrega no refresh),
 * então aponta a marca ativa para a primeira marca restante pelo mecanismo existente.
 * Retorna o id escolhido (ou null quando nada mudou).
 */
export async function healActiveBrandAfterRemoval(userId: string | null | undefined, removedBrandId: string): Promise<string | null> {
  if (!userId) return null;
  const before = await getBrandScope();
  if (!before?.isAgency || before.brandId !== removedBrandId) return null;
  invalidateBrandScope();
  const after = await getBrandScope();
  const next = after?.brandId && after.brandId !== removedBrandId ? after.brandId : null;
  if (next) setActiveBrand(userId, next);
  return next;
}

interface Props {
  brand: { id: string; name: string | null; plano: PlanoSugerido };
  contractedCount: number;
  /** A página recarrega; removedBrandId vem só após remoção bem-sucedida. */
  onDone: (r?: { removedBrandId?: string }) => void;
  /** P79: marca desativada — botão "Reativar marca" e diálogo próprio (add_brand); brand.plano = último plano. */
  reactivate?: boolean;
  /** P113: data de saída agendada — o menu só oferece "Manter marca". */
  leavingOn?: string | null;
}

export function AgencyBrandManage({ brand, contractedCount, onDone, reactivate = false, leavingOn = null }: Props) {
  const [dialog, setDialog] = useState<"plan" | "remove" | "reactivate" | null>(null);
  const nextDue = ddMM(useContext(AgencyNextDueContext));
  const openCancel = useContext(AgencyCancelLinkContext);
  const others = KEYS.filter((k) => k !== brand.plano);
  const [plano, setPlano] = useState<PlanoSugerido>(others[0]);
  const [busy, setBusy] = useState(false);
  const name = brand.name || "Marca sem nome";
  const canRemove = contractedCount > 1;
  const { keep, busy: keepBusy } = useKeepBrand(brand.id, name, () => onDone());

  useEffect(() => {
    if (dialog === "plan") setPlano(others[0]);
    if (dialog === "reactivate") setPlano(brand.plano);
  }, [dialog]); // eslint-disable-line react-hooks/exhaustive-deps

  const quotePlano = dialog === "plan" || dialog === "reactivate" ? plano : undefined;
  const quote = useQuery({
    queryKey: ["agency-brand-quote", brand.id, dialog, quotePlano ?? null],
    enabled: dialog !== null,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const body: Record<string, unknown> = { action: "quote", brand_id: brand.id };
      if (quotePlano) body.plano = quotePlano;
      const { data, error } = await supabase.functions.invoke("agency-manage-brand", { body });
      const b = Number(data?.before?.total);
      const a = Number(data?.after?.total);
      if (error || !Number.isFinite(b) || !Number.isFinite(a) || data?.before?.total == null || data?.after?.total == null) throw new Error("quote");
      const current = Number.isFinite(Number(data?.current?.total)) && data?.current?.total != null ? Number(data.current.total) : b;
      const beforePct = Number(data?.before?.discountPct) || 0;
      const currentPct = data?.current?.discountPct != null && Number.isFinite(Number(data.current.discountPct)) ? Number(data.current.discountPct) : beforePct;
      const rawCharge = data?.charge;
      const charge = rawCharge?.kind === "charge" && typeof rawCharge.value === "number" && Number.isFinite(rawCharge.value) && rawCharge.value > 0
        && Number.isInteger(rawCharge.daysLeft) && rawCharge.daysLeft >= 1 && typeof rawCharge.referenceDue === "string"
        ? { kind: "charge" as const, value: rawCharge.value as number, daysLeft: rawCharge.daysLeft as number, referenceDue: rawCharge.referenceDue as string }
        : null;
      const immediate = rawCharge?.kind === "immediate" && Number.isInteger(rawCharge.daysLeft) && rawCharge.daysLeft >= 0
        ? { daysLeft: rawCharge.daysLeft as number }
        : null;
      return { before: b, current, after: a, beforePct, currentPct, afterPct: Number(data?.after?.discountPct) || 0, charge, immediate, forPlano: quotePlano ?? null };
    },
  });

  const raise = RANK[plano] > RANK[brand.plano];
  const quoteReady = !!quote.data;
  const charge = !quote.isFetching && quote.data?.forPlano === plano ? quote.data?.charge : null;
  const immediate = !quote.isFetching && quote.data?.forPlano === plano ? quote.data?.immediate : null;

  const close = () => { if (!busy) setDialog(null); };

  const confirmPlan = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("agency-manage-brand", {
        body: { action: "change_brand_plan", brand_id: brand.id, plano },
      });
      if (error || !data?.ok) throw new Error(await readFunctionErrorMessage(error, data, CHANGE_FALLBACK));
      if (data.mode === "pending_payment") {
        const url = data.invoiceUrl as string | null;
        toast({
          title: "Cobrança gerada",
          description: `Cobrança de ${formatBRL(Number(data.diferenca))} gerada (parte proporcional até o fim do ciclo). O plano novo começa assim que o pagamento for confirmado, até ${ddMM(data.dueDate)}.`,
          action: url ? (
            <ToastAction altText="Pagar agora" onClick={() => window.open(url, "_blank", "noopener,noreferrer")}>Pagar agora</ToastAction>
          ) : undefined,
        });
      } else if (data.mode === "included_now") {
        toast({ title: "Plano atualizado", description: `Ele já vale e entra na cobrança da próxima mensalidade (dia ${ddMM(data.nextDueDate)}).` });
      } else if (data.mode === "lowered_scheduled") {
        const atual = PLANOS[(data.plano ?? brand.plano) as PlanoSugerido]?.name ?? "";
        const novo = PLANOS[(data.planoAgendado ?? plano) as PlanoSugerido]?.name ?? "";
        toast({ title: "Combinado", description: `${name} segue no plano ${atual} até ${ddMM(data.efetivoEm)} e depois passa para ${novo}. A mensalidade cai na próxima cobrança.` });
      } else {
        toast({ title: "Plano atualizado", description: "A nova mensalidade vale a partir da próxima cobrança." });
      }
      setDialog(null);
      onDone();
    } catch (e) {
      toast({ title: "Não foi possível trocar o plano", description: (e as Error).message || CHANGE_FALLBACK, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const confirmRemove = async () => {
    if (busy || !canRemove) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("agency-manage-brand", {
        body: { action: "remove_brand", brand_id: brand.id },
      });
      if (error || !data?.ok) throw new Error(await readFunctionErrorMessage(error, data, REMOVE_FALLBACK));
      const afterTotal = Number.isFinite(Number(data.after?.total)) && data.after?.total != null ? Number(data.after.total) : quote.data?.after ?? 0;
      setDialog(null);
      if (data.mode === "scheduled") {
        // P79: a marca segue ativa até saidaEm — nunca trocar a marca ativa aqui.
        toast({ title: "Combinado", description: `A ${name} continua com você até ${ddMM(data.saidaEm)}. A mensalidade cai para ${formatBRL(afterTotal)} na próxima cobrança.` });
        onDone();
      } else {
        toast({ title: "Marca removida", description: `${name} saiu agora, porque a mensalidade em aberto ainda não tinha sido paga. Sua mensalidade passou a ${formatBRL(afterTotal)}.` });
        onDone({ removedBrandId: brand.id });
      }
    } catch (e) {
      toast({ title: "Não foi possível remover a marca", description: (e as Error).message || REMOVE_FALLBACK, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const confirmReactivate = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("agency-manage-brand", {
        body: { action: "add_brand", brand_id: brand.id, plano },
      });
      if (error || !data?.ok) throw new Error(await readFunctionErrorMessage(error, data, ADD_BRAND_FALLBACK));
      if (data.mode === "pending_payment") {
        const url = data.invoiceUrl as string | null;
        toast({
          title: "Cobrança gerada",
          description: `Cobrança de ${formatBRL(Number(data.diferenca))} gerada (parte proporcional até o fim do ciclo). A marca entra assim que o pagamento for confirmado, até ${ddMM(data.dueDate)}.`,
          action: url ? (
            <ToastAction altText="Pagar agora" onClick={() => window.open(url, "_blank", "noopener,noreferrer")}>Pagar agora</ToastAction>
          ) : undefined,
        });
      } else {
        toast({ title: "Marca reativada", description: `${name} voltou agora, sem cobrança extra, porque faltam poucos dias para a próxima mensalidade.` });
      }
      setDialog(null);
      onDone();
    } catch (e) {
      toast({ title: "Não foi possível incluir", description: (e as Error).message || ADD_BRAND_FALLBACK, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const quoteCell = (v: "before" | "current" | "after") =>
    quote.data ? formatBRL(quote.data[v]) : quote.isFetching ? "Calculando…" : QUOTE_ERROR;
  const rows = (afterLabel: string, opts?: { current?: boolean }) => (
    <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-1.5 text-sm" data-testid="agency-manage-summary">
      <div className="flex items-center justify-between gap-3"><span className="text-muted-foreground">{opts?.current ? "Mensalidade atual" : "Mensalidade hoje"}</span><span className="font-semibold text-foreground">{quoteCell(opts?.current ? "current" : "before")}</span></div>
      <div className="flex items-center justify-between gap-3"><span className="text-muted-foreground">{afterLabel}</span><span className="font-semibold text-foreground">{quoteCell("after")}</span></div>
    </div>
  );

  if (reactivate) {
    const gainsDiscount = quoteReady && quote.data!.afterPct > quote.data!.currentPct;
    return (
      <>
        <Button size="sm" className={REACTIVATE_BUTTON} onClick={() => setDialog("reactivate")}>Reativar marca</Button>
        <Dialog open={dialog === "reactivate"} onOpenChange={(o) => !o && close()}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Reativar a {name}?</DialogTitle>
              <DialogDescription>A marca volta com todo o histórico. Escolha o plano.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <Select value={plano} onValueChange={(v) => setPlano(v as PlanoSugerido)} disabled={busy}>
                <SelectTrigger aria-label="Plano"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {KEYS.map((k) => (
                    <SelectItem key={k} value={k}>{PLANOS[k].name} · {formatBRL(PLANOS[k].monthlyPrice)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {rows(nextDue ? `A partir de ${nextDue}, com a ${name}` : `A partir da próxima cobrança, com a ${name}`, { current: true })}
              {charge && (
                <p className="text-sm text-muted-foreground" data-testid="agency-charge-today">
                  Hoje você paga só a parte proporcional: <span className="font-semibold text-foreground">{formatBRL(charge.value)}</span>{`, ${charge.daysLeft === 1 ? "referente a 1 dia" : `referente aos ${charge.daysLeft} dias`} até ${ddMM(charge.referenceDue)}. A partir daí, a mensalidade já vem com a ${name}.`}
                </p>
              )}
              {immediate && (
                <p className="text-sm text-muted-foreground" data-testid="agency-immediate-today">
                  {immediate.daysLeft >= 2
                    ? `Faltam só ${immediate.daysLeft} dias para a próxima mensalidade, então a ${name} volta agora, sem cobrança extra.`
                    : immediate.daysLeft === 1
                      ? `Falta só 1 dia para a próxima mensalidade, então a ${name} volta agora, sem cobrança extra.`
                      : `A próxima mensalidade vence hoje, então a ${name} volta agora, sem cobrança extra.`}
                </p>
              )}
              {gainsDiscount && (
                <p className="text-sm text-green-700" data-testid="agency-reactivate-discount">Com ela, sua agência passa a ter {quote.data!.afterPct}% de desconto na mensalidade.</p>
              )}
              <p className="text-sm text-muted-foreground">{charge ? "A marca volta assim que o pagamento for confirmado." : immediate ? "A mensalidade nova começa a valer na próxima cobrança." : "Ao confirmar, geramos a cobrança proporcional aos dias que faltam do ciclo. A marca volta assim que o pagamento for confirmado."}</p>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={close} disabled={busy}>Cancelar</Button>
              <Button className={REACTIVATE_BUTTON} onClick={confirmReactivate} disabled={busy || !quoteReady}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Enviando" /> : charge ? `Reativar e pagar ${formatBRL(charge.value)}` : immediate ? "Reativar agora" : "Reativar e pagar"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  const atualNome = PLANOS[brand.plano].name;
  const novoNome = PLANOS[plano].name;
  const lowerText = nextDue
    ? `${name} segue no plano ${atualNome} até ${nextDue}, o fim do ciclo que você já pagou. Depois passa para ${novoNome}. Se você pagar a próxima mensalidade antes, a mudança vale no dia do pagamento.`
    : `${name} segue no plano ${atualNome} até o fim do ciclo que você já pagou. Depois passa para ${novoNome}. Se você pagar a próxima mensalidade antes, a mudança vale no dia do pagamento.`;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="outline" className="gap-1">
            Gerenciar <ChevronDown className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {leavingOn ? (
            <>
              <p className="px-2 pb-1 pt-1.5 text-xs text-muted-foreground">{`A ${name} sai da assinatura em ${formatDdMm(leavingOn)}.`}</p>
              <DropdownMenuItem disabled={keepBusy} onSelect={() => { void keep(); }}>Manter marca</DropdownMenuItem>
            </>
          ) : (<>
          <DropdownMenuItem onSelect={() => setDialog("plan")}>Trocar plano</DropdownMenuItem>
          <DropdownMenuItem
            disabled={!canRemove}
            className="text-destructive focus:bg-destructive/10 focus:text-destructive"
            onSelect={() => canRemove && setDialog("remove")}
          >
            Remover da assinatura
          </DropdownMenuItem>
          {!canRemove && <p className="px-2 pb-2 pt-1 text-xs text-muted-foreground">{MIN_ONE_BRAND_TEXT}</p>}
          {!canRemove && openCancel && (
            <div className="px-2 pb-2">
              <DropdownMenuItem asChild className="p-0 focus:bg-transparent">
                <button type="button" className="text-xs text-primary underline underline-offset-2" data-testid="agency-cancel-link" onClick={() => openCancel()}>Cancelar assinatura</button>
              </DropdownMenuItem>
            </div>
          )}
          </>)}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={dialog === "plan"} onOpenChange={(o) => !o && close()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Trocar o plano de {name}</DialogTitle>
            <DialogDescription className="sr-only">Trocar plano</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground" htmlFor={`novo-plano-${brand.id}`}>Novo plano</label>
              <Select value={plano} onValueChange={(v) => setPlano(v as PlanoSugerido)} disabled={busy}>
                <SelectTrigger id={`novo-plano-${brand.id}`} aria-label="Novo plano"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {others.map((k) => (
                    <SelectItem key={k} value={k}>{PLANOS[k].name} · {formatBRL(PLANOS[k].monthlyPrice)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {rows(nextDue ? `A partir de ${nextDue}` : "A partir da próxima cobrança", { current: true })}
            {raise && charge && (
              <p className="text-sm text-muted-foreground" data-testid="agency-charge-today">
                Hoje você paga só a parte proporcional: <span className="font-semibold text-foreground">{formatBRL(charge.value)}</span>{`, ${charge.daysLeft === 1 ? "referente a 1 dia" : `referente aos ${charge.daysLeft} dias`} até ${ddMM(charge.referenceDue)}. A partir daí, a mensalidade já vem com o plano ${novoNome}.`}
              </p>
            )}
            {raise && immediate && (
              <p className="text-sm text-muted-foreground" data-testid="agency-immediate-today">
                {immediate.daysLeft >= 2
                  ? `Faltam só ${immediate.daysLeft} dias para a próxima mensalidade, então o plano ${novoNome} vale agora, sem cobrança extra.`
                  : immediate.daysLeft === 1
                    ? `Falta só 1 dia para a próxima mensalidade, então o plano ${novoNome} vale agora, sem cobrança extra.`
                    : `A próxima mensalidade vence hoje, então o plano ${novoNome} vale agora, sem cobrança extra.`}
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              {raise
                ? immediate ? "A mensalidade nova começa a valer na próxima cobrança." : "O plano novo começa assim que o pagamento da parte proporcional for confirmado. Vamos gerar essa cobrança agora, com o link para pagar."
                : lowerText}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={busy}>Cancelar</Button>
            <Button variant="hero" onClick={confirmPlan} disabled={busy || !quoteReady}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Enviando" /> : raise ? charge ? `Gerar cobrança de ${formatBRL(charge.value)}` : immediate ? "Trocar plano agora" : "Gerar cobrança" : "Mudar no fim do ciclo"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "remove"} onOpenChange={(o) => !o && close()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remover a {name}?</DialogTitle>
            <DialogDescription className="sr-only">Remover da assinatura</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-foreground">
              {nextDue
                ? `A ${name} continua com você até ${nextDue}, o fim do ciclo que você já pagou. Depois sai da assinatura.`
                : `A ${name} continua com você até o fim do ciclo que você já pagou. Depois sai da assinatura.`}
            </p>
            {rows(nextDue ? `A partir de ${nextDue}` : "A partir da próxima cobrança", { current: true })}
            {quoteReady && quote.data!.currentPct > quote.data!.afterPct && (
              <p className="text-sm text-amber-700" data-testid="agency-remove-discount-lost">
                {`Um aviso: ${nextDue ? `a partir de ${nextDue}` : "a partir da próxima cobrança"}, a agência deixa de ter o desconto de ${quote.data!.currentPct - quote.data!.afterPct}% por volume.`}
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              Nada é devolvido, porque o ciclo já está pago. Se você pagar a próxima mensalidade antes, a marca sai no dia do pagamento.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={busy}>Cancelar</Button>
            <Button variant="destructive" onClick={confirmRemove} disabled={busy || !quoteReady}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Enviando" /> : "Remover no fim do ciclo"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

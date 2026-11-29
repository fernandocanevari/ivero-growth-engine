import { useEffect, useState } from "react";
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

const KEYS: PlanoSugerido[] = ["presenca", "influencia", "autoridade"];
const RANK: Record<PlanoSugerido, number> = { presenca: 0, influencia: 1, autoridade: 2 };

export const MIN_ONE_BRAND_TEXT = "A agência precisa de pelo menos uma marca. Para encerrar tudo, é só cancelar a assinatura.";
const QUOTE_ERROR = "Não conseguimos calcular agora. Tente de novo em instantes.";
const CHANGE_FALLBACK = "Não foi possível trocar o plano agora. Tente de novo em instantes.";
const REMOVE_FALLBACK = "Não foi possível remover a marca agora. Tente de novo em instantes.";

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
}

export function AgencyBrandManage({ brand, contractedCount, onDone }: Props) {
  const [dialog, setDialog] = useState<"plan" | "remove" | null>(null);
  const others = KEYS.filter((k) => k !== brand.plano);
  const [plano, setPlano] = useState<PlanoSugerido>(others[0]);
  const [busy, setBusy] = useState(false);
  const name = brand.name || "Marca sem nome";
  const canRemove = contractedCount > 1;

  useEffect(() => {
    if (dialog === "plan") setPlano(others[0]);
  }, [dialog]); // eslint-disable-line react-hooks/exhaustive-deps

  const quotePlano = dialog === "plan" ? plano : undefined;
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
      return { before: b, after: a };
    },
  });

  const raise = RANK[plano] > RANK[brand.plano];
  const quoteReady = !quote.isFetching && !quote.isError && !!quote.data;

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
      toast({ title: "Marca removida", description: "A marca saiu da assinatura." });
      setDialog(null);
      onDone({ removedBrandId: brand.id });
    } catch (e) {
      toast({ title: "Não foi possível remover a marca", description: (e as Error).message || REMOVE_FALLBACK, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const summary = (
    <div className="rounded-lg border border-border bg-muted/40 p-3 flex items-center justify-between text-sm" data-testid="agency-manage-summary">
      <span className="text-muted-foreground">Mensalidade da agência</span>
      <span className="font-semibold text-foreground">
        {quote.isFetching ? "Calculando…" : quote.isError || !quote.data ? QUOTE_ERROR : `${formatBRL(quote.data.before)} → ${formatBRL(quote.data.after)}`}
      </span>
    </div>
  );

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="outline" className="gap-1">
            Gerenciar <ChevronDown className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuItem onSelect={() => setDialog("plan")}>Trocar plano</DropdownMenuItem>
          <DropdownMenuItem
            disabled={!canRemove}
            className="text-destructive focus:text-destructive"
            onSelect={() => canRemove && setDialog("remove")}
          >
            Remover da assinatura
          </DropdownMenuItem>
          {!canRemove && <p className="px-2 pb-2 pt-1 text-xs text-muted-foreground">{MIN_ONE_BRAND_TEXT}</p>}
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
            {summary}
            <p className="text-sm text-muted-foreground">
              {raise
                ? "O plano novo começa assim que o pagamento da parte proporcional for confirmado. Vamos gerar essa cobrança agora, com o link para pagar."
                : "O plano menor vale a partir de agora e a mensalidade já cai na próxima cobrança. O que você já pagou deste mês não volta como crédito."}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={busy}>{raise ? "Agora não" : "Manter plano"}</Button>
            <Button variant="hero" onClick={confirmPlan} disabled={busy || !quoteReady}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Enviando" /> : raise ? "Gerar cobrança" : `Trocar para ${PLANOS[plano].name}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "remove"} onOpenChange={(o) => !o && close()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remover {name} da assinatura?</DialogTitle>
            <DialogDescription className="sr-only">Remover da assinatura</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {summary}
            <p className="text-sm text-muted-foreground">A marca perde o acesso agora e a mensalidade da agência diminui. O período já pago não é devolvido.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={busy}>Manter marca</Button>
            <Button variant="destructive" onClick={confirmRemove} disabled={busy || !quoteReady}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Enviando" /> : "Remover marca"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

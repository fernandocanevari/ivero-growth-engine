import { useContext, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { PLANOS, formatBRL, type PlanoSugerido } from "@/lib/pricing-rules";
import { readFunctionErrorMessage } from "@/lib/function-error";
import { MIN_ONE_BRAND_TEXT } from "@/components/dashboard/AgencyBrandManage";
import { AgencyCancelLinkContext } from "@/components/dashboard/AgencySubscriptionOverview";

const KEYS: PlanoSugerido[] = ["presenca", "influencia", "autoridade"];
const FALLBACK = "Não foi possível atualizar agora. Tente de novo em instantes.";

interface Props {
  brand: { id: string; name: string | null; plano: string | null; plano_pretendido: string | null };
  inQuoteCount: number;
  locked: boolean;
  onDone: (r?: { removedBrandId?: string }) => void;
  firstChargeDate: string;
}

type Kind = "change" | "add" | "remove";

/** P101: controles da marca no trial com cartão cadastrado (sem cobrança, servidor P100b). */
export function AgencyTrialBrandControls({ brand, inQuoteCount, locked, onDone, firstChargeDate }: Props) {
  const name = brand.name || "Marca sem nome";
  const saved = (brand.plano ?? brand.plano_pretendido) as PlanoSugerido | null;
  const inQuote = !!saved;
  const [pick, setPick] = useState<PlanoSugerido | undefined>(undefined);
  const [busy, setBusy] = useState<Kind | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const openCancel = useContext(AgencyCancelLinkContext);
  const disabled = locked || !!busy;
  const charge = (total: string) =>
    firstChargeDate ? `A primeira cobrança em ${firstChargeDate} será de ${total}.` : `A primeira cobrança será de ${total}.`;

  const run = async (kind: Kind, body: Record<string, unknown>) => {
    if (locked || busy) return;
    setBusy(kind);
    try {
      const { data, error } = await supabase.functions.invoke("agency-manage-brand", { body });
      if (data?.ok === false) {
        toast({ title: "Não foi possível atualizar", description: data.message || FALLBACK, variant: "destructive" });
        return;
      }
      if (error || !data?.ok) {
        toast({ title: "Não foi possível atualizar", description: await readFunctionErrorMessage(error, data, FALLBACK), variant: "destructive" });
        return;
      }
      const total = formatBRL(Number(data.after?.total));
      if (kind === "add") {
        toast({
          title: "Marca incluída",
          description: firstChargeDate
            ? `${name} entrou na assinatura. A primeira cobrança em ${firstChargeDate} será de ${total}.`
            : `${name} entrou na assinatura. A primeira cobrança será de ${total}.`,
        });
        setPick(undefined);
        onDone();
      } else if (kind === "change") {
        toast({ title: "Plano atualizado", description: charge(total) });
        onDone();
      } else {
        setConfirmOpen(false);
        toast({ title: "Marca removida", description: charge(total) });
        onDone({ removedBrandId: brand.id });
      }
    } catch {
      toast({ title: "Não foi possível atualizar", description: FALLBACK, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const removeDisabled = disabled || (inQuote && inQuoteCount <= 1);

  return (
    <div data-testid="agency-trial-controls" className="flex w-full flex-wrap items-center justify-start gap-2 min-w-0 lg:contents">
      <div className="flex w-full flex-wrap items-center justify-start gap-2 min-w-0 lg:col-start-2 lg:row-start-1 lg:w-auto lg:flex-nowrap lg:justify-end">
      <Select
        value={inQuote ? saved! : (pick ?? "")}
        disabled={disabled}
        onValueChange={(v) => {
          if (inQuote) {
            if (v !== saved) run("change", { action: "change_brand_plan", brand_id: brand.id, plano: v });
          } else setPick(v as PlanoSugerido);
        }}
      >
        <SelectTrigger className="w-full sm:w-64 [&>span]:line-clamp-none" aria-label={`Plano de ${name}`}>
          {busy === "change" ? <Loader2 className="h-4 w-4 animate-spin" /> : <SelectValue placeholder="Escolher plano" />}
        </SelectTrigger>
        <SelectContent>
          {KEYS.map((k) => (
            <SelectItem key={k} value={k}>
              {PLANOS[k].name} · {formatBRL(PLANOS[k].monthlyPrice)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!inQuote && (
        <Button size="sm" variant="hero" disabled={disabled || !pick} onClick={() => pick && run("add", { action: "add_brand", brand_id: brand.id, plano: pick })}>
          {busy === "add" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Incluir"}
        </Button>
      )}
      <Button size="sm" variant="outline" disabled={removeDisabled} onClick={() => setConfirmOpen(true)}>
        {busy === "remove" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Remover"}
      </Button>
      </div>
      {inQuote && inQuoteCount <= 1 && <p className="w-full text-left text-xs text-muted-foreground lg:col-span-2 lg:pl-[46px]">{MIN_ONE_BRAND_TEXT}</p>}
      {inQuote && inQuoteCount <= 1 && openCancel && (
        <div className="w-full text-left lg:col-span-2 lg:pl-[46px]"><button type="button" className="text-xs text-primary underline underline-offset-2" data-testid="agency-cancel-link" onClick={openCancel}>Cancelar assinatura</button></div>
      )}
      <Dialog open={confirmOpen} onOpenChange={(o) => !o && !busy && setConfirmOpen(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{`Remover a ${name}?`}</DialogTitle>
            <DialogDescription>A marca sai da assinatura e o valor da primeira cobrança é atualizado. Nada foi cobrado até agora.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={!!busy} onClick={() => setConfirmOpen(false)}>Cancelar</Button>
            <Button variant="destructive" disabled={!!busy || locked} onClick={() => run("remove", { action: "remove_brand", brand_id: brand.id })}>
              {busy === "remove" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Remover"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { invalidateAccessCache } from "@/lib/access-cache";
import { readFunctionErrorMessage } from "@/lib/function-error";
import { PLANOS, formatBRL, type PlanoSugerido } from "@/lib/pricing-rules";
import { KEEP_BUTTON, SCHEDULE_PILL, formatDdMm } from "@/components/dashboard/agency-billing-theme";

const KEEP_FALLBACK = "Não foi possível manter agora. Tente de novo em instantes.";

interface Props {
  brandId: string;
  brandName: string | null;
  plano: string | null;
  saidaAgendadaEm?: string | null;
  planoAgendado?: string | null;
  planoAgendadoEm?: string | null;
  onDone?: () => void;
  fullWidthButton?: boolean;
  afterTotal?: { valor: number; brandsCount: number } | null;
}

const planName = (p: string | null | undefined) => (p && PLANOS[p as PlanoSugerido]?.name) || "";

/** P113: ação "Manter" (keep_brand) compartilhada pelo botão do agendamento e pelo menu Gerenciar. */
export function useKeepBrand(brandId: string, name: string, onDone?: () => void) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const keep = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("agency-manage-brand", {
        body: { action: "keep_brand", brand_id: brandId },
      });
      if (error || !data?.ok) throw new Error(await readFunctionErrorMessage(error, data, KEEP_FALLBACK));
      toast({ title: "Tudo certo", description: `${name} fica com você. A mensalidade volta a ${formatBRL(Number(data.after?.total))}, sem cobrança extra, porque este ciclo já está pago.` });
      qc.invalidateQueries({ queryKey: ["agency-brands"] });
      qc.invalidateQueries({ queryKey: ["agency-sub"] });
      invalidateAccessCache();
      onDone?.();
    } catch (e) {
      toast({ title: "Não foi possível manter", description: (e as Error).message || KEEP_FALLBACK, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };
  return { keep, busy };
}

/** P79: saída ou plano menor agendados para o fim do ciclo pago + "Manter". Nada quando não há agendamento. */
export function AgencyBrandSchedule({ brandId, brandName, plano, saidaAgendadaEm, planoAgendado, planoAgendadoEm, onDone, fullWidthButton = false, afterTotal }: Props) {
  const name = brandName || "Marca sem nome";
  const { keep, busy } = useKeepBrand(brandId, name, onDone);
  const leaving = !!saidaAgendadaEm;
  const lower = !leaving && !!planoAgendado;
  if (!leaving && !lower) return null;
  const d = formatDdMm(leaving ? saidaAgendadaEm : planoAgendadoEm);

  return (
    <div className={`flex items-start gap-3 rounded-xl border p-3 ${leaving ? "border-[#FAC775] bg-[#FFF4DC]" : "border-[#B5D4F4] bg-[#EEF5FD]"}`} data-testid="agency-brand-schedule">
      <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${leaving ? "bg-[#FAC775] text-[#633806]" : "bg-[#B5D4F4] text-[#0C447C]"}`}><CalendarClock className="h-4 w-4" /></span>
      <div className="min-w-0 flex-1 space-y-2">
      <span className={leaving ? `${SCHEDULE_PILL.leaving} border border-[#EF9F27]` : `${SCHEDULE_PILL.lower} border border-[#85B7EB]`}>
        {leaving ? `Termina em ${d}` : `Plano ${planName(planoAgendado)} inicia em ${d}`}
      </span>
      {leaving && afterTotal ? (
        <p className="text-sm text-[#412402]"><b className="font-semibold">A marca {name} continua com você até {d}.</b> Depois disso, a mensalidade passa para <b className="font-semibold">{formatBRL(afterTotal.valor)}</b>, com {afterTotal.brandsCount === 1 ? "1 marca" : `${afterTotal.brandsCount} marcas`}.</p>
      ) : (
      <p className={`text-sm ${leaving ? "text-[#412402]" : "text-[#042C53]"}`}>
        {leaving
          ? "Até lá a marca continua com você. Já na próxima mensalidade não tem mais."
          : `Até lá segue no plano ${planName(plano)}.`}
      </p>
      )}
      <p className={`text-xs ${leaving ? "text-[#854F0B]" : "text-[#185FA5]"}`}>
        {leaving
          ? "Se você pagar a próxima mensalidade antes, a marca sai no dia do pagamento."
          : `Se você pagar a próxima mensalidade antes, o plano ${planName(planoAgendado)} começa no dia do pagamento.`}
      </p>
      <Button variant="outline" size="sm" className={fullWidthButton ? `${KEEP_BUTTON} w-full font-semibold` : KEEP_BUTTON} disabled={busy} onClick={keep}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Enviando" /> : leaving ? "Manter marca" : "Manter o plano atual"}
      </Button>
      </div>
    </div>
  );
}

import { AlertTriangle, CalendarClock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useKeepBrand } from "@/components/dashboard/AgencyBrandSchedule";
import { KEEP_BUTTON, formatDdMm } from "@/components/dashboard/agency-billing-theme";
import { nextCycleSummary } from "@/lib/agency-next-cycle";
import { PLANOS, formatBRL, type PlanoSugerido } from "@/lib/pricing-rules";

type BandBrand = {
  id: string;
  brand_name: string | null;
  plano: string | null;
  saidaAgendadaEm?: string | null;
  planoAgendado?: string | null;
  planoAgendadoEm?: string | null;
};

const planName = (p: string | null | undefined) => (p && PLANOS[p as PlanoSugerido]?.name) || "";

/** P126: avisos de saída/plano menor agendados, fora dos cards de "Todas as marcas". */
export function AgencyScheduleBand({ brands, onDone }: { brands: BandBrand[]; onDone?: () => void }) {
  const scheduled = brands.filter((b) => b.saidaAgendadaEm || b.planoAgendado);
  if (scheduled.length === 0) return null;
  const contracted = brands.filter((b) => !!b.plano);
  const nextChange = nextCycleSummary(contracted);
  const leavingList = contracted.filter((b) => !!b.saidaAgendadaEm);
  const only = leavingList.length === 1 ? leavingList[0] : null;
  const mergedId =
    only && nextChange && nextChange.date === only.saidaAgendadaEm && (only.brand_name ?? "").trim() !== "" ? only.id : null;
  return (
    <div className="space-y-3" data-testid="agency-schedule-band">
      {scheduled.map((b) => (
        <BandRow
          key={b.id}
          b={b}
          onDone={onDone}
          afterTotal={nextChange && mergedId === b.id ? { valor: nextChange.valor, brandsCount: nextChange.brandsCount } : null}
        />
      ))}
    </div>
  );
}

function BandRow({ b, afterTotal, onDone }: { b: BandBrand; afterTotal: { valor: number; brandsCount: number } | null; onDone?: () => void }) {
  const name = b.brand_name || "Marca sem nome";
  const { keep, busy } = useKeepBrand(b.id, name, onDone);
  const leaving = !!b.saidaAgendadaEm;
  const d = formatDdMm(leaving ? b.saidaAgendadaEm : b.planoAgendadoEm);
  return (
    <div
      data-testid="agency-schedule-band-row"
      data-brand-id={b.id}
      className={`flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-center ${leaving ? "border-[#FAC775] bg-[#FFF4DC]" : "border-[#B5D4F4] bg-[#EEF5FD]"}`}
    >
      <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${leaving ? "bg-[#FAC775] text-[#633806]" : "bg-[#B5D4F4] text-[#0C447C]"}`}>
        {leaving ? <AlertTriangle className="h-4 w-4" /> : <CalendarClock className="h-4 w-4" />}
      </span>
      <div className="min-w-0 flex-1">
        {leaving ? (
          afterTotal ? (
            <p className="text-sm text-[#412402]"><b className="font-semibold">A marca {name} continua com você até {d}.</b> Depois disso, a mensalidade passa para <b className="font-semibold">{formatBRL(afterTotal.valor)}</b>, com {afterTotal.brandsCount === 1 ? "1 marca" : `${afterTotal.brandsCount} marcas`}.</p>
          ) : (
            <p className="text-sm text-[#412402]"><b className="font-semibold">A marca {name} continua com você até {d}.</b> Na próxima mensalidade ela não entra mais.</p>
          )
        ) : (
          <p className="text-sm text-[#042C53]"><b className="font-semibold">A marca {name} segue no plano {planName(b.plano)} até {d}.</b> Depois disso, passa para o plano {planName(b.planoAgendado)}.</p>
        )}
        <p className={`text-xs ${leaving ? "text-[#854F0B]" : "text-[#185FA5]"}`}>
          {leaving
            ? "Se você pagar a próxima mensalidade antes, a marca sai no dia do pagamento."
            : `Se você pagar a próxima mensalidade antes, o plano ${planName(b.planoAgendado)} começa no dia do pagamento.`}
        </p>
      </div>
      <Button variant="outline" size="sm" className={`${KEEP_BUTTON} shrink-0 whitespace-nowrap`} disabled={busy} onClick={keep}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Enviando" /> : leaving ? "Manter marca" : "Manter o plano atual"}
      </Button>
    </div>
  );
}

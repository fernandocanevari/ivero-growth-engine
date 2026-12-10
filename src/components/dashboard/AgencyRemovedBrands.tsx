import { useContext } from "react";
import { QueryClientContext, useQueryClient } from "@tanstack/react-query";
import { Archive } from "lucide-react";
import { Card } from "@/components/ui/card";
import { invalidateAccessCache } from "@/lib/access-cache";
import { PLANOS, formatBRL, type PlanoSugerido } from "@/lib/pricing-rules";
import { useRemovedAgencyBrands } from "@/hooks/useRemovedAgencyBrands";
import { AgencyBrandManage } from "@/components/dashboard/AgencyBrandManage";
import { AgencyPendingAction, AgencyPendingPayment } from "@/components/dashboard/AgencyPendingPayment";
import { AGENCY_TONES, REMOVED_AVATAR, SCHEDULE_PILL, brandInitials, formatDdMm, scoreTone } from "@/components/dashboard/agency-billing-theme";

const PILL = "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium";

/** P79: seção "Marcas desativadas". Some por completo sem marcas, carregando ou com erro. */
export function AgencyRemovedBrands({ overdue = false }: { overdue?: boolean }) {
  // Sem QueryClient na árvore (telas isoladas), não há o que buscar.
  if (!useContext(QueryClientContext)) return null;
  return <RemovedBrandsSection overdue={overdue} />;
}

function RemovedBrandsSection({ overdue }: { overdue: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading, isError } = useRemovedAgencyBrands();
  if (isLoading || isError || !data || data.length === 0) return null;
  const onDone = () => {
    qc.invalidateQueries({ queryKey: ["agency-removed-brands"] });
    qc.invalidateQueries({ queryKey: ["agency-brands"] });
    qc.invalidateQueries({ queryKey: ["agency-sub"] });
    invalidateAccessCache();
  };
  return (
    <Card className={`p-6 space-y-4 ${AGENCY_TONES.purple.accent}`} data-testid="agency-removed-brands">
      <div>
        <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          <Archive className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
          Marcas desativadas
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">Saíram da assinatura, mas o histórico de cada uma está guardado.</p>
        {overdue && data.some((b) => !b.pendente) && (
          <p className="mt-2 text-xs text-muted-foreground" data-testid="agency-removed-overdue-note">Assim que a mensalidade for paga, você poderá reativar as marcas.</p>
        )}
      </div>
      <div className="flex flex-col gap-3">
        {data.map((b) => {
          const last = (b.plano && PLANOS[b.plano as PlanoSugerido] ? b.plano : "presenca") as PlanoSugerido;
          const tone = scoreTone(b.score);
          const name = b.brand_name || "Marca sem nome";
          return (
            <div key={b.id} data-testid="agency-removed-row" className="rounded-lg border border-border p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span aria-hidden="true" className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full text-xs font-semibold ${REMOVED_AVATAR}`}>
                    {brandInitials(b.brand_name)}
                  </span>
                  <div className="min-w-0 space-y-1">
                    <p className="font-medium text-foreground truncate">{name}</p>
                    <p className="text-xs text-muted-foreground">
                      Saiu em {formatDdMm(b.removed_at, true)}{b.plano && PLANOS[b.plano as PlanoSugerido] ? ` · último plano: ${PLANOS[b.plano as PlanoSugerido].name}` : ""}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {b.score != null && <span className={`${PILL} ${tone.bg} ${tone.value}`}>Score {b.score}</span>}
                      {b.vitrineTerms > 0 && (
                        <span className={`${PILL} bg-[#FBEAF0] text-[#72243E]`}>{b.vitrineTerms} {b.vitrineTerms === 1 ? "termo" : "termos"} na Vitrine</span>
                      )}
                      {b.pendente && <span className={SCHEDULE_PILL.leaving} data-testid="agency-removed-pending">Aguardando pagamento</span>}
                    </div>
                  </div>
                </div>
                {!b.pendente && !overdue && (
                  <div className="flex flex-col items-end gap-1">
                    <AgencyBrandManage brand={{ id: b.id, name: b.brand_name, plano: last }} contractedCount={0} onDone={onDone} reactivate />
                    <p className="text-xs text-muted-foreground">A partir de {formatBRL(PLANOS[last].monthlyPrice)}/mês</p>
                  </div>
                )}
                {b.pendente && (
                  <div className="flex flex-col items-end gap-1">
                    <AgencyPendingAction pendente={b.pendente} />
                  </div>
                )}
              </div>
              {b.pendente && <AgencyPendingPayment pendente={b.pendente} kind="new" brandId={b.id} brandName={name} onCancelled={onDone} actionInRow />}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

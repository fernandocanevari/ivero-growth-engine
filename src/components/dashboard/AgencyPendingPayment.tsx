import { useContext } from "react";
import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatBRL } from "@/lib/pricing-rules";
import { AGENCY_TONES, STATUS_PILL, formatDdMm } from "@/components/dashboard/agency-billing-theme";
import { AgencyInvoicesContext } from "@/components/dashboard/AgencySubscriptionOverview";
import { AgencyCancelPending } from "@/components/dashboard/AgencyCancelPending";

export interface PendingCharge {
  plano: string | null;
  invoiceUrl: string | null;
  diferenca?: number | null;
  paymentId?: string | null;
}

/** P74: chip discreto de status da cobrança proporcional em aberto. */
export function AgencyPendingChip() {
  return (
    <span className={`${STATUS_PILL.amber} shrink-0`} data-testid="agency-pending-label">
      <AlertCircle size={14} />
      Aguardando pagamento
    </span>
  );
}

function pendingInfo(pendente: PendingCharge) {
  const url = pendente.invoiceUrl || null;
  const valor = typeof pendente.diferenca === "number" && Number.isFinite(pendente.diferenca) ? pendente.diferenca : null;
  const star = valor != null && !!url;
  return { url, valor, star };
}

/** P135b: "Pagar agora" com o valor (com asterisco) centralizado logo abaixo. Só abre o link. */
export function AgencyPendingAction({ pendente }: { pendente: PendingCharge }) {
  const { url, valor, star } = pendingInfo(pendente);
  if (!url) return null;
  return (
    <div className="flex w-full flex-col items-center gap-1 sm:w-auto" data-testid="agency-pending-action">
      <Button size="sm" className={`w-full sm:w-auto shrink-0 ${AGENCY_TONES.purple.solid}`} data-testid="agency-pay-now" onClick={() => window.open(url, "_blank", "noopener,noreferrer")}>
        Pagar agora
      </Button>
      {star && valor != null && <p className="text-xs text-muted-foreground text-center" data-testid="agency-pending-value">{formatBRL(valor)}*</p>}
    </div>
  );
}

/** P73/P74: bloco "Falta só o pagamento" + "Pagar agora" sempre visível. Só abre o link; não altera dados. */
export function AgencyPendingPayment({ pendente, kind, brandName, newPlanName, actionInRow = false, brandId, onCancelled }: { pendente: PendingCharge; kind: "new" | "raise"; brandName?: string | null; newPlanName?: string | null; actionInRow?: boolean; brandId?: string | null; onCancelled?: () => void }) {
  const { url, valor, star } = pendingInfo(pendente);
  const help = !url
    ? "Abra o Histórico de faturas, logo abaixo, para pagar."
    : kind === "new"
      ? "É a parte proporcional até o fim do ciclo. Assim que for confirmado, a marca entra na assinatura."
      : "É a diferença proporcional até o fim do ciclo. Assim que for confirmado, o novo plano passa a valer.";
  const raiseText = kind === "raise" && brandName && newPlanName;
  const amountText = star
    ? raiseText
      ? `Falta só o pagamento para ${brandName} passar para o plano ${newPlanName}.`
      : "Falta só o pagamento"
    : valor != null
      ? raiseText
        ? `Falta só o pagamento de ${formatBRL(valor)} para ${brandName} passar para o plano ${newPlanName}.`
        : `Falta só o pagamento de ${formatBRL(valor)}`
      : "Falta só o pagamento";
  const invoices = useContext(AgencyInvoicesContext);
  const inv = pendente.paymentId ? invoices.find((i) => i.id === pendente.paymentId) : undefined;
  const deadline = inv && inv.status === "PENDING" && url ? formatDdMm(inv.dueDate) : "";
  return (
    <div className="mt-3 flex flex-col gap-3 rounded-lg bg-[#FAEEDA] p-3 sm:flex-row sm:items-center sm:justify-between" data-testid="agency-pending-block">
      <div className="min-w-0">
        {amountText !== "Falta só o pagamento" && (
          <p className="text-sm font-medium text-[#633806] break-words" data-testid="agency-pending-amount">
            {amountText}
          </p>
        )}
        {deadline && <p className="text-xs text-[#633806]" data-testid="agency-pending-deadline">Pague até {deadline}. Se passar do prazo, o pedido expira e você pode pedir de novo.</p>}
        <p className="text-xs text-[#854F0B]" data-testid="agency-pending-help">{star ? `* ${help}` : help}</p>
        {brandId && onCancelled && pendente.paymentId && (
          <AgencyCancelPending brandId={brandId} brandName={brandName ?? "marca"} valor={pendente.diferenca ?? null} onDone={onCancelled} />
        )}
      </div>
      {!actionInRow && <AgencyPendingAction pendente={pendente} />}
    </div>
  );
}

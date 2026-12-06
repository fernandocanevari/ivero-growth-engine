import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatBRL } from "@/lib/pricing-rules";
import { AGENCY_TONES, STATUS_PILL } from "@/components/dashboard/agency-billing-theme";

export interface PendingCharge {
  plano: string | null;
  invoiceUrl: string | null;
  diferenca?: number | null;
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

/** P73/P74: bloco "Falta só o pagamento" + "Pagar agora" sempre visível. Só abre o link; não altera dados. */
export function AgencyPendingPayment({ pendente, kind, brandName, newPlanName }: { pendente: PendingCharge; kind: "new" | "raise"; brandName?: string | null; newPlanName?: string | null }) {
  const url = pendente.invoiceUrl || null;
  const valor = typeof pendente.diferenca === "number" && Number.isFinite(pendente.diferenca) ? pendente.diferenca : null;
  const star = valor != null && !!url;
  const help = !url
    ? "Abra o Histórico de faturas, logo abaixo, para pagar."
    : kind === "new"
      ? "É a parte proporcional até o fim do ciclo. Assim que for confirmado, a marca entra na assinatura."
      : "É a diferença proporcional até o fim do ciclo. Assim que for confirmado, o novo plano passa a valer.";
  const mark = star ? "*" : "";
  return (
    <div className="mt-3 flex flex-col gap-3 rounded-lg bg-muted/50 p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground break-words" data-testid="agency-pending-amount">
          {valor != null
            ? kind === "raise" && brandName && newPlanName
              ? `Falta só o pagamento de ${formatBRL(valor)}${mark} para ${brandName} passar para o plano ${newPlanName}.`
              : `Falta só o pagamento de ${formatBRL(valor)}${mark}`
            : "Falta só o pagamento"}
        </p>
        <p className="text-xs text-muted-foreground" data-testid="agency-pending-help">{star ? `* ${help}` : help}</p>
      </div>
      {url && (
        <Button size="sm" className={`w-full sm:w-auto shrink-0 ${AGENCY_TONES.purple.solid}`} data-testid="agency-pay-now" onClick={() => window.open(url, "_blank", "noopener,noreferrer")}>
          Pagar agora
        </Button>
      )}
    </div>
  );
}

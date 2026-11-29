import { Button } from "@/components/ui/button";
import { formatBRL } from "@/lib/pricing-rules";

export interface PendingCharge {
  plano: string | null;
  invoiceUrl: string | null;
  diferenca?: number | null;
}

/** P73: status + "Pagar agora" sempre visível para a cobrança proporcional em aberto. Só abre o link; não altera dados. */
export function AgencyPendingPayment({ pendente }: { pendente: PendingCharge }) {
  const url = pendente.invoiceUrl || null;
  const valor = typeof pendente.diferenca === "number" && Number.isFinite(pendente.diferenca) ? pendente.diferenca : null;
  const label = !url
    ? "Aguardando pagamento · veja em Histórico de faturas"
    : valor != null
      ? `Aguardando pagamento de ${formatBRL(valor)}`
      : "Aguardando pagamento";
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 min-w-0">
      <span className="text-xs font-medium text-muted-foreground break-words" data-testid="agency-pending-label">{label}</span>
      {url && (
        <Button size="sm" variant="hero" data-testid="agency-pay-now" onClick={() => window.open(url, "_blank", "noopener,noreferrer")}>
          Pagar agora
        </Button>
      )}
    </div>
  );
}

export function AgencyPendingHelp({ kind }: { kind: "new" | "raise" }) {
  return (
    <p className="text-xs text-muted-foreground" data-testid="agency-pending-help">
      {kind === "new"
        ? "Assim que o pagamento for confirmado, a marca entra na assinatura."
        : "Assim que o pagamento for confirmado, o novo plano passa a valer."}
    </p>
  );
}

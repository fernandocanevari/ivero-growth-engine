/**
 * P157 — primeira mensalidade não paga: inadimplente sem nenhum ciclo pago e
 * sem pagamento contado (mesma regra "nunca pagou" do servidor).
 */
export function isAwaitingFirstPayment(s: {
  effectiveStatus?: string | null;
  ciclosPagos?: number | null;
  countedPaymentIds?: string[] | null;
}): boolean {
  return s.effectiveStatus === "inadimplente" && s.ciclosPagos === 0 && (s.countedPaymentIds ?? []).length === 0;
}

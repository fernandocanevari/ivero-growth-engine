// Decisão pura do fim de acesso no cancelamento (testável sem rede).
//
// Teste grátis (status 'trial' sem nenhum pagamento contado): o acesso termina
// no fim do teste, nunca depois. Como o guarda de acesso lê data_vencimento
// para assinaturas canceladas, gravamos data_vencimento = trial_ends_at.
// Sem data de fim válida ou com o teste já vencido, o acesso termina agora.
//
// Assinatura paga (ao menos um pagamento contado): nada muda — acesso até o
// data_vencimento já gravado.

export interface CancelAccessRow {
  status: string | null;
  trial_ends_at: string | null;
  data_vencimento: string | null;
  ciclos_pagos: number | null;
  counted_payment_ids?: string[] | null;
  carencia_ate?: string | null;
}

export interface CancelAccessDecision {
  /** Cancelamento durante o teste grátis, sem pagamento contado. */
  isTrial: boolean;
  /** Data-limite do acesso devolvida ao cliente. */
  accessUntil: string | null;
  /** Valor a gravar em data_vencimento; undefined = manter o atual. */
  dataVencimento?: string;
  /** Teste sem data válida ou já vencido: o acesso termina agora. */
  endsNow: boolean;
  /** P154: inadimplente que nunca pagou; acesso até o fim da carência. */
  neverPaidOverdue?: boolean;
}

export function decideCancelAccess(row: CancelAccessRow, now: Date = new Date()): CancelAccessDecision {
  const ciclosPagos = Number(row.ciclos_pagos ?? 0);
  const counted = Array.isArray(row.counted_payment_ids) ? row.counted_payment_ids.length : 0;
  const isTrial = row.status === "trial" && ciclosPagos === 0 && counted === 0;

  // P154: primeira cobrança falhou (nunca pagou): acesso até o fim da
  // carência; sem carência válida ou já encerrada, o acesso termina agora.
  if (!isTrial && (row.status === "inadimplente" || row.status === "atrasado") && ciclosPagos === 0 && counted === 0) {
    const graceMs = row.carencia_ate ? new Date(row.carencia_ate).getTime() : NaN;
    if (!Number.isNaN(graceMs) && graceMs > now.getTime()) {
      return { isTrial: false, accessUntil: row.carencia_ate!, dataVencimento: row.carencia_ate!, endsNow: false, neverPaidOverdue: true };
    }
    const nowIsoGrace = now.toISOString();
    return { isTrial: false, accessUntil: nowIsoGrace, dataVencimento: nowIsoGrace, endsNow: true, neverPaidOverdue: true };
  }

  if (!isTrial) {
    return {
      isTrial: false,
      accessUntil: row.data_vencimento ?? row.trial_ends_at ?? null,
      endsNow: false,
    };
  }

  const endMs = row.trial_ends_at ? new Date(row.trial_ends_at).getTime() : NaN;
  if (!Number.isNaN(endMs) && endMs > now.getTime()) {
    return { isTrial: true, accessUntil: row.trial_ends_at, dataVencimento: row.trial_ends_at!, endsNow: false };
  }
  const nowIso = now.toISOString();
  return { isTrial: true, accessUntil: nowIso, dataVencimento: nowIso, endsNow: true };
}

/**
 * Evidência de que a linha (não cancelada) passou por um checkout pago e,
 * portanto, TEM de existir uma assinatura com cartão no Asaas: checkout
 * concluído, status ativo, ciclo pago/pagamento contado ou marcador de
 * retomada paga. Usada pelo cancelamento fail-closed e pelo change_plan.
 */
export function hasPaidCheckoutEvidence(row: {
  status: string | null;
  checkout_context?: unknown;
  ciclos_pagos?: number | null;
  counted_payment_ids?: string[] | null;
}): boolean {
  const ctx = (row.checkout_context ?? {}) as Record<string, unknown>;
  return row.status !== "cancelado" && (
    ctx.completed === true ||
    row.status === "ativo" ||
    Number(row.ciclos_pagos ?? 0) > 0 ||
    (Array.isArray(row.counted_payment_ids) && row.counted_payment_ids.length > 0) ||
    !!ctx.resumePaidUntil
  );
}

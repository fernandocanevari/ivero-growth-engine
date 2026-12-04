import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { accessBrands, type Link } from "../_shared/agency-schedule.ts";
import { highestPlan, quoteAgency } from "../_shared/agency-pricing.ts";
import type { WebhookAsaas } from "./agency-upgrade-payment.ts";
import { brandsLabel } from "../_shared/agency-labels.ts";

export interface TurnoverLink extends Link { id: string }
export interface TurnoverSubscription { id: string; user_id: string; asaas_subscription_id: string | null }
type Result = { error?: string | null; rows?: number };
export interface AgencyTurnoverStore {
  subscription(providerId: string): Promise<TurnoverSubscription | null>;
  accountType(userId: string): Promise<string | null>;
  links(userId: string): Promise<TurnoverLink[]>;
  applyDeparture(id: string, dueDate: string): Promise<Result>;
  applyLowerPlan(id: string, dueDate: string, scheduledPlan: string, scheduledDate: string): Promise<Result>;
  updateSubscription(id: string, patch: Record<string, unknown>): Promise<Result>;
}
export type TurnoverPayment = { id?: string; subscription?: string; dueDate?: string | null; externalReference?: string | null };

/** Best effort only: turnover never changes the webhook's response. */
export async function handleAgencyCycleTurnover(
  store: AgencyTurnoverStore, asaas: WebhookAsaas | null, event: string, payment: TurnoverPayment,
): Promise<void> {
  let userId: string | null = null;
  let assinaturaId: string | null = null;
  try {
    if (!["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"].includes(event) || !payment.subscription ||
      !payment.dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(payment.dueDate) ||
      /^(prorata|agency-prorata|penalty|fidelity|fidelidade):/i.test(payment.externalReference ?? "")) return;
    const sub = await store.subscription(payment.subscription);
    if (!sub || sub.asaas_subscription_id !== payment.subscription) return;
    userId = sub.user_id; assinaturaId = sub.id;
    if (await store.accountType(userId) !== "agency") return;
    const links = await store.links(userId);
    let applied = 0;
    for (const l of links) {
      let result: Result | null = null;
      if (l.saida_agendada_em && l.saida_agendada_em <= payment.dueDate) {
        result = await store.applyDeparture(l.id, payment.dueDate);
      } else if (l.plano_agendado && l.plano_agendado_em && l.plano_agendado_em <= payment.dueDate) {
        result = await store.applyLowerPlan(l.id, payment.dueDate, l.plano_agendado, l.plano_agendado_em);
      }
      if (result?.error) throw new Error(result.error);
      applied += result?.rows ?? 0;
    }
    if (!applied) return;
    const brands = accessBrands(await store.links(userId));
    const quote = quoteAgency(brands, "mensal");
    const updated = await store.updateSubscription(sub.id, {
      plano: highestPlan(brands.map((b) => b.plano)), valor_consolidado: quote.total, desconto_volume_pct: quote.discountPct,
    });
    if (updated.error || updated.rows === 0) throw new Error(updated.error ?? "0 linhas na assinatura");
    if (!asaas) throw new Error("chave Asaas ausente");
    const path = `/subscriptions/${encodeURIComponent(payment.subscription)}`;
    const current = await asaas(path);
    const skipPut = current.ok && current.json?.value != null && Number(current.json.value) === quote.total;
    if (!skipPut) {
      const put = await asaas(path, { method: "PUT", body: JSON.stringify({ value: quote.total, updatePendingPayments: true, description: `Ivero — Agência (${brandsLabel(brands.length)})` }) });
      if (!put.ok) throw new Error(`Asaas PUT HTTP ${put.status}`);
    }
    console.log("agency-cycle-turnover applied", JSON.stringify({ userId, assinaturaId, paymentId: payment.id, dueDate: payment.dueDate, applied, total: quote.total }));
  } catch (error) {
    console.error("ALERTA agência: virada de ciclo não aplicada", JSON.stringify({ userId, assinaturaId, subscriptionId: payment.subscription, paymentId: payment.id, error: error instanceof Error ? error.message : String(error) }));
  }
}

export function supabaseAgencyTurnoverStore(db: SupabaseClient): AgencyTurnoverStore {
  const rows = (r: { data: unknown; error: { message: string } | null }): Result => ({ error: r.error?.message, rows: Array.isArray(r.data) ? r.data.length : 0 });
  return {
    async subscription(providerId) {
      const { data, error } = await db.from("assinaturas").select("id, user_id, asaas_subscription_id").eq("asaas_subscription_id", providerId).limit(1).maybeSingle();
      if (error) throw error;
      return data as TurnoverSubscription | null;
    },
    async accountType(userId) {
      const { data, error } = await db.from("profiles").select("account_type").eq("user_id", userId).maybeSingle();
      if (error) throw error;
      return data?.account_type ?? null;
    },
    async links(userId) {
      const { data, error } = await db.from("agency_brands").select("id, brand_id, plano, status, saida_agendada_em, plano_agendado, plano_agendado_em").eq("agency_user_id", userId);
      if (error) throw error;
      return (data ?? []) as TurnoverLink[];
    },
    async applyDeparture(id, dueDate) {
      return rows(await db.from("agency_brands").update({ status: "removido", saida_agendada_em: null })
        .eq("id", id).not("saida_agendada_em", "is", null).lte("saida_agendada_em", dueDate).select("id"));
    },
    async applyLowerPlan(id, dueDate, scheduledPlan, scheduledDate) {
      return rows(await db.from("agency_brands").update({ plano: scheduledPlan, plano_agendado: null, plano_agendado_em: null })
        .eq("id", id).not("plano_agendado_em", "is", null).lte("plano_agendado_em", dueDate)
        .eq("plano_agendado_em", scheduledDate).eq("plano_agendado", scheduledPlan).is("saida_agendada_em", null).select("id"));
    },
    async updateSubscription(id, patch) {
      return rows(await db.from("assinaturas").update(patch).eq("id", id).select("id"));
    },
  };
}
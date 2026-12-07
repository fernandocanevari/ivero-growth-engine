import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { WebhookAsaas } from "./agency-upgrade-payment.ts";

export interface AgencyOverdueStore {
  agencyOf(assinaturaId: string): Promise<string | null>;
  pendingCharges(agencyUserId: string): Promise<{ linkId: string; paymentId: string }[]>;
  clearIfPending(linkId: string, paymentId: string): Promise<{ error?: string | null; rows?: number }>;
}

export async function expireAgencyPendingOnOverdue(
  store: AgencyOverdueStore, asaas: WebhookAsaas | null, assinaturaId: string,
): Promise<{ expired: number; failed: number }> {
  const agencyUserId = await store.agencyOf(assinaturaId);
  if (!agencyUserId) return { expired: 0, failed: 0 };
  const charges = await store.pendingCharges(agencyUserId);
  if (!charges.length) return { expired: 0, failed: 0 };
  if (!asaas) {
    for (const { linkId, paymentId } of charges) {
      console.error("ALERTA agência: cobrança pendente não cancelada no vencimento da mensalidade (chave do Asaas ausente)", JSON.stringify({ linkId, paymentId }));
    }
    return { expired: 0, failed: charges.length };
  }

  let expired = 0;
  let failed = 0;
  for (const { linkId, paymentId } of charges) {
    try {
      const del = await asaas(`/payments/${encodeURIComponent(paymentId)}`, { method: "DELETE" });
      if (!del.ok && del.status !== 404) {
        console.error("ALERTA agência: cobrança pendente não cancelada no vencimento da mensalidade", JSON.stringify({ linkId, paymentId, status: del.status }));
        failed++;
        continue;
      }
      const clear = await store.clearIfPending(linkId, paymentId);
      if (clear.error || clear.rows === 0) {
        console.error("ALERTA agência: cobrança pendente não limpa no vencimento da mensalidade", JSON.stringify({ linkId, paymentId, error: clear.error ?? "0 linhas" }));
        failed++;
        continue;
      }
      expired++;
    } catch (error) {
      console.error("ALERTA agência: cobrança pendente não cancelada no vencimento da mensalidade", JSON.stringify({ linkId, paymentId, error: String(error) }));
      failed++;
    }
  }
  if (expired > 0) console.log("[asaas-webhook] agência: cobranças pendentes canceladas por mensalidade vencida", assinaturaId, expired);
  return { expired, failed };
}

export function supabaseAgencyOverdueStore(db: SupabaseClient): AgencyOverdueStore {
  return {
    async agencyOf(assinaturaId) {
      const { data, error } = await db.from("assinaturas").select("user_id").eq("id", assinaturaId).maybeSingle();
      if (error) throw new Error(error.message);
      return data?.user_id ?? null;
    },
    async pendingCharges(agencyUserId) {
      const { data, error } = await db.from("agency_brands").select("id, upgrade_pendente_payment_id")
        .eq("agency_user_id", agencyUserId).not("upgrade_pendente_payment_id", "is", null);
      if (error) throw new Error(error.message);
      return (data ?? []).filter((row) => typeof row.upgrade_pendente_payment_id === "string")
        .map((row) => ({ linkId: row.id, paymentId: row.upgrade_pendente_payment_id }));
    },
    async clearIfPending(linkId, paymentId) {
      const { data, error } = await db.from("agency_brands").update({
        upgrade_pendente_plano: null, upgrade_pendente_diferenca: null, upgrade_pendente_payment_id: null,
        upgrade_pendente_invoice_url: null, upgrade_pendente_em: null, upgrade_ultimo_payment_id: paymentId,
      }).eq("id", linkId).eq("upgrade_pendente_payment_id", paymentId).select("id");
      return { error: error?.message ?? null, rows: Array.isArray(data) ? data.length : 0 };
    },
  };
}
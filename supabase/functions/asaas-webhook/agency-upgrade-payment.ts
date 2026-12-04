// P69 — cobrança proporcional de agência ("prorata:<assinatura>:agency:<marca>:<ts>").
// Espelha upgrade-payment.ts: a marca nova / o plano maior só vale depois que
// ESTA cobrança é paga. Casa SOMENTE por agency_brands.upgrade_pendente_payment_id;
// sem pendência → null e o index responde como hoje (avulsa ignorada).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { asaasApiKey, asaasBaseUrl } from "../_shared/asaas.ts";
import { quoteAgency, highestPlan } from "../_shared/agency-pricing.ts";
import { type PlanoKey } from "../_shared/pricing.ts";
import { billingBrands, accessBrands, type Link } from "../_shared/agency-schedule.ts";
import { brandsLabel } from "../_shared/agency-labels.ts";

export const AGENCY_UPGRADE_REF_RE = /^prorata:[0-9a-f-]{36}:agency:[0-9a-f-]{36}(?::\d+)?$/i;
export const AGENCY_UPGRADE_EVENTS = new Set(["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED", "PAYMENT_OVERDUE", "PAYMENT_DELETED"]);
export const isAgencyUpgradeRef = (ref: unknown) => typeof ref === "string" && AGENCY_UPGRADE_REF_RE.test(ref);

const PLAN_RANK: Record<string, number> = { presenca: 1, influencia: 2, autoridade: 3 };
const CLEAR = {
  upgrade_pendente_plano: null, upgrade_pendente_diferenca: null, upgrade_pendente_payment_id: null,
  upgrade_pendente_invoice_url: null, upgrade_pendente_em: null,
};

export interface PendingLink { id: string; agency_user_id: string; brand_id: string; plano: string | null; status: string; upgrade_pendente_plano: string | null }
type Res = { error?: string | null; rows?: number };
export interface AgencyWebhookStore {
  findPending(paymentId: string): Promise<{ data: PendingLink | null; error?: string | null }>;
  activeLinks(agencyId: string): Promise<Link[]>;
  subscription(agencyId: string): Promise<{ id: string; status?: string | null; ciclo_contratado: string | null; asaas_subscription_id: string | null } | null>;
  /** UPDATE ... WHERE id AND upgrade_pendente_payment_id = paymentId. */
  updateLinkIfPending(linkId: string, paymentId: string, patch: Record<string, unknown>): Promise<Res>;
  updateSubscription(subId: string, patch: Record<string, unknown>): Promise<Res>;
}
export type WebhookAsaas = (path: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: Record<string, any> | null; text: string }>;
export type AgencyUpgradeResult = { status: number; body: Record<string, unknown> };

export async function handleAgencyUpgradePayment(
  store: AgencyWebhookStore, asaas: WebhookAsaas | null, event: string, paymentId: string,
): Promise<AgencyUpgradeResult | null> {
  if (!paymentId) return null;
  const found = await store.findPending(paymentId);
  if (found.error) return { status: 500, body: { error: found.error } };
  const link = found.data;
  if (!link) return null;
  const clear = () => store.updateLinkIfPending(link.id, paymentId, { ...CLEAR, upgrade_ultimo_payment_id: paymentId });

  if (event === "PAYMENT_CONFIRMED" || event === "PAYMENT_RECEIVED") {
    const permanent = (reason: string): AgencyUpgradeResult => {
      console.error("ALERTA agência paga sem promoção:", JSON.stringify({ linkId: link.id, brandId: link.brand_id, paymentId, reason }));
      return { status: 200, body: { received: true, ignored: "agency_upgrade_not_applied" } };
    };
    const pedido = PLAN_RANK[String(link.upgrade_pendente_plano ?? "")] ?? 0;
    const atual = link.status === "ativo" ? (PLAN_RANK[String(link.plano ?? "")] ?? 0) : 0;
    if (pedido > 0 && atual >= pedido) {
      console.error("ALERTA agência: pago depois do plano já liberado", JSON.stringify({ linkId: link.id, paymentId }));
      const c = await clear();
      if (c.error) console.error("ALERTA agência: pendência não limpa", link.id, paymentId, c.error);
      return { status: 200, body: { received: true, ignored: "agency_plan_already_held" } };
    }
    if (pedido === 0) return permanent("sem_upgrade_pendente_plano");
    const sub = await store.subscription(link.agency_user_id);
    // P72: pago depois do cancelamento (ou sem assinatura no Asaas): nada é
    // promovido nem enviado ao Asaas; o pedido é encerrado para devolução manual.
    if (!sub || sub.status === "cancelado" || !sub.asaas_subscription_id) {
      console.error("ALERTA agência: pagamento recebido depois do cancelamento (devolver manualmente)", JSON.stringify({ linkId: link.id, brandId: link.brand_id, assinaturaId: sub?.id ?? null, paymentId }));
      const c = await clear();
      if (c.error) console.error("ALERTA agência: pendência não limpa", link.id, paymentId, c.error);
      return { status: 200, body: { received: true, ignored: "agency_subscription_cancelled" } };
    }
    if (!asaas) return permanent("chave_asaas_ausente");

    // Total novo calculado do BANCO agora (marcas ativas com plano + esta marca no plano pedido).
    const links = (await store.activeLinks(link.agency_user_id)).filter((l) => l.brand_id !== link.brand_id);
    const brands = billingBrands(links);
    brands.push({ brand_id: link.brand_id, plano: link.upgrade_pendente_plano as PlanoKey });
    const access = accessBrands(links);
    access.push({ brand_id: link.brand_id, plano: link.upgrade_pendente_plano as PlanoKey });
    const quote = quoteAgency(brands, "mensal") /* agência é só mensal */;
    const subPath = `/subscriptions/${encodeURIComponent(sub.asaas_subscription_id)}`;

    let skipPut = false;
    try {
      const cur = await asaas(subPath);
      skipPut = cur.ok && cur.json?.value != null && Number(cur.json.value) === quote.total;
    } catch { skipPut = false; }
    if (!skipPut) {
      try {
        const res = await asaas(subPath, {
          method: "PUT",
          body: JSON.stringify({ value: quote.total, updatePendingPayments: true, description: `Ivero — Agência (${brandsLabel(brands.length)})` }),
        });
        if (!res.ok) {
          if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) return permanent(`asaas_put_http_${res.status}: ${res.text.slice(0, 300)}`);
          console.error("[asaas-webhook] agência: PUT /subscriptions falhou", res.status, link.id, res.text.slice(0, 300));
          return { status: 500, body: { error: "agency_upgrade_put_failed" } };
        }
      } catch (err) {
        console.error("[asaas-webhook] agência: PUT /subscriptions erro", link.id, (err as Error).message);
        return { status: 500, body: { error: "agency_upgrade_put_failed" } };
      }
    }

    const up = await store.updateLinkIfPending(link.id, paymentId, {
      plano: link.upgrade_pendente_plano, plano_pretendido: null, status: "ativo", ...CLEAR, upgrade_ultimo_payment_id: paymentId,
    });
    if (up.error) {
      console.error("[asaas-webhook] agência: erro ao promover marca", link.id, up.error);
      return { status: 500, body: { error: up.error } };
    }
    if (!up.rows) {
      console.log("[asaas-webhook] agência: já processado, nada muda", event, paymentId, link.id);
      return { status: 200, body: { received: true, ignored: "already_applied" } };
    }
    const s = await store.updateSubscription(sub.id, {
      plano: highestPlan(access.map((b) => b.plano)), valor_consolidado: quote.total, desconto_volume_pct: quote.discountPct,
    });
    if (s.error || !s.rows) {
      // A marca já foi promovida e o Asaas já cobra o total: reenvio não casaria mais.
      console.error("ALERTA agência: assinatura-mãe não atualizada após promoção", JSON.stringify({ linkId: link.id, assinaturaId: sub.id, paymentId, total: quote.total, error: s.error ?? "0 linhas" }));
    }
    console.log("[asaas-webhook] agência: marca promovida", link.id, link.upgrade_pendente_plano, paymentId);
    return { status: 200, body: { received: true, agency_upgrade: "applied" } };
  }

  // PAYMENT_OVERDUE / PAYMENT_DELETED: pedido expirou; marca e mensalidade ficam como estavam.
  if (event === "PAYMENT_OVERDUE") {
    if (!asaas) console.error("[asaas-webhook] agência expirada: chave ausente, cobrança não removida", paymentId);
    else {
      try {
        const del = await asaas(`/payments/${encodeURIComponent(paymentId)}`, { method: "DELETE" });
        if (!del.ok && del.status !== 404) console.error("[asaas-webhook] agência expirada: DELETE falhou", del.status, paymentId);
      } catch (err) {
        console.error("[asaas-webhook] agência expirada: DELETE erro", paymentId, (err as Error).message);
      }
    }
  }
  const c = await clear();
  if (c.error) return { status: 500, body: { error: c.error } };
  console.log("[asaas-webhook] agência: pedido expirado", link.id, paymentId);
  return { status: 200, body: { received: true, agency_upgrade: "expired" } };
}

export function supabaseAgencyWebhookStore(db: SupabaseClient): AgencyWebhookStore {
  const rows = (r: { data: unknown; error: { message: string } | null }) => ({ error: r.error?.message ?? null, rows: Array.isArray(r.data) ? r.data.length : 0 });
  return {
    async findPending(paymentId) {
      const { data, error } = await db.from("agency_brands")
        .select("id, agency_user_id, brand_id, plano, status, upgrade_pendente_plano")
        .eq("upgrade_pendente_payment_id", paymentId).maybeSingle();
      return { data: data as PendingLink | null, error: error?.message ?? null };
    },
    async activeLinks(agencyId) {
      const { data } = await db.from("agency_brands").select("brand_id, plano, status, saida_agendada_em, plano_agendado, plano_agendado_em").eq("agency_user_id", agencyId).eq("status", "ativo");
      return (data ?? []) as never;
    },
    async subscription(agencyId) {
      const { data } = await db.from("assinaturas").select("id, status, ciclo_contratado, asaas_subscription_id")
        .eq("user_id", agencyId).order("created_at", { ascending: false }).limit(1).maybeSingle();
      return data as never;
    },
    async updateLinkIfPending(linkId, paymentId, patch) {
      return rows(await db.from("agency_brands").update(patch).eq("id", linkId).eq("upgrade_pendente_payment_id", paymentId).select("id"));
    },
    async updateSubscription(subId, patch) {
      return rows(await db.from("assinaturas").update(patch).eq("id", subId).select("id"));
    },
  };
}

export function fetchAgencyAsaas(): WebhookAsaas | null {
  const key = asaasApiKey();
  if (!key) return null;
  return async (path, init = {}) => {
    const r = await fetch(`${asaasBaseUrl()}${path}`, { headers: { "Content-Type": "application/json", access_token: key }, ...init });
    const t = await r.text().catch(() => "");
    let j: Record<string, any> | null = null;
    try { j = t ? JSON.parse(t) : null; } catch { /* vazio */ }
    return { ok: r.ok, status: r.status, json: j, text: t };
  };
}

// agency-manage-brand — inclui/remove marca e troca o plano de uma marca da
// assinatura-mãe da agência. Regras em ./flow.ts (P69): aumento só vale depois
// do pagamento da cobrança proporcional (asaas-webhook/agency-upgrade-payment.ts),
// exceto na janela curta do fim do ciclo (entra na hora, sem cobrança).
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { asaasApiKey, asaasBaseUrl, asaasKeyName } from "../_shared/asaas.ts";
import { CLEAR_AGENCY_PENDING, runAgencyAction, type AgencyStore, type AsaasCall } from "./flow.ts";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

export const LINK_COLS = "id, brand_id, plano, plano_pretendido, status, upgrade_pendente_plano, upgrade_pendente_payment_id, upgrade_pendente_em, saida_agendada_em, plano_agendado, plano_agendado_em";

export function supabaseAgencyStore(db: SupabaseClient): AgencyStore {
  const rows = (r: { data: unknown; error: { message: string; code?: string } | null }) =>
    ({ error: r.error?.message ?? null, rows: Array.isArray(r.data) ? r.data.length : 0, conflict: r.error?.code === "23505" });
  return {
    async accountType(userId) {
      const { data } = await db.from("profiles").select("account_type").eq("user_id", userId).maybeSingle();
      return (data?.account_type as string | undefined) ?? null;
    },
    async subscription(userId) {
      const { data } = await db.from("assinaturas")
        .select("id, status, ciclo_contratado, asaas_subscription_id, asaas_customer_id, trial_ends_at")
        .eq("user_id", userId).in("status", ["ativo", "trial", "pendente", "inadimplente", "atrasado"])
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      return data as never;
    },
    async links(userId) {
      const { data, error } = await db.from("agency_brands").select(LINK_COLS).eq("agency_user_id", userId);
      if (error) throw new Error(error.message);
      return (data ?? []) as never;
    },
    async clearStale(userId, cutoffIso) {
      return rows(await db.from("agency_brands").update(CLEAR_AGENCY_PENDING)
        .eq("agency_user_id", userId).is("upgrade_pendente_payment_id", null)
        .not("upgrade_pendente_em", "is", null).lt("upgrade_pendente_em", cutoffIso).select("id"));
    },
    async reserve(linkId, plano, reservedAt, cutoffIso) {
      return rows(await db.from("agency_brands").update({ upgrade_pendente_plano: plano, upgrade_pendente_em: reservedAt })
        .eq("id", linkId).is("upgrade_pendente_payment_id", null)
        .or(`upgrade_pendente_em.is.null,upgrade_pendente_em.lt."${cutoffIso}"`).select("id"));
    },
    async release(linkId, reservedAt) {
      return rows(await db.from("agency_brands").update(CLEAR_AGENCY_PENDING)
        .eq("id", linkId).eq("upgrade_pendente_em", reservedAt).is("upgrade_pendente_payment_id", null).select("id"));
    },
    async savePending(linkId, reservedAt, fields) {
      return rows(await db.from("agency_brands").update(fields)
        .eq("id", linkId).eq("upgrade_pendente_em", reservedAt).is("upgrade_pendente_payment_id", null).select("id"));
    },
    async clearPending(linkId, lastPaymentId) {
      return rows(await db.from("agency_brands").update({ ...CLEAR_AGENCY_PENDING, ...(lastPaymentId ? { upgrade_ultimo_payment_id: lastPaymentId } : {}) })
        .eq("id", linkId).select("id"));
    },
    async updateLink(linkId, patch) {
      return rows(await db.from("agency_brands").update(patch).eq("id", linkId).select("id"));
    },
    async updateSubscription(subId, patch) {
      return rows(await db.from("assinaturas").update(patch).eq("id", subId).select("id"));
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json(401, { error: "Unauthorized" });
    const url = Deno.env.get("SUPABASE_URL")!;
    const auth = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: claims, error: cErr } = await auth.auth.getClaims(authHeader.replace("Bearer ", ""));
    if (cErr || !claims?.claims) return json(401, { error: "Unauthorized" });
    const userId = claims.claims.sub as string;

    const body = await req.json().catch(() => ({}));
    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

    const key = asaasApiKey();
    const base = asaasBaseUrl();
    const call: AsaasCall | null = key ? async (path, init = {}) => {
      const r = await fetch(`${base}${path}`, { headers: { "Content-Type": "application/json", "access_token": key }, ...init });
      const t = await r.text();
      let j: Record<string, any> | null = null;
      try { j = t ? JSON.parse(t) : null; } catch { /* vazio */ }
      return { ok: r.ok, status: r.status, json: j, text: t };
    } : null;

    const r = await runAgencyAction(
      { userId, action: body?.action, brandId: String(body?.brand_id ?? ""), plano: body?.plano },
      { store: supabaseAgencyStore(db), call, now: () => new Date(), keyMissing: `${asaasKeyName()} não configurada.` },
    );
    return json(r.status, r.body);
  } catch (e) {
    console.error("agency-manage-brand error", e);
    return json(500, { error: (e as Error).message });
  }
});

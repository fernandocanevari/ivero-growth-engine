import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { BUCKET, type Deps, handle } from "./logic.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

async function resolveDns(host: string): Promise<string[] | null> {
  const d = (Deno as unknown as { resolveDns?: (h: string, t: string) => Promise<string[]> }).resolveDns;
  if (typeof d !== "function") return null;
  const out: string[] = [];
  let anyOk = false;
  for (const t of ["A", "AAAA"]) {
    try { out.push(...(await d(host, t))); anyOk = true; } catch (e) {
      const n = (e as Error)?.name ?? "";
      if (n === "NotCapable" || n === "PermissionDenied" || n === "NotSupported") return null;
    }
  }
  return anyOk ? out : [];
}

Deno.serve((req) => {
  const adm = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false } });
  const deps: Deps = {
    async verifyJwt(token) {
      const c = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: `Bearer ${token}` } } });
      const { data, error } = await c.auth.getClaims(token);
      return error || !data?.claims?.sub ? null : String(data.claims.sub);
    },
    async isAdmin(userId) {
      const { data } = await adm.rpc("has_role", { _user_id: userId, _role: "admin" });
      return data === true;
    },
    async getBrand(id) {
      const { data } = await adm.from("brand_settings").select("id, user_id, website, logo_url, onboarding_completed_at").eq("id", id).maybeSingle();
      return data ?? null;
    },
    async hasActiveAgencyLink(agencyUserId, brandId) {
      const { data } = await adm.from("agency_brands").select("id")
        .eq("agency_user_id", agencyUserId).eq("brand_id", brandId).eq("status", "ativo").limit(1);
      return (data ?? []).length > 0;
    },
    async listEligible(after, limit) {
      let q = adm.from("brand_settings").select("id, user_id, website, logo_url, onboarding_completed_at")
        .eq("logo_url", "").neq("website", "").order("id", { ascending: true }).limit(limit);
      if (after) q = q.gt("id", after);
      const { data, error } = await q;
      if (error) throw error;
      return data ?? [];
    },
    async countEligible(after) {
      let q = adm.from("brand_settings").select("id", { count: "exact", head: true }).eq("logo_url", "").neq("website", "");
      if (after) q = q.gt("id", after);
      const { count, error } = await q;
      if (error) throw error;
      return count ?? 0;
    },
    async upload(path, bytes, contentType) {
      const { error } = await adm.storage.from(BUCKET).upload(path, bytes, { upsert: true, contentType, cacheControl: "3600" });
      return !error;
    },
    publicUrl: (path) => adm.storage.from(BUCKET).getPublicUrl(path).data.publicUrl,
    async updateLogoIfEmpty(brandId, url) {
      const { data, error } = await adm.from("brand_settings").update({ logo_url: url })
        .eq("id", brandId).eq("logo_url", "").select("id");
      if (error) throw error;
      return (data ?? []).length;
    },
    async remove(path) { await adm.storage.from(BUCKET).remove([path]); },
    fetch: (url, init) => fetch(url, init),
    resolveDns,
  };
  return handle(req, deps, corsHeaders).catch(() =>
    new Response(JSON.stringify({ ok: false, reason: "internal_error" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } })
  );
});

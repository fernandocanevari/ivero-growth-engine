import { useContext, useEffect } from "react";
import { QueryClientContext, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface AutoLogoBrand {
  id: string;
  logo_url?: string | null;
  website?: string | null;
  onboarding_completed_at?: string | null;
}

const MAX_IN_FLIGHT = 2;
const attempted = new Set<string>();
const queue: string[] = [];
let inFlight = 0;
let shouldInvalidate = false;
let client: QueryClient | undefined;

/** Só para testes: zera o estado do módulo. */
export function __resetAutoBrandLogoForTests() {
  attempted.clear();
  queue.length = 0;
  inFlight = 0;
  shouldInvalidate = false;
  client = undefined;
}

export function isAutoLogoEligible(b: AutoLogoBrand | null | undefined): boolean {
  if (!b || !b.id || b.logo_url !== "") return false;
  const hasSite = typeof b.website === "string" && b.website.trim() !== "";
  return hasSite || !!b.onboarding_completed_at;
}

function pump() {
  while (inFlight < MAX_IN_FLIGHT && queue.length > 0) {
    const brandId = queue.shift()!;
    inFlight++;
    let p: Promise<unknown>;
    try {
      p = Promise.resolve(supabase.functions.invoke("fetch-brand-logo", { body: { brand_id: brandId } }));
    } catch {
      p = Promise.resolve(null);
    }
    p.then((res) => {
      const d = (res as { data?: { status?: string; generic?: boolean } } | null)?.data;
      if (d && (d.status === "saved" || d.status === "skipped_has_logo" || d.generic === true)) shouldInvalidate = true;
    })
      .catch(() => undefined)
      .finally(() => {
        inFlight--;
        if (inFlight === 0 && queue.length === 0) {
          if (shouldInvalidate && client) {
            shouldInvalidate = false;
            try {
              void client.invalidateQueries({ queryKey: ["agency-brands"] });
              void client.invalidateQueries({ queryKey: ["brand_settings"] });
            } catch {
              /* silencioso */
            }
          }
        } else {
          pump();
        }
      });
  }
}

/** Dispara fetch-brand-logo (sessão do próprio usuário) no máximo uma vez por marca por sessão da página. */
export function useAutoBrandLogo(brands: (AutoLogoBrand | null | undefined)[] | null | undefined) {
  const qc = useContext(QueryClientContext);
  const key = (brands ?? []).map((b) => (b ? `${b.id}:${b.logo_url ?? "~"}:${b.website ?? ""}:${b.onboarding_completed_at ? 1 : 0}` : "")).join("|");
  useEffect(() => {
    if (!brands || brands.length === 0) return;
    if (qc) client = qc;
    let added = false;
    for (const b of brands) {
      if (!isAutoLogoEligible(b) || attempted.has(b!.id)) continue;
      attempted.add(b!.id);
      queue.push(b!.id);
      added = true;
    }
    if (added) pump();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, qc]);
}

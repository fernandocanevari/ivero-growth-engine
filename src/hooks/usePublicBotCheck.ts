import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
export function usePublicBotCheck(initial?: { turnstileToken?: string; issuedAt?: number }) {
  const [isLoggedIn, setIsLoggedIn] = useState<boolean | null>(null);
  const [token, setToken] = useState(() => initial?.issuedAt && Date.now() - initial.issuedAt < 240000 ? initial.turnstileToken || "" : "");
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => { if (active) setIsLoggedIn(!!data.session); });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) { setIsLoggedIn(!!session); if (session) setToken(""); }
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);
  const reset = useCallback(() => { setToken(""); setGeneration(n => n + 1); }, []);
  return { isLoggedIn, token, setToken, generation, reset };
}

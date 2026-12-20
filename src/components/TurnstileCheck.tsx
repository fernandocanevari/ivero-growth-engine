import { useEffect, useRef, useState } from "react";
import { CAPTCHA_MESSAGE, TURNSTILE_SCRIPT, TURNSTILE_SITE_KEY } from "@/lib/turnstile";
type TurnstileAPI = { render: (container: HTMLElement, options: Record<string, unknown>) => string; remove: (id: string) => void; reset: (id: string) => void };
declare global { interface Window { turnstile?: TurnstileAPI } }
let scriptPromise: Promise<TurnstileAPI> | undefined;
function loadTurnstile(): Promise<TurnstileAPI> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!scriptPromise) scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT; script.async = true; script.defer = true;
    script.onload = () => window.turnstile ? resolve(window.turnstile) : reject(new Error("Widget unavailable"));
    script.onerror = () => { script.remove(); scriptPromise = undefined; reject(new Error("Widget unavailable")); };
    document.head.appendChild(script);
  });
  return scriptPromise;
}
export function TurnstileCheck({ onToken, generation = 0 }: { onToken: (token: string) => void; generation?: number }) {
  const container = useRef<HTMLDivElement>(null);
  const callback = useRef(onToken); callback.current = onToken;
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    let active = true; let widget: string | undefined; let api: TurnstileAPI | undefined;
    setStatus("loading");
    loadTurnstile().then(client => {
      if (!active || !container.current) return;
      api = client;
      widget = client.render(container.current, {
        sitekey: TURNSTILE_SITE_KEY, language: "pt-br", theme: "auto",
        callback: (token: string) => { if (active) { callback.current(token); setStatus("ready"); } },
        "expired-callback": () => { if (active) { callback.current(""); setStatus("loading"); if (widget) client.reset(widget); } },
        "error-callback": () => { if (active) { callback.current(""); setStatus("error"); } return true; },
      });
    }).catch(() => { if (active) { callback.current(""); setStatus("error"); } });
    return () => { active = false; if (widget && api) api.remove(widget); };
  }, [generation]);
  return <div className="space-y-2"><div ref={container} aria-label="Verificação de segurança" />{status === "loading" && <p role="status" className="text-sm text-muted-foreground">Preparando a verificação de segurança…</p>}{status === "error" && <p role="alert" className="text-sm text-destructive">{CAPTCHA_MESSAGE}</p>}</div>;
}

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
  const [interactive, setInteractive] = useState(false);
  useEffect(() => {
    let active = true; let widget: string | undefined; let api: TurnstileAPI | undefined;
    setStatus("loading"); setInteractive(false); callback.current("");
    loadTurnstile().then(client => {
      if (!active || !container.current) return;
      api = client;
      widget = client.render(container.current, {
        sitekey: TURNSTILE_SITE_KEY, language: "pt-br", theme: "auto", appearance: "interaction-only",
        "before-interactive-callback": () => { if (active) setInteractive(true); },
        "after-interactive-callback": () => { if (active) setInteractive(false); },
        callback: (token: string) => { if (active) { callback.current(token); setStatus("ready"); setInteractive(false); } },
        "expired-callback": () => { if (active) { callback.current(""); setStatus("loading"); setInteractive(false); if (widget) client.reset(widget); } },
        "error-callback": () => { if (active) { callback.current(""); setStatus("error"); setInteractive(false); } return true; },
      });
    }).catch(() => { if (active) { callback.current(""); setStatus("error"); setInteractive(false); } });
    return () => { active = false; if (widget && api) api.remove(widget); };
  }, [generation]);
  // Out of flow while hidden: flex gaps and space-y margins must not reserve a slot.
  // Keep the widget mounted so Cloudflare can request an interactive challenge.
  const expanded = interactive || status === "error";
  return <div
    data-testid="turnstile-check"
    style={expanded ? { position: "relative" } : { position: "absolute", height: 0, overflow: "hidden", margin: 0 }}
  >
    {interactive && <p role="status" className="mb-2 text-sm text-muted-foreground">Só mais uma conferência rápida, para confirmar que você é uma pessoa.</p>}
    <div ref={container} aria-label="Verificação de segurança" />
    {status === "loading" && !interactive && <p role="status" className="sr-only">Preparando a verificação de segurança…</p>}
    {status === "error" && <p role="alert" className="text-sm text-destructive">{CAPTCHA_MESSAGE}</p>}
  </div>;
}

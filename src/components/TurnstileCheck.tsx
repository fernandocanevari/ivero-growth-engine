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
export function TurnstileCheck({ onToken, generation = 0, quietErrors = false, onInteractiveChange }: { onToken: (token: string) => void; generation?: number; quietErrors?: boolean; onInteractiveChange?: (interactive: boolean) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const callback = useRef(onToken); callback.current = onToken;
  const interactionCallback = useRef(onInteractiveChange); interactionCallback.current = onInteractiveChange;
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [interactive, setInteractive] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    let active = true; let widget: string | undefined; let api: TurnstileAPI | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hasToken = false; let inChallenge = false; let hasError = false;
    const clearNoticeTimer = () => { clearTimeout(timer); timer = undefined; };
    const scheduleNotice = () => {
      clearNoticeTimer(); setSlow(false);
      if (!hasToken && !inChallenge && !hasError) timer = setTimeout(() => {
        timer = undefined;
        if (active && !hasToken && !inChallenge && !hasError) setSlow(true);
      }, 10_000);
    };
    setStatus("loading"); setInteractive(false); interactionCallback.current?.(false); callback.current(""); scheduleNotice();
    loadTurnstile().then(client => {
      if (!active || !container.current) return;
      api = client;
      widget = client.render(container.current, {
        sitekey: TURNSTILE_SITE_KEY, language: "pt-br", theme: "auto", appearance: "interaction-only",
        "before-interactive-callback": () => { if (active) { inChallenge = true; clearNoticeTimer(); setSlow(false); setInteractive(true); interactionCallback.current?.(true); } },
        "after-interactive-callback": () => { if (active) { inChallenge = false; setInteractive(false); interactionCallback.current?.(false); scheduleNotice(); } },
        callback: (token: string) => { if (active) { hasToken = true; inChallenge = false; clearNoticeTimer(); setSlow(false); callback.current(token); setStatus("ready"); setInteractive(false); interactionCallback.current?.(false); } },
        "expired-callback": () => { if (active) { hasToken = false; inChallenge = false; callback.current(""); setStatus("loading"); setInteractive(false); interactionCallback.current?.(false); scheduleNotice(); if (widget) client.reset(widget); } },
        "error-callback": () => { if (active) { hasError = true; clearNoticeTimer(); setSlow(false); callback.current(""); setStatus("error"); setInteractive(false); interactionCallback.current?.(false); } return true; },
      });
    }).catch(() => { if (active) { hasError = true; clearNoticeTimer(); setSlow(false); callback.current(""); setStatus("error"); setInteractive(false); interactionCallback.current?.(false); } });
    return () => { active = false; clearNoticeTimer(); if (widget && api) api.remove(widget); };
  }, [generation]);
  // Out of flow while hidden: flex gaps and space-y margins must not reserve a slot.
  // Keep the widget mounted so Cloudflare can request an interactive challenge.
  const expanded = interactive || (!quietErrors && (status === "error" || slow));
  return <div
    data-testid="turnstile-check"
    style={expanded ? { position: "relative" } : { position: "absolute", height: 0, overflow: "hidden", margin: 0 }}
  >
    {interactive && <p role="status" className="mb-2 text-sm text-muted-foreground">Só mais uma conferência rápida, para confirmar que você é uma pessoa.</p>}
    <div ref={container} aria-label="Verificação de segurança" />
    {status === "loading" && !interactive && !slow && <p role="status" className="sr-only">Preparando a verificação de segurança…</p>}
    {slow && !quietErrors && <p role="status" className="text-sm text-muted-foreground">Não conseguimos carregar a verificação. Atualize a página ou desative o bloqueador de anúncios.</p>}
    {status === "error" && !quietErrors && <p role="alert" className="text-sm text-destructive">{CAPTCHA_MESSAGE}</p>}
  </div>;
}

// Keys are internal engine identifiers, never display text.
export const ENGINE_DISPLAY_LABELS: Record<string, string> = {
  "Google Modo IA": "Gemini + Google",
  google_ai: "Gemini + Google",
};

export function engineLabel(name: string): string {
  return ENGINE_DISPLAY_LABELS[name] ?? name;
}

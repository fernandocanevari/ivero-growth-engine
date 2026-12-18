import { describe, expect, it } from "vitest";
import { ENGINE_DISPLAY_LABELS, engineLabel } from "./engine-labels";

describe("engineLabel", () => {
  it("maps both internal Google identifiers to the approved display name", () => {
    expect(ENGINE_DISPLAY_LABELS).toEqual({
      "Google Modo IA": "Gemini + Google",
      google_ai: "Gemini + Google",
    });
    expect(engineLabel("Google Modo IA")).toBe("Gemini + Google");
    expect(engineLabel("google_ai")).toBe("Gemini + Google");
  });

  it("keeps known and unknown names unchanged", () => {
    for (const name of ["ChatGPT", "Gemini", "Claude", "Perplexity", ""]) {
      expect(engineLabel(name)).toBe(name);
    }
  });
});

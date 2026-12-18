import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SCAN_DIRECTORIES = ["src/content", "src/pages", "src/components"];
const SCAN_FILES = [
  "src/lib/access-control.ts",
  "src/lib/engine-labels.ts",
  "src/lib/mock-data.ts",
  "src/hooks/useVitrine.ts",
  "public/landing.md",
  "src/lib/mcp/index.ts",
  "supabase/functions/mcp/index.ts",
];

const ALLOW_LIST: Record<string, string> = {
  "src/lib/engine-labels.ts": "Map keys are internal identifiers; only their values are display labels.",
  "src/pages/PreviewPage.tsx": "defaultAiEngines keeps the simulate-ai identifier for persisted result matching.",
  "src/pages/dashboard/ConfiguracoesPage.tsx": "MODELS_ORDER and MODEL_META require the internal identifier for ordering and lookups.",
  "src/pages/dashboard/SimuladorPage.tsx": "Retry logic compares the unchanged simulate-ai identifier before rendering.",
  "src/components/dashboard/SimuladorSummary.tsx": "Citation visibility compares the unchanged grounded-engine identifier.",
  "src/components/dashboard/SimuladorSummary.test.tsx": "Fixtures retain the internal identifier and raw provider error to verify safe display.",
  "src/pages/dashboard/SimuladorPage.p161.test.tsx": "The mock and console assertion verify the unchanged internal identifier.",
};

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

describe("legacy engine display names", () => {
  it("keeps legacy names, workaround phrasing and grounding jargon out of user- and agent-facing sources", () => {
    const files = [...SCAN_DIRECTORIES.flatMap(sourceFiles), ...SCAN_FILES]
      .filter((file) => !ALLOW_LIST[file]);
    const violations = files.flatMap((file) => {
      const lines = readFileSync(file, "utf8").split("\n");
      return lines.flatMap((line, index) =>
        /Google Modo IA|Modo IA|Google AI Mode|AI Mode|grounding|Gemini \+ Google|com e sem busca do Google|com ou sem busca do Google/i.test(line)
          ? [`${file}:${index + 1}: ${line.trim()}`]
          : [],
      );
    });

    expect(violations).toEqual([]);
  });
});

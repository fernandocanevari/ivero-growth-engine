import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ALLOW_LIST: Record<string, string> = {
  "src/lib/no-prompt-tester.test.ts": "This guard contains only the removed names used to detect regressions.",
};

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

describe("removed feature names", () => {
  it("keeps the removed page and route names out of user-visible sources", () => {
    const files = [...sourceFiles("src"), "public/landing.md"]
      .filter((file) => !ALLOW_LIST[file]);
    const violations = files.flatMap((file) => {
      const lines = readFileSync(file, "utf8").split("\n");
      return lines.flatMap((line, index) =>
        /Prompt Tester|prompt-tester|PromptTester|promptTester/i.test(line)
          ? [`${file}:${index + 1}: ${line.trim()}`]
          : [],
      );
    });

    expect(violations).toEqual([]);
  });
});

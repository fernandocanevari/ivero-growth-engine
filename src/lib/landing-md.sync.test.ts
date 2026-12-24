import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildLandingMarkdown } from "./landing-md";
import { FAQ, HERO, LANDING_META, PRICING_COPY } from "@/content/landing";

/**
 * Garante que public/landing.md (servido em /landing.md) não divirja da copy
 * real da landing. O arquivo é gerado por vite-plugin-landing-md.ts em dev/build.
 */
describe("landing.md", () => {
  const generated = buildLandingMarkdown();
  const readProjectFile = (path: string) => readFileSync(resolve(process.cwd(), path), "utf-8");

  it("está sincronizado com o conteúdo da landing", () => {
    const onDisk = readProjectFile("public/landing.md");
    expect(onDisk).toBe(generated);
  });

  it("inclui hero, planos e FAQ completos", () => {
    expect(generated).toContain(HERO.headline.highlight);
    expect(generated).toContain(HERO.ctaLabel);
    expect(generated).toContain(PRICING_COPY.headline.highlight);
    for (const cta of Object.values(PRICING_COPY.ctaByPlan)) {
      expect(generated).toContain(cta);
    }
    for (const item of FAQ.items) {
      expect(generated).toContain(item.question);
      expect(generated).toContain(item.answer);
    }
  });

  it("não deixa a promessa antiga do hero voltar", () => {
    const forbidden = [
      "invisível agora",
      "Descobrir minha visibilidade",
      "Ver como apareço",
      "recomendada antes do concorrente",
      "está invisível para as IAs",
    ];
    for (const file of ["src/content/landing.ts", "index.html", "public/landing.md"]) {
      const content = readProjectFile(file);
      for (const text of forbidden) {
        expect(content, `${file} ainda contém: ${text}`).not.toContain(text);
      }
    }
    expect(readProjectFile("src/pages/SobrePage.tsx")).not.toContain("Ver como apareço");
  });

  it("mantém title e meta description iguais à fonte da landing", () => {
    const html = readProjectFile("index.html");
    const title = html.match(/<title>([^<]*)<\/title>/)?.[1];
    const description = html.match(/<meta\s+name="description"\s+content="([^"]*)"\s*\/>/)?.[1];
    expect(title).toBe(LANDING_META.title);
    expect(description).toBe(LANDING_META.description);
  });

  it("gera o novo headline e CTA no Markdown", () => {
    expect(generated).toContain("## Seu site está pronto para as IAs?");
    expect(generated).toContain("Chamada para ação: **Mostrar meu site para as IAs**");
  });

  it("não contém HTML nem classes de CSS", () => {
    expect(generated).not.toMatch(/<\/?[a-z][\s\S]*>/i);
    expect(generated).not.toContain("className");
  });
});

import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { ClipboardList } from "lucide-react";
import { PanelBlock, PanelCard } from "./PanelCard";

describe("PanelCard", () => {
  it("renders the primary top line, chip, title, subtitle, divider and actions", () => {
    render(<PanelCard icon={ClipboardList} title="Perguntas" subtitle="Revise com calma" actions={<button>Acão</button>} testId="panel"><div>Conteúdo</div></PanelCard>);
    expect(screen.getByTestId("panel")).toHaveClass("overflow-hidden", "border-t-4", "border-t-primary", "p-6");
    expect(screen.getByRole("heading", { level: 2, name: "Perguntas" })).toHaveClass("text-base", "font-semibold");
    expect(screen.getByText("Revise com calma")).toHaveClass("text-foreground/70");
    expect(screen.getByRole("button", { name: "Acão" })).toBeInTheDocument();
    const card = screen.getByTestId("panel");
    expect(card.querySelector("span[aria-hidden='true']")).toHaveClass("h-[30px]", "w-[30px]", "rounded-lg", "bg-primary/10");
    expect(card.querySelector("div[aria-hidden='true']")).toHaveClass("h-0.5", "rounded-full", "bg-primary/20", "mb-4");
  });

  it("uses the accent tone only where requested", () => {
    render(<PanelCard icon={ClipboardList} title="Andamento" tone="accent" testId="accent-panel"><div>Conteúdo</div></PanelCard>);
    const card = screen.getByTestId("accent-panel");
    expect(card).toHaveClass("border-t-accent");
    expect(card.querySelector("span[aria-hidden='true']")).toHaveClass("bg-accent/10");
    expect(card.querySelector("div[aria-hidden='true']")).toHaveClass("bg-accent/20");
  });

  it("provides matching tinted inner blocks", () => {
    const { container } = render(<><PanelBlock>Principal</PanelBlock><PanelBlock tone="accent">Secundário</PanelBlock></>);
    expect(container.children[0]).toHaveClass("rounded-lg", "border", "border-primary/20", "bg-primary/5", "p-4");
    expect(container.children[1]).toHaveClass("rounded-lg", "border", "border-accent/20", "bg-accent/5", "p-4");
  });

  it("keeps the restyled screen on brand tokens without muted explanatory text", () => {
    const paths = [
      "src/components/dashboard/PanelCard.tsx",
      "src/components/dashboard/monitoramento/QuestionsSection.tsx",
      "src/components/dashboard/monitoramento/QuestionReviewNotice.tsx",
      "src/pages/dashboard/MonitoramentoPage.tsx",
      "src/components/dashboard/evolucao/EvolutionSection.tsx",
      "src/components/dashboard/evolucao/evolution-copy.ts",
      "src/pages/dashboard/EvolucaoPage.tsx",
      "src/components/dashboard/dominancia/DominanceSection.tsx",
      "src/components/dashboard/dominancia/PositionBanner.tsx",
      "src/components/dashboard/dominancia/dominance-copy.ts",
      "src/components/dashboard/dominancia/dominance-model.ts",
      "src/hooks/useCollectionDominance.ts",
      "src/pages/dashboard/DominanciaPage.tsx",
    ];
    for (const path of paths) {
      const code = readFileSync(path, "utf8");
      expect(code).not.toMatch(/#[0-9a-f]{3,8}\b/i);
      expect(code).not.toMatch(/\b(?:amber|orange|yellow|green|emerald|blue)-\d{2,3}\b/);
      expect(code).not.toContain("text-muted-foreground");
    }
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { DominancePosition, DominanceRow, PositionKind } from "./dominance-model";
import { PositionBanner } from "./PositionBanner";

const { dominance, questions, competitors } = vi.hoisted(() => ({ dominance: vi.fn(), questions: vi.fn(), competitors: vi.fn() }));
vi.mock("@/hooks/useCollectionDominance", () => ({ useCollectionDominance: dominance }));
vi.mock("@/hooks/useCollectionQuestions", () => ({ useCollectionQuestions: questions }));
vi.mock("@/hooks/useCompetitors", () => ({ useCompetitors: competitors }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => ({ plano: "influencia", isAdmin: false, isTrial: false, planoPretendido: null }) }));
vi.mock("@/hooks/useCompetitorActions", () => ({ useCompetitorActions: () => ({ add: vi.fn(), remove: vi.fn(), undo: vi.fn(), apply: vi.fn(), pending: false }) }));
import { DominanceSection } from "./DominanceSection";

const REFERENCE = `chatgpt|1f02|1|true|1|Sicoob;Cresol;Unicred
chatgpt|1f02|2|true|1|Sicoob;Cresol;Unicred
chatgpt|1f02|3|false||Banco Central;FGCoop
chatgpt|5661|1|false||Banco Central;FGC;FGCoop
chatgpt|5661|2|false||
chatgpt|5661|3|false||
chatgpt|752b|1|false||
chatgpt|752b|2|false||
chatgpt|752b|3|false||
chatgpt|76c9|1|true|1|Sicoob
chatgpt|76c9|2|true|1|Sicoob
chatgpt|76c9|3|true|1|Sicoob
chatgpt|afe9|1|false||Banco do Brasil;Itaú Empresas
chatgpt|afe9|2|true|3|Banco do Brasil;Sicoob;Itaú Emps;Itaú Empresas;Santander Empresas
chatgpt|afe9|3|true|5|Banco do Brasil;Itaú Empresas;Sicoob;Cresol
google_ai|1f02|1|true|3|Cresol;Sicoob
google_ai|1f02|2|true|1|Cresol;Unicred
google_ai|1f02|3|true|2|Sicoob
google_ai|5661|1|true|5|Itaú Unibanco;Bradesco;Santander;Sicoob
google_ai|5661|2|true|5|Itaú Unibanco;Bradesco;Santander;Banco do Brasil;Sicoob
google_ai|5661|3|true|2|Sicoob
google_ai|752b|1|true|2|Sicoob;Cresol
google_ai|752b|2|true|2|Sicoob;Cresol
google_ai|752b|3|false||
google_ai|76c9|1|true|2|Sicoob
google_ai|76c9|2|true|1|Sicoob
google_ai|76c9|3|true|1|Cresol
google_ai|afe9|1|false||Nubank;Banco Inter;C6 Bank;PagBank;Banco do Brasil;Itaú;Santander
google_ai|afe9|2|false||Nubank PJ;C6 Bank;Cora;Banco do Brasil;Itaú;Caixa Econômica Federal;BNDES
google_ai|afe9|3|false||Nubank PJ;Banco Inter;C6 Bank;PagBank;Banco do Brasil;Itaú;Santander`;
const COMPETITORS = ["Sicoob", "Unicred", "Banco do Brasil", "Itaú", "Bradesco"];
function referenceRows(): DominanceRow[] {
  return REFERENCE.split("\n").map(line => {
    const [engine, question, repetition, cited, position, names] = line.split("|");
    return { reading_id: "r1", question_id: question, engine, repetition: Number(repetition), cited: cited === "null" ? null : cited === "true", brand_position: position ? Number(position) : null, companies: names ? names.split(";").map(name => ({ name })) : [] };
  });
}


afterEach(() => { cleanup(); vi.resetAllMocks(); });
const fixtures: { kind: PositionKind; label: string; tone: string[]; icon: string }[] = [
  { kind: "lead", label: "1º lugar", tone: ["text-success"], icon: "trophy" },
  { kind: "tied", label: "1º empatado com Sicoob", tone: ["text-primary"], icon: "equal" },
  { kind: "close-lead", label: "1º, por pouco", tone: ["text-primary"], icon: "scale" },
  { kind: "close-behind", label: "2º, perto do líder", tone: ["text-accent"], icon: "scale" },
  { kind: "behind", label: "2º lugar", tone: ["text-foreground/70"], icon: "trending-down" },
  { kind: "absent", label: "fora do ranking", tone: ["text-foreground/70"], icon: "circle-off" },
];
function banner(kind: PositionKind, label: string) {
  const position: DominancePosition = { kind, rank: 1, leader: null, tiedCount: 0 };
  render(<PositionBanner position={position} label={label} />);
  return screen.getByTestId("dominance-chip");
}

describe("P205 PositionBanner", () => {
  describe.each(fixtures)("$kind", ({ kind, label, tone, icon }) => {
    it("renders exactly the supplied label once and preserves the position kind", () => {
      const element = banner(kind, label);
      expect(screen.getAllByTestId("dominance-chip")).toHaveLength(1);
      expect(element.textContent).toBe(label);
      expect(element).toHaveAttribute("data-kind", kind);
    });
    it("uses the approved semantic tone and wrapping structure", () => {
      const element = banner(kind, label);
      expect(element).toHaveClass(...tone, "mb-4", "flex", "items-center", "gap-2", "rounded-lg", "border", "border-border", "px-3", "py-2.5", "text-sm", "font-medium");
      expect(element.className).not.toMatch(/(?:^|\s)bg-/);
      expect(element).not.toHaveClass("inline-flex", "truncate", "whitespace-nowrap");
      expect(element.querySelector("span")!.className).toBe("");
      expect(element.className).not.toMatch(/(?:^|\s)(?:h-|max-h-|w-)/);
    });
    it("uses the matching hidden icon and reserves the trophy for a clear lead", () => {
      const element = banner(kind, label);
      const svg = element.querySelector("svg")!;
      expect(element.querySelectorAll("svg")).toHaveLength(1);
      expect(svg).toHaveClass(`lucide-${icon}`, "h-4", "w-4", "shrink-0");
      expect(svg).toHaveAttribute("aria-hidden", "true");
      expect(element.querySelectorAll(".lucide-trophy")).toHaveLength(kind === "lead" ? 1 : 0);
    });
    it("contains no hard-coded colors, palette classes or decorative effects", () => {
      const element = banner(kind, label);
      expect(element.outerHTML).not.toMatch(/#[0-9a-f]{3,8}\b/i);
      expect(element.outerHTML).not.toMatch(/\b(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/);
      expect(element.outerHTML).not.toMatch(/text-muted-foreground|gradient|shadow|lucide-(?:star|sparkles|wand)/);
    });
  });
  it("moves both Sicredi reference labels out of the headers and above the sentences", () => {
    dominance.mockReturnValue({ data: { reading: { id: "r1", status: "completed", started_at: "2026-12-28T19:30:00Z", finished_at: null }, rows: referenceRows() }, isLoading: false, isError: false });
    questions.mockReturnValue({ status: { data: { plan_allowed: true }, isLoading: false, isError: false } });
    competitors.mockReturnValue({ data: COMPETITORS.map(nome => ({ nome })), isLoading: false, isError: false });
    render(<MemoryRouter><DominanceSection brandId="brand" brandName="Sicredi" /></MemoryRouter>);
    for (const [id, label, kind] of [["chatgpt", "1º empatado com Sicoob", "tied"], ["google_ai", "1º, por pouco", "close-lead"]]) {
      const card = screen.getByTestId(`dominance-engine-${id}`);
      const chip = within(card).getByTestId("dominance-chip");
      expect(within(card).getAllByTestId("dominance-chip")).toHaveLength(1);
      expect(within(chip).getByText(label, { exact: true })).toBeInTheDocument();
      expect(chip).toHaveAttribute("data-kind", kind);
      expect(card.children[0].querySelector('[data-testid="dominance-chip"]')).toBeNull();
      expect(card.children[0]).not.toHaveTextContent(label);
      expect(card.children[2]).toBe(chip);
      expect(chip.nextElementSibling!.tagName).toBe("UL");
      expect(chip.nextElementSibling).toHaveClass("space-y-2.5");
    }
  });
});

describe("P209 banner subtext", () => {
  it.each(fixtures)("$kind keeps its tone and puts neutral subtext inside the banner", ({ kind, label, tone, icon }) => {
    const position: DominancePosition = { kind, rank: 1, leader: null, tiedCount: 0 };
    const sentence = "Texto curto da situação.";
    render(<PositionBanner position={position} label={label} sentence={sentence} />);
    const chip = screen.getByTestId("dominance-chip");
    expect(screen.getAllByTestId("dominance-chip")).toHaveLength(1);
    expect(chip).toHaveAttribute("data-kind", kind);
    expect(within(chip).getByText(label, { exact: true })).toBeInTheDocument();
    const subtext = within(chip).getByText(sentence, { exact: true });
    expect(subtext).toBe(within(chip).getByTestId("dominance-sentence"));
    expect(subtext).toHaveClass("block", "text-xs", "font-normal", "text-foreground/70");
    expect(chip).toHaveClass("items-start", "mb-4", "border", "border-border", ...tone);
    expect(chip.className).not.toMatch(/(?:^|\s)bg-/);
    expect(chip).not.toHaveClass("items-center");
    expect(chip.querySelectorAll("svg")).toHaveLength(1);
    expect(chip.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(chip.querySelector("svg")).toHaveClass(`lucide-${icon}`, "mt-0.5");
    expect(chip).not.toHaveAttribute("role");
    expect(chip).not.toHaveAttribute("aria-live");
    expect(chip.outerHTML).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(chip.outerHTML).not.toMatch(/\b(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/);
    expect(chip.outerHTML).not.toMatch(/text-muted-foreground|gradient|shadow/);
  });
  it("keeps the Sicredi label and sentence in the same banner directly before each ranking", () => {
    dominance.mockReturnValue({ data: { reading: { id: "r1", status: "completed", started_at: "2026-12-28T19:30:00Z", finished_at: null }, rows: referenceRows() }, isLoading: false, isError: false });
    questions.mockReturnValue({ status: { data: { plan_allowed: true }, isLoading: false, isError: false } });
    competitors.mockReturnValue({ data: COMPETITORS.map(nome => ({ nome })), isLoading: false, isError: false });
    render(<MemoryRouter><DominanceSection brandId="brand" brandName="Sicredi" /></MemoryRouter>);
    for (const [id, label, sentence] of [
      ["chatgpt", "1º empatado com Sicoob", "Uma resposta a mais muda o líder."],
      ["google_ai", "1º, por pouco", "Diferença pequena, vale acompanhar."],
    ]) {
      const card = screen.getByTestId(`dominance-engine-${id}`);
      const chip = within(card).getByTestId("dominance-chip");
      expect(within(chip).getByText(label, { exact: true })).toBeInTheDocument();
      expect(within(chip).getByText(sentence, { exact: true })).toBe(within(chip).getByTestId("dominance-sentence"));
      expect(chip.nextElementSibling).toBe(within(card).getByRole("list"));
      expect(chip.nextElementSibling!.tagName).toBe("UL");
    }
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import type { EvolutionRow } from "./evolution-model";
const { from, invoke } = vi.hoisted(() => ({ from: vi.fn(), invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from, functions: { invoke } } }));
import { EvolutionSection } from "./EvolutionSection";
import { evolutionCopy as copy } from "./evolution-copy";

const questions = Array.from({ length: 5 }, (_, i) => ({ id: `q${i}`, texto: `Qual a melhor opção ${i + 1}?`, created_at: `2026-12-${i + 1}` }));
const beforeCounts = { chatgpt: [3, 2, 0, 0, 2], google_ai: [3, 3, 3, 2, 0] };
const afterCounts = { chatgpt: [3, 3, 0, 1, 2], google_ai: [3, 3, 2, 2, 1] };
function fixture(id: string, counts = afterCounts): EvolutionRow[] {
  return Object.entries(counts).flatMap(([engine, values]) => values.flatMap((count, q) => Array.from({ length: 3 }, (_, r) => ({ reading_id: id, question_id: `q${q}`, engine, repetition: r + 1, cited: r < count, brand_position: r < count ? 2 : null }))));
}
const clients: QueryClient[] = [];
function setup(options: { count?: number; rows?: EvolutionRow[]; next?: string; error?: string; plan?: boolean; cap?: boolean; brandId?: string } = {}) {
  const count = options.count ?? 2;
  const readings = Array.from({ length: count }, (_, i) => ({ id: `r${i}`, status: "completed", started_at: `2026-12-${i === count - 1 ? "28" : i === 0 ? "08" : "18"}T12:00:00Z`, finished_at: null }));
  const rows = options.rows ?? readings.flatMap((reading, i) => fixture(reading.id, i === count - 1 ? afterCounts : beforeCounts));
  const calls: { table: string; method: string; args: any[] }[] = [];
  let answerRequests = 0;
  from.mockImplementation((table: string) => {
    const chain: Record<string, any> = {};
    let ids: string[] | undefined;
    for (const method of ["select", "eq", "in", "order", "limit"]) chain[method] = vi.fn((...args) => { calls.push({ table, method, args }); if (method === "in" && args[0] === "reading_id") ids = args[1]; return chain; });
    chain.then = (resolve: any) => {
      if (table === "collection_answer_results") answerRequests++;
      return Promise.resolve({ data: table === "collection_readings" ? [...readings].reverse() : table === "collection_questions" ? [...questions].reverse() : options.cap && answerRequests === 1 ? Array.from({ length: 1000 }, () => rows[0]) : rows.filter(row => !ids || ids.includes(row.reading_id)), error: options.error === table ? new Error("read failed") : null }).then(resolve);
    };
    return chain;
  });
  invoke.mockResolvedValue({ data: { ok: true, plan_allowed: options.plan ?? true, next_reading_not_before: options.next ?? null, questions: [] }, error: options.error === "status" ? new Error("status failed") : null });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); clients.push(client);
  const view = render(<QueryClientProvider client={client}><MemoryRouter><EvolutionSection brandId={options.brandId ?? "brand"} brandName="Marca" /></MemoryRouter></QueryClientProvider>);
  return { ...view, client, calls };
}
beforeEach(() => { from.mockReset(); invoke.mockReset(); });
afterEach(() => { cleanup(); clients.forEach(client => client.clear()); clients.length = 0; });

describe("EvolutionSection with read-only fixtures", () => {
  it("state C shows the first-verification message and Monitoramento link", async () => {
    setup({ count: 0 }); const card = await screen.findByTestId("evolution-empty");
    expect(card).toHaveTextContent(copy.emptyText);
    expect(screen.getByRole("link", { name: copy.monitor })).toHaveAttribute("href", "/dashboard/monitoramento");
    expect(from.mock.calls.map(call => call[0])).toEqual(["collection_readings"]);
  });
  it("state A shows date, future point and all baseline metric tiles", async () => {
    setup({ count: 1, next: "2099-01-17T12:00:00Z" }); const card = await screen.findByTestId("evolution-timeline");
    expect(card).toHaveTextContent("28/12"); expect(card).toHaveTextContent("1ª verificação"); expect(card).toHaveTextContent("a partir de 17/01"); expect(card).toHaveTextContent(copy.next);
    expect(within(card).getByText(copy.all).parentElement).toHaveTextContent("67%");
    expect(within(card).getByText("ChatGPT").parentElement).toHaveTextContent("60%");
    expect(within(card).getByText("Google IA").parentElement).toHaveTextContent("73%");
    expect(within(card).getByText(copy.position).parentElement).toHaveTextContent("2,0");
    const now = screen.getByText(copy.nowText).closest(".border-t-4")!;
    expect(now).toHaveClass("border-t-accent"); expect(within(now as HTMLElement).queryByRole("button")).toBeNull();
  });
  it.each([undefined, "2020-01-17T12:00:00Z"])("state A omits a next point without a future date: %s", async next => {
    setup({ count: 1, next }); const card = await screen.findByTestId("evolution-timeline"); expect(card).not.toHaveTextContent(copy.next); expect(within(card).getByRole("img").querySelectorAll("circle")).toHaveLength(1);
  });
  it("state B shows 60 to 67, a 7-point success pill, tooltip and aligned up/down/same rows", async () => {
    setup(); const summary = await screen.findByTestId("evolution-summary");
    expect(summary).toHaveTextContent("Em 28/12, Marca apareceu em 67% das respostas, contra 60% em 08/12.");
    expect(within(summary).getByTestId("evolution-change")).toHaveTextContent("7%");
    expect(within(summary).getByTestId("evolution-change")).toHaveClass("text-success", "bg-success/10");
    fireEvent.focus(within(summary).getByRole("button", { name: "Mais informações" }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("7 pontos percentuais: de 60% para 67%.");
    expect(summary).toHaveTextContent("Posição média: 2,0 (antes 2,0)");
    const card = screen.getByTestId("evolution-questions"); expect(card).toHaveTextContent("Comparando 08/12 com 28/12, as mesmas perguntas");
    const rows = within(card).getAllByTestId("evolution-question");
    expect(rows.map(row => row.querySelector("span")?.textContent)).toEqual(["1", "2", "3", "4", "5"]);
    rows.forEach((row, i) => { expect(row).toHaveTextContent(questions[i].texto); expect(row.querySelector(".w-14")).toHaveClass("text-right"); expect(row.querySelector(".w-20")).toBeInTheDocument(); });
    expect(within(rows[0]).queryByTestId("question-change")).toBeNull();
    expect(within(rows[1]).getByTestId("question-change")).toHaveClass("text-success"); expect(rows[1]).toHaveTextContent("17%");
    expect(within(rows[2]).getByTestId("question-change")).toHaveClass("text-destructive"); expect(rows[2]).toHaveTextContent("17%");
  });
  it("state B down uses a destructive 7-point pill", async () => {
    setup({ rows: [...fixture("r0", afterCounts), ...fixture("r1", beforeCounts)] });
    const pill = within(await screen.findByTestId("evolution-summary")).getByTestId("evolution-change");
    expect(pill).toHaveTextContent("7%"); expect(pill).toHaveClass("text-destructive", "bg-destructive/10");
  });
  it("equal percentages show Minus without a pill or tooltip", async () => {
    setup({ rows: [...fixture("r0"), ...fixture("r1")] }); const card = await screen.findByTestId("evolution-summary");
    expect(within(card).queryByTestId("evolution-change")).toBeNull(); expect(within(card).queryByRole("button")).toBeNull();
    expect(card.querySelector(".lucide-minus")).toBeInTheDocument();
  });
  it("different question sets suppress direct comparisons but keep the sentence and marker", async () => {
    const rows = [...fixture("r0", beforeCounts), ...fixture("r1").map(row => row.question_id === "q4" ? { ...row, question_id: "replacement" } : row)];
    setup({ rows }); const summary = await screen.findByTestId("evolution-summary");
    expect(summary).toHaveTextContent("67% das respostas, contra 60%"); expect(summary).not.toHaveTextContent("Posição média:");
    expect(within(summary).queryByTestId("evolution-change")).toBeNull(); expect(within(summary).queryByRole("button")).toBeNull();
    expect(screen.queryByTestId("evolution-questions")).toBeNull(); expect(screen.getByTestId("evolution-not-comparable")).toHaveTextContent(copy.differentText);
    expect(within(summary).getByText(copy.newQuestions)).toBeInTheDocument();
  });
  it("three verifications draw three points for each engine with accessible first/last percentages", async () => {
    setup({ count: 3 }); const card = await screen.findByTestId("evolution-summary");
    const points = within(card).getAllByTestId("evolution-point");
    expect(points.filter(point => point.dataset.engine === "chatgpt")).toHaveLength(3); expect(points.filter(point => point.dataset.engine === "google_ai")).toHaveLength(3);
    expect(within(card).getByRole("img")).toHaveAttribute("aria-label", "Evolução das menções: de 60% na primeira verificação para 67% na última.");
  });
  it("caps chart points at 12 and skips alternating dates above eight, keeping the last", async () => {
    setup({ count: 13 }); const card = await screen.findByTestId("evolution-summary");
    expect(within(card).getAllByTestId("evolution-point")).toHaveLength(24);
    const dates = Array.from(card.querySelectorAll("svg text")).filter(text => /\d\d\/\d\d/.test(text.textContent ?? ""));
    expect(dates).toHaveLength(7); expect(dates[dates.length - 1]).toHaveTextContent("28/12");
  });
  it("excludes pending answers and shows the pending line; omits missing position comparison", async () => {
    const rows = [...fixture("r0", beforeCounts), ...fixture("r1")].map(row => ({ ...row, brand_position: null })); rows.find(row => row.reading_id === "r1")!.cited = null;
    setup({ rows }); const card = await screen.findByTestId("evolution-summary");
    expect(card).toHaveTextContent("1 respostas ainda estão sendo conferidas."); expect(card).toHaveTextContent("66% das respostas"); expect(card).not.toHaveTextContent("Posição média:");
  });
  it.each(["collection_readings", "collection_answer_results", "collection_questions", "status"])("read error at %s is one status line", async error => {
    setup({ error }); expect(await screen.findByRole("status")).toHaveTextContent(copy.error); expect(screen.queryByTestId("evolution-summary")).toBeNull();
  });
  it("plan not allowed renders nothing", async () => {
    const view = setup({ plan: false }); await waitFor(() => expect(view.client.isFetching()).toBe(0)); expect(view.container).toBeEmptyDOMElement();
  });
  it("renders nothing while loading", () => { from.mockReturnValue(new Promise(() => {})); const client = new QueryClient(); clients.push(client); const view = render(<QueryClientProvider client={client}><MemoryRouter><EvolutionSection brandId="pending-brand" brandName="Marca" /></MemoryRouter></QueryClientProvider>); expect(view.container).toBeEmptyDOMElement(); });
  it("uses only approved builders, brand-scoped reads, old question texts and status only", async () => {
    const view = setup(); await screen.findByTestId("evolution-summary");
    expect(from.mock.calls.map(call => call[0])).toEqual(["collection_readings", "collection_answer_results", "collection_questions"]);
    expect(view.calls).toContainEqual({ table: "collection_readings", method: "limit", args: [12] });
    expect(view.calls).toContainEqual({ table: "collection_readings", method: "in", args: ["status", ["completed", "partial"]] });
    expect(view.calls).toContainEqual({ table: "collection_readings", method: "eq", args: ["brand_id", "brand"] });
    expect(view.calls.filter(call => call.table === "collection_questions" && call.method === "order").map(call => call.args[0])).toEqual(["created_at", "id"]);
    expect(view.calls.some(call => call.args.includes("ativo"))).toBe(false);
    expect(invoke).toHaveBeenCalledTimes(1); expect(invoke.mock.calls[0][1].body.action).toBe("status");
    const query = view.client.getQueryCache().find({ queryKey: ["collection-evolution", "brand"] })!;
    expect((query as any).options).toMatchObject({ retry: false, staleTime: 30000, refetchOnWindowFocus: false });
  });
  it("re-reads exactly 1000 answers in two requests by reading ids without losing data", async () => {
    const view = setup({ cap: true }); const card = await screen.findByTestId("evolution-summary");
    expect(card).toHaveTextContent("67% das respostas, contra 60%");
    expect(view.calls.filter(call => call.table === "collection_answer_results" && call.method === "in").map(call => call.args[1])).toEqual([["r1", "r0"], ["r1"], ["r0"]]);
  });
  it("new component and copy never use prohibited customer words", () => {
    for (const path of ["src/components/dashboard/evolucao/EvolutionSection.tsx", "src/components/dashboard/evolucao/evolution-copy.ts"]) expect(readFileSync(path, "utf8")).not.toMatch(/leitura|rodada|coleta|a bordo/i);
  });
});

describe("P200 state A visual structure", () => {
  it("uses four large-screen columns for the four tiles with two engines", async () => {
    setup({ count: 1 });
    const tiles = await screen.findByTestId("evolution-tiles");
    expect(tiles).toHaveClass("grid", "grid-cols-2", "gap-3", "lg:grid-cols-4");
    expect(tiles).not.toHaveClass("lg:grid-cols-5");
    expect(tiles.children).toHaveLength(4);
  });

  it("uses five large-screen columns for five tiles including Claude", async () => {
    const claudeRows = fixture("r0").filter(row => row.engine === "chatgpt").map(row => ({ ...row, engine: "claude" }));
    setup({ count: 1, rows: [...fixture("r0"), ...claudeRows] });
    const tiles = await screen.findByTestId("evolution-tiles");
    expect(tiles).toHaveClass("grid", "grid-cols-2", "gap-3", "sm:grid-cols-3", "lg:grid-cols-5");
    expect(tiles.children).toHaveLength(5);
    expect(within(tiles).getByText("Claude")).toBeInTheDocument();
  });

  it("enlarges only the next-step title and restores the original paragraph", async () => {
    setup({ count: 1 });
    const paragraph = await screen.findByText(copy.nowText);
    expect(paragraph.tagName).toBe("P");
    expect(paragraph.className.split(" ")).toEqual(["text-sm", "text-foreground/70"]);
    for (const className of ["text-base", "text-lg", "text-xl", "leading-relaxed", "text-foreground"]) expect(paragraph).not.toHaveClass(className);
    const heading = screen.getByRole("heading", { level: 2, name: copy.now });
    expect(heading.querySelector("span")).toHaveClass("text-xl");
    const timelineHeading = screen.getByRole("heading", { level: 2, name: copy.timeline });
    expect(timelineHeading.querySelector("span.text-xl")).toBeNull();
    for (const otherHeading of screen.getAllByRole("heading", { level: 2 }).filter(item => item !== heading)) expect(otherHeading.querySelector("span.text-xl")).toBeNull();
  });
});
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within, cleanup, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const { from, invoke } = vi.hoisted(() => ({ from: vi.fn(), invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from, functions: { invoke } } }));
import { ResultsSection } from "./ResultsSection";
import { QuestionsSection } from "./QuestionsSection";
import { MemoryRouter } from "react-router-dom";
import { resultsCopy as copy } from "./results-copy";
import type { ResultRow } from "./results-model";
const clients: QueryClient[] = [];
const questions = Array.from({ length: 5 }, (_, i) => ({ id: `q${i}`, texto: `Qual a melhor opção ${i + 1}?`, created_at: `2026-12-${20 + i}T12:00:00Z` }));
const counts = { chatgpt: [3, 2, 0, 0, 2], google_ai: [3, 3, 3, 2, 0] };
const fixture = (): ResultRow[] => Object.entries(counts).flatMap(([engine, values]) => values.flatMap((count, q) => Array.from({ length: 3 }, (_, r) => ({ question_id: `q${q}`, engine, repetition: r + 1, cited: r < count, brand_position: r < count ? (engine === "chatgpt" ? (q === 0 && r === 0 ? 1 : 2) : (r === 0 ? 3 : 2)) : null }))));
function setup(options: { rows?: ResultRow[]; previous?: boolean; partial?: boolean; none?: boolean; plan?: boolean; error?: string; next?: string; share?: boolean; tied?: boolean } = {}) {
  const calls: string[] = [];
  from.mockImplementation((table: string) => {
    const chain: Record<string, any> = {};
    for (const method of ["select", "eq", "in", "order", "limit"]) chain[method] = vi.fn((...args) => { calls.push(`${table}.${method}:${JSON.stringify(args)}`); return chain; });
    chain.then = (resolve: any) => Promise.resolve({ data: table === "collection_readings" ? options.none ? [] : Array.from({ length: options.previous ? 2 : 1 }, (_, i) => ({ id: `r${i}`, status: options.partial ? "partial" : "completed", started_at: "2026-12-28T12:00:00Z", finished_at: "2026-12-28T13:00:00Z" })) : table === "collection_answer_results" ? options.rows ?? fixture() : [...questions].reverse().map(q => options.tied ? { ...q, created_at: questions[0].created_at } : q), error: options.error === table ? new Error("read failed") : null }).then(resolve);
    return chain;
  });
  invoke.mockResolvedValue({ data: { ok: true, plan_allowed: options.plan ?? true, questions: questions.map(q => ({ ...q, origem: "ivero" })), next_reading_not_before: options.next ?? null }, error: null });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); clients.push(client);
  const view = render(<QueryClientProvider client={client}><MemoryRouter><ResultsSection brandId="brand" brandName="Marca" />{options.share && <QuestionsSection brandId="brand" />}</MemoryRouter></QueryClientProvider>);
  return { ...view, client, calls };
}
beforeEach(() => { from.mockReset(); invoke.mockReset(); Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" }); });
afterEach(() => { cleanup(); clients.forEach(client => client.clear()); clients.length = 0; });
describe("real results screen with read-only mocks", () => {
  it("30 answers, percentages, counts, order, chips and engine switches", async () => {
    setup(); await screen.findByRole("img", { name: "60% das respostas citaram a marca" });
    expect(screen.getByText("7 de 15")).toBeInTheDocument(); expect(screen.getByText("11 de 15")).toBeInTheDocument();
    expect(screen.getByText("Em 60% das respostas das IAs, Marca apareceu. O Google IA lembrou mais da marca do que o ChatGPT.")).toBeInTheDocument();
    const card = screen.getByTestId("results-questions"); const buttons = within(card).getAllByRole("button");
    expect(buttons.map(b => b.textContent?.match(/Qual a melhor opção \d\?/g)?.[0])).toEqual(questions.map(q => q.texto));
    expect(within(card).getAllByText("Ponto forte")).toHaveLength(2); expect(within(card).getAllByText("Oportunidade")).toHaveLength(2);
    expect(within(card).getAllByTestId("answer-square")).toHaveLength(30);
    fireEvent.click(screen.getByRole("radio", { name: /^ChatGPT$/ }));
    expect(screen.getByRole("img", { name: "47% das respostas citaram a marca" })).toBeInTheDocument(); expect(screen.getByTestId("average-position")).toHaveTextContent("1,9");
    expect(within(card).getAllByTestId("answer-square")).toHaveLength(15); expect(screen.queryByText("11 de 15")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /^Google IA$/ }));
    expect(screen.getByRole("img", { name: "73% das respostas citaram a marca" })).toBeInTheDocument(); expect(screen.getByTestId("average-position")).toHaveTextContent("2,4"); expect(screen.queryByText("7 de 15")).toBeNull();
    expect(within(card).getAllByTestId("answer-square").filter(s => s.dataset.cited === "true")).toHaveLength(11);
  });
  it("tooltip uses data totals; rows open and close one at a time", async () => {
    setup(); await screen.findByTestId("results-summary");
    const info = within(screen.getByTestId("results-summary")).getAllByRole("button", { name: "Mais informações" });
    fireEvent.focus(info[0]); expect(await screen.findByRole("tooltip")).toHaveTextContent(copy.tooltip(5, 3, 2, 30));
    const row = screen.getByRole("button", { name: /Qual a melhor opção 1/ }); fireEvent.click(row); expect(row).toHaveAttribute("aria-expanded", "true"); fireEvent.click(row); expect(row).toHaveAttribute("aria-expanded", "false");
  });
  it("single engine hides selector", async () => { setup({ rows: fixture().filter(row => row.engine === "chatgpt") }); await screen.findByRole("img", { name: "47% das respostas citaram a marca" }); expect(screen.queryByRole("group", { name: copy.selector })).toBeNull(); });
  it("pending is excluded from percentage", async () => { const rows = fixture(); rows[0].cited = null; setup({ rows }); await screen.findByText("1 resposta ainda está sendo conferida."); expect(screen.getByRole("img", { name: "59% das respostas citaram a marca" })).toBeInTheDocument(); });
  it("all null shows dash, no chips, dashed squares", async () => { setup({ rows: fixture().map(row => ({ ...row, cited: null })) }); await screen.findByText("30 respostas ainda estão sendo conferidas."); expect(screen.getByRole("img", { name: "— das respostas citaram a marca" })).toBeInTheDocument(); expect(screen.queryByText(copy.strong)).toBeNull(); expect(screen.queryByText(copy.opportunity)).toBeNull(); expect(screen.getAllByTestId("answer-square").every(s => s.className.includes("border-dashed"))).toBe(true); });
  it("partial shows the existing sentence", async () => { setup({ partial: true }); expect(await screen.findByText("Desta vez só conseguimos concluir parte das perguntas.")).toBeInTheDocument(); });
  it.each([{ none: true }, { plan: false }])("empty or disallowed quietly renders nothing: %j", async options => { const h = setup(options); await waitFor(() => expect(h.client.isFetching()).toBe(0)); expect(h.container).toBeEmptyDOMElement(); });
  it.each(["collection_readings", "collection_answer_results", "collection_questions"])("read error at %s is one muted status", async error => { const h = setup({ error }); expect(await screen.findByRole("status")).toHaveTextContent(copy.error); expect(h.container.querySelectorAll("p")).toHaveLength(1); });
  it.each([false, true])("trend has no link/button, previous=%s", async previous => { setup({ previous, next: "2099-01-17T12:00:00Z" }); const card = await screen.findByTestId("results-trend"); expect(within(card).queryByRole("link")).toBeNull(); expect(within(card).queryByRole("button")).toBeNull(); expect(card).toHaveTextContent(previous ? copy.trendPrevious : copy.trendFirst); if (!previous) { expect(card).toHaveTextContent("28/12 feita"); expect(card).toHaveTextContent("a partir de 17/01 próxima"); } });
  it("omits past next date and prohibited copy", async () => { const h = setup({ next: "2020-01-01T12:00:00Z" }); await screen.findByTestId("results-trend"); expect(h.container.textContent).not.toMatch(/leitura|rodada|coleta|a bordo/i); expect(h.container.textContent).not.toContain("próxima"); });
  it("uses only five builder methods and shares status without a second call", async () => { const h = setup({ share: true }); await screen.findByTestId("collection-results"); expect(from.mock.calls.map(call => call[0])).toEqual(["collection_readings", "collection_answer_results", "collection_questions"]); expect(invoke).toHaveBeenCalledTimes(1); expect(invoke.mock.calls[0][1].body.action).toBe("status"); expect(h.calls.some(call => call.includes('"completed","partial"'))).toBe(true); expect(h.calls.some(call => call.includes('"reading_id","r0"'))).toBe(true); });
  it("unknown engines ignored and ties sorted by id", async () => { const rows = fixture().concat({ question_id: "q0", engine: "unknown", repetition: 4, cited: true, brand_position: 1 }); setup({ rows, tied: true }); await screen.findByTestId("collection-results"); const card = within(screen.getByTestId("results-questions")); expect(card.getAllByTestId("answer-square")).toHaveLength(30); expect(card.getAllByRole("button").map(button => button.textContent?.match(/Qual a melhor opção \d\?/g)?.[0])).toEqual(questions.map(q => q.texto)); expect(screen.getByRole("img", { name: "60% das respostas citaram a marca" })).toBeInTheDocument(); });
  it("refresh interval only for pending visible tab", async () => { const h = setup({ rows: fixture().map(row => ({ ...row, cited: null })) }); await screen.findByTestId("collection-results"); const query = h.client.getQueryCache().find({ queryKey: ["collection-results", "brand"] })!; const observer = query.getObserversCount(); expect(observer).toBe(1); const interval = (query as any).observers[0].options.refetchInterval; expect(interval(query)).toBe(30000); Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" }); act(() => document.dispatchEvent(new Event("visibilitychange"))); expect((query as any).observers[0].options.refetchInterval(query)).toBe(false); });
});

describe("P195 scattered answer squares", () => {
  it.each([false, true])("groups summary and question squares without changing metrics, pending=%s", async pending => {
    const pattern = [[false, true, true], [true, false, true], [false, false, false], [false, true, false], [true, false, true]];
    const rows = fixture().map(r => r.engine === "chatgpt" ? {
      ...r, cited: pending && r.question_id === "q0" && r.repetition === 1 ? null : pattern[Number(r.question_id.slice(1))][r.repetition - 1],
      brand_position: pattern[Number(r.question_id.slice(1))][r.repetition - 1] ? 2 : null,
    } : r);
    const original = structuredClone(rows);
    const chat = rows.filter(r => r.engine === "chatgpt");
    const resolved = chat.filter(r => r.cited !== null).length;
    const cited = chat.filter(r => r.cited === true).length;
    const pct = Math.round(cited / resolved * 100);
    setup({ rows }); await screen.findByTestId("results-summary");
    fireEvent.click(screen.getByRole("radio", { name: /^ChatGPT$/ }));
    const summary = screen.getByTestId("results-summary");
    const strip = within(summary).getByText("ChatGPT").parentElement!;
    const squares = within(strip).getAllByTestId("answer-square");
    expect(squares.map(s => s.dataset.cited)).toEqual([
      ...Array(cited).fill("true"), ...Array(chat.filter(r => r.cited === false).length).fill("false"), ...Array(chat.filter(r => r.cited === null).length).fill("null"),
    ]);
    expect(cited).toBe(7);
    expect(within(strip).getByText(`${cited} de 15`)).toBeInTheDocument();
    expect(squares.filter(s => s.dataset.cited === "true")).toHaveLength(cited);
    expect(screen.getByRole("img", { name: `${pct}% das respostas citaram a marca` })).toBeInTheDocument();
    expect(within(summary).getByText(`Quando perguntamos ao ChatGPT, Marca apareceu em ${pct}% das respostas.`)).toBeInTheDocument();
    expect(screen.getByTestId("average-position")).toHaveTextContent("2,0");
    const question = screen.getByRole("button", { name: /Qual a melhor opção 1/ });
    const questionSquares = within(question).getAllByTestId("answer-square");
    expect(questionSquares.map(s => s.dataset.cited)).toEqual(["true", "true", pending ? "null" : "false"]);
    expect(question).toHaveTextContent("ChatGPT: 2 de 3 respostas citaram a marca");
    expect(question).toHaveTextContent(pending ? "100%" : "67%");
    if (pending) {
      expect(squares[squares.length - 1]).toHaveClass("border-dashed");
      expect(questionSquares[2]).toHaveClass("border-dashed");
      expect(screen.getByText("1 resposta ainda está sendo conferida.")).toBeInTheDocument();
    }
    expect(rows).toEqual(original);
  });
});

describe("P196 neutral middle label", () => {
  const rowLabel = (n: number) => screen.getByRole("button", { name: new RegExp(`Qual a melhor opção ${n}\\?`) });
  it("shows Pode crescer at 50% with the existing strong and opportunity counts", async () => {
    const h = setup(); await screen.findByRole("img", { name: "60% das respostas citaram a marca" });
    const card = screen.getByTestId("results-questions");
    expect(rowLabel(3)).toHaveTextContent("50%");
    expect(within(rowLabel(3)).getByText("Pode crescer")).toHaveClass("rounded-full", "border", "border-border", "bg-muted", "px-2", "py-1", "text-[10px]", "text-foreground");
    expect(within(card).getAllByText("Pode crescer")).toHaveLength(1);
    expect(within(card).getAllByText("Ponto forte")).toHaveLength(2);
    expect(within(card).getAllByText("Oportunidade")).toHaveLength(2);
    expect(within(card).getAllByText("Ponto forte")[0]).toHaveClass("bg-primary/10", "text-primary");
    expect(within(card).getAllByText("Oportunidade")[0]).toHaveClass("border", "border-accent", "bg-accent/10", "text-foreground");
    expect(h.container.textContent).not.toMatch(/leitura|rodada|coleta|a bordo/i);
  });
  it("shows none of the three labels while all answers are pending", async () => {
    setup({ rows: fixture().map(row => ({ ...row, cited: null })) }); await screen.findByText("30 respostas ainda estão sendo conferidas.");
    for (const label of [copy.strong, copy.growing, copy.opportunity]) expect(screen.queryByText(label)).toBeNull();
  });
  it("follows the selected engine percentage", async () => {
    setup(); await screen.findByRole("img", { name: "60% das respostas citaram a marca" });
    const card = screen.getByTestId("results-questions");
    fireEvent.click(screen.getByRole("radio", { name: /^ChatGPT$/ }));
    expect(rowLabel(2)).toHaveTextContent("67%"); expect(within(rowLabel(2)).getByText("Pode crescer")).toBeInTheDocument();
    expect(within(rowLabel(3)).getByText("Oportunidade")).toBeInTheDocument();
    expect(within(card).getAllByText("Pode crescer")).toHaveLength(2);
    fireEvent.click(screen.getByRole("radio", { name: /^Google IA$/ }));
    expect(within(rowLabel(3)).getByText("Ponto forte")).toBeInTheDocument();
    expect(within(rowLabel(4)).getByText("Pode crescer")).toBeInTheDocument();
    expect(within(card).getAllByText("Pode crescer")).toHaveLength(1);
    expect(screen.getByTestId("collection-results").textContent).not.toMatch(/leitura|rodada|coleta|a bordo/i);
  });
});

describe("P197 aligned question rows", () => {
  const rowsOf = () => within(screen.getByTestId("results-questions")).getAllByRole("button");
  it("keeps badges 1 to 5 in DOM order with the question texts in the existing order", async () => {
    setup(); await screen.findByRole("img", { name: "60% das respostas citaram a marca" });
    const rows = rowsOf();
    expect(rows.map(row => row.querySelector("span")?.textContent)).toEqual(["1", "2", "3", "4", "5"]);
    expect(rows.map(row => row.textContent?.match(/Qual a melhor opção \d\?/g)?.[0])).toEqual(questions.map(q => q.texto));
  });
  it("every row has one w-24 label slot, empty when there is no label, and a w-14 percentage column", async () => {
    const rows = fixture().map(row => row.question_id === "q1" && row.repetition > 1 ? { ...row, cited: null } : row);
    setup({ rows }); await screen.findByTestId("results-questions");
    const buttons = rowsOf();
    for (const button of buttons) {
      const slots = within(button).getAllByTestId("label-slot");
      expect(slots).toHaveLength(1); expect(slots[0]).toHaveClass("w-24");
      const percent = within(button).getAllByTestId("percent-slot");
      expect(percent).toHaveLength(1); expect(percent[0]).toHaveClass("w-14");
    }
    expect(within(buttons[1]).getByTestId("label-slot")).toBeEmptyDOMElement();
    expect(within(buttons[1]).getByTestId("label-slot")).toHaveClass("w-24");
  });
  it("puts all engines' squares in one strip with identical inline width in every row", async () => {
    setup(); await screen.findByRole("img", { name: "60% das respostas citaram a marca" });
    const check = (perRow: number) => {
      const widths = rowsOf().map(button => {
        const squares = within(button).getAllByTestId("answer-square");
        expect(squares).toHaveLength(perRow);
        const parents = new Set(squares.map(s => s.parentElement));
        expect(parents.size).toBe(1);
        return (squares[0].parentElement as HTMLElement).style.width;
      });
      expect(new Set(widths).size).toBe(1);
      expect(widths[0]).toBe(`${perRow * 14 + (perRow - 1) * 4}px`);
      return rowsOf().map(button => within(button).getAllByTestId("answer-square"));
    };
    const all = check(6);
    // Citations first: q3 is 0/3 ChatGPT and 3/3 Google IA, followed by neutral squares.
    expect(all[2].map(s => s.dataset.cited)).toEqual(["true", "true", "true", "false", "false", "false"]);
    all.forEach((squares, q) => {
      expect(squares.filter(s => s.dataset.cited === "true").map(s => s.dataset.engine)).toEqual([...Array(counts.chatgpt[q]).fill("chatgpt"), ...Array(counts.google_ai[q]).fill("google_ai")]);
      expect(squares.map(s => s.dataset.cited)).toEqual([...Array(counts.chatgpt[q] + counts.google_ai[q]).fill("true"), ...Array(6 - counts.chatgpt[q] - counts.google_ai[q]).fill("false")]);
    });
    fireEvent.click(screen.getByRole("radio", { name: /^ChatGPT$/ }));
    check(3);
    fireEvent.click(screen.getByRole("radio", { name: /^Google IA$/ }));
    check(3);
  });
});

describe("P198 left-filled question painting", () => {
  it("paints citations by engine then neutral squares, preserving summary strips and engine totals", async () => {
    setup(); await screen.findByRole("img", { name: "60% das respostas citaram a marca" });
    const card = screen.getByTestId("results-questions");
    const buttons = within(card).getAllByRole("button");
    const first = within(buttons[0]).getAllByTestId("answer-square");
    expect(first.map(s => s.dataset.engine)).toEqual(["chatgpt", "chatgpt", "chatgpt", "google_ai", "google_ai", "google_ai"]);
    buttons.forEach((button, q) => {
      const squares = within(button).getAllByTestId("answer-square");
      const cited = counts.chatgpt[q] + counts.google_ai[q];
      expect(squares.map(s => s.dataset.cited)).toEqual([...Array(cited).fill("true"), ...Array(6 - cited).fill("false")]);
      squares.filter(s => s.dataset.cited !== "true").forEach(s => {
        expect(s).not.toHaveAttribute("data-engine"); expect(s).toHaveClass("border-muted-foreground/50");
        expect(s.style.borderColor).toBe(""); expect(s.style.backgroundColor).toBe("transparent");
        expect(s).not.toHaveClass("border-dashed");
      });
    });
    const third = within(buttons[2]).getAllByTestId("answer-square");
    expect(third.map(s => s.dataset.engine)).toEqual(["google_ai", "google_ai", "google_ai", undefined, undefined, undefined]);
    const summary = screen.getByTestId("results-summary");
    for (const [engine, label, cited] of [["chatgpt", "ChatGPT", 7], ["google_ai", "Google IA", 11]] as const) {
      expect(within(card).getAllByTestId("answer-square").filter(s => s.dataset.engine === engine)).toHaveLength(cited);
      const strip = within(summary).getByText(label).parentElement!;
      const squares = within(strip).getAllByTestId("answer-square");
      expect(squares).toHaveLength(15);
      expect(squares.map(s => s.dataset.cited)).toEqual([...Array(cited).fill("true"), ...Array(15 - cited).fill("false")]);
      squares.forEach(s => expect(s).not.toHaveAttribute("data-engine"));
      expect(within(strip).getByText(`${cited} de 15`)).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("radio", { name: /^ChatGPT$/ }));
    buttons.forEach((button, q) => {
      const squares = within(button).getAllByTestId("answer-square");
      expect(squares).toHaveLength(3);
      expect(squares.map(s => s.dataset.engine)).toEqual([...Array(counts.chatgpt[q]).fill("chatgpt"), ...Array(3 - counts.chatgpt[q]).fill(undefined)]);
    });
  });
  it("keeps pending neutral dashed squares last after all citations and non-citations", async () => {
    const rows = fixture(); rows.find(r => r.engine === "chatgpt" && r.question_id === "q2")!.cited = null;
    setup({ rows }); await screen.findByText("1 resposta ainda está sendo conferida.");
    const button = screen.getByRole("button", { name: /Qual a melhor opção 3/ });
    const squares = within(button).getAllByTestId("answer-square");
    expect(squares.map(s => s.dataset.cited)).toEqual(["true", "true", "true", "false", "false", "null"]);
    expect(squares.map(s => s.dataset.engine)).toEqual(["google_ai", "google_ai", "google_ai", undefined, undefined, undefined]);
    expect(squares[5]).toHaveClass("border-dashed", "border-muted-foreground/50");
    expect(squares[5].style.borderColor).toBe(""); expect(squares[5].style.backgroundColor).toBe("transparent");
    expect(button).toHaveTextContent("ChatGPT: 0 de 3 respostas citaram a marca");
    expect(button).toHaveTextContent("Google IA: 3 de 3 respostas citaram a marca");
  });
});

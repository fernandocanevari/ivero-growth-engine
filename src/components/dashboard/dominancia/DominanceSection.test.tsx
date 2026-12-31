import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import type { DominanceRow } from "./dominance-model";
const { from, invoke } = vi.hoisted(() => ({ from: vi.fn(), invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from, functions: { invoke } } }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => ({ plano: "influencia", isAdmin: false, isTrial: false, planoPretendido: null }) }));
import { DominanceSection } from "./DominanceSection";
import { dominanceCopy as copy } from "./dominance-copy";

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

const clients: QueryClient[] = [];
type Options = { rows?: DominanceRow[]; competitors?: string[]; none?: boolean; next?: string; error?: string; plan?: boolean };
function setup(options: Options = {}) {
  const rows = (options.rows ?? referenceRows()).map(row => ({ ...row, companies: row.companies.map(company => ({ ...company, quote: "", position: 1, is_registered_competitor: true })) }));
  const calls: { table: string; method: string; args: unknown[] }[] = [];
  from.mockImplementation((table: string) => {
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "eq", "in", "order", "limit"]) chain[method] = vi.fn((...args: unknown[]) => { calls.push({ table, method, args }); return chain; });
    chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve({
      data: table === "collection_readings" ? (options.none ? [] : [{ id: "r1", status: "completed", started_at: "2026-12-28T19:30:00Z", finished_at: null }])
        : table === "competitors" ? (options.competitors ?? COMPETITORS).map((nome, i) => ({ id: `c${i}`, brand_id: "brand", nome, url: null, sugerido_por_ia: false, aprovado_pelo_usuario: true, created_at: "2026-12-01" }))
        : rows,
      error: options.error === table ? new Error("read failed") : null,
    }).then(resolve);
    return chain;
  });
  invoke.mockResolvedValue({ data: { ok: true, plan_allowed: options.plan ?? true, next_reading_not_before: options.next ?? null, questions: [] }, error: options.error === "status" ? new Error("status failed") : null });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); clients.push(client);
  const view = render(<QueryClientProvider client={client}><MemoryRouter><DominanceSection brandId="brand" brandName="Sicredi" /></MemoryRouter></QueryClientProvider>);
  return { ...view, calls };
}
const rowNames = (scope: HTMLElement) => within(scope).getAllByTestId("dominance-row").map(row => row.querySelector(".truncate")!.textContent);
const competitorRow = (card: HTMLElement, name: string) => within(card).getAllByTestId("dominance-competitor-row").find(row => row.querySelector(".truncate")?.textContent === name)!;
const competitorCell = (row: HTMLElement, engine: string) => within(row).getAllByTestId("dominance-competitor-cell").find(cell => cell.getAttribute("data-engine") === engine)!;
beforeEach(() => { from.mockReset(); invoke.mockReset(); });
afterEach(() => { cleanup(); clients.forEach(client => client.clear()); clients.length = 0; });

describe("P204 DominanceSection", () => {
  it("summary card shows the combined ring, the first four ranked rows including the brand", async () => {
    setup(); const card = await screen.findByTestId("dominance-summary");
    expect(card).toHaveTextContent(copy.summaryTitle);
    const ring = within(card).getByRole("img", { name: "Sicredi aparece em 60% das respostas somando ChatGPT e Google IA." });
    expect(ring.querySelector("text")).toHaveTextContent("60%");
    expect(card).toHaveTextContent("Sicredi, nas duas IAs");
    expect(rowNames(card)).toEqual(["Sicredi", "Sicoob", "Cresol", "Itaú"]);
    expect(within(card).getAllByTestId("dominance-row").map(row => row.lastElementChild!.textContent)).toEqual(["60%", "53%", "27%", "27%"]);
    expect(within(card).getByLabelText("2º, Sicoob: 16 de 30 respostas")).toBeInTheDocument();
    expect(card).toHaveTextContent("Somando ChatGPT e Google IA: 30 respostas.");
    expect(card.querySelector(".bg-primary")).not.toBeNull();
  });
  it("summary card is not rendered with a single engine", async () => {
    setup({ rows: referenceRows().filter(row => row.engine === "chatgpt") });
    await screen.findByTestId("dominance-engine-chatgpt");
    expect(screen.queryByTestId("dominance-summary")).toBeNull();
  });
  it("summary ring shows 0% when the brand never appears", async () => {
    setup({ rows: referenceRows().map(row => ({ ...row, cited: row.cited === null ? null : false })) });
    const card = await screen.findByTestId("dominance-summary");
    expect(within(card).getByRole("img").querySelector("text")).toHaveTextContent("0%");
    expect(within(card).queryByTestId("dominance-ring-arc")).toBeNull();
  });
  it("renders one card per engine in order with percentages, chips, sentences and row labels", async () => {
    setup(); const grid = await screen.findByTestId("dominance-grid");
    expect(grid).toHaveClass("grid", "grid-cols-1", "gap-4", "lg:grid-cols-2");
    const cards = within(grid).getAllByTestId(/dominance-engine-/);
    expect(cards.map(card => card.dataset.testid)).toEqual(["dominance-engine-chatgpt", "dominance-engine-google_ai"]);
    const [chatgpt, google] = cards;
    expect(within(chatgpt).getByTestId("dominance-chip")).toHaveTextContent("1º empatado com Sicoob");
    expect(chatgpt).toHaveTextContent("Uma resposta a mais muda o líder.");
    expect(within(google).getByTestId("dominance-chip")).toHaveTextContent("1º, por pouco");
    expect(google).toHaveTextContent("Diferença pequena, vale acompanhar.");
    expect(rowNames(chatgpt)).toEqual(["Sicredi", "Sicoob", "Banco do Brasil", "Cresol", "Itaú", "Unicred"]);
    fireEvent.click(within(chatgpt).getByRole("button", { name: "Mostrar o restante do ranking (2)" }));
    expect(rowNames(chatgpt)).toEqual(["Sicredi", "Sicoob", "Banco do Brasil", "Cresol", "Itaú", "Unicred", "Santander", "Bradesco"]);
    expect(within(chatgpt).getByLabelText("1º, Sicredi: 7 de 15 respostas")).toHaveTextContent("47%");
    expect(within(chatgpt).getByLabelText("8º, Bradesco: 0 de 15 respostas")).toHaveTextContent("0%");
    expect(within(google).getByLabelText("3º, Cresol: 5 de 15 respostas")).toHaveTextContent("33%");
    expect(screen.queryByText(/Banco Central|FGC/)).toBeNull();
  });
  it("uses three columns when three engines are present", async () => {
    setup({ rows: [...referenceRows(), ...referenceRows().filter(row => row.engine === "chatgpt").map(row => ({ ...row, engine: "claude" }))] });
    const grid = await screen.findByTestId("dominance-grid");
    expect(grid).toHaveClass("xl:grid-cols-3"); expect(grid).not.toHaveClass("lg:grid-cols-2");
    expect(within(grid).getAllByTestId(/dominance-engine-/)).toHaveLength(3);
    expect(screen.getByTestId("dominance-summary")).toHaveTextContent("Sicredi, nas 3 IAs");
  });
  it("registered and unregistered rows share identical markup and no extra label", async () => {
    setup(); const chatgpt = await screen.findByTestId("dominance-engine-chatgpt");
    const strip = (name: string) => {
      const row = within(chatgpt).getByLabelText(`3º, ${name}: 3 de 15 respostas`).cloneNode(true) as HTMLElement;
      row.querySelector('[data-testid="dominance-row-action"]')!.remove();
      return row.outerHTML.split(name).join("NAME");
    };
    expect(strip("Itaú")).toBe(strip("Cresol"));
    expect(document.body.textContent).not.toMatch(/citada pela IA/i);
  });
  it("keeps Você screen-reader-only inside the boxed brand rows", async () => {
    setup(); await screen.findByTestId("dominance-grid");
    const chips = screen.getAllByTestId("dominance-you");
    expect(chips).toHaveLength(3);
    chips.forEach(chip => { expect(chip).toHaveTextContent(copy.you); expect(chip).toHaveClass("sr-only"); expect(chip.closest("li")).toHaveAttribute("aria-label", expect.stringMatching(/^1º, Sicredi:/)); });
  });
  it("hides extra companies behind a keyboard accessible toggle", async () => {
    setup(); const google = await screen.findByTestId("dominance-engine-google_ai");
    expect(rowNames(google)).toEqual(["Sicredi", "Sicoob", "Cresol", "Itaú", "Banco do Brasil", "Santander"]);
    const button = within(google).getByRole("button", { name: "Mostrar o restante do ranking (8)" });
    button.focus(); await userEvent.keyboard("{Enter}");
    expect(rowNames(google)).toHaveLength(14);
    expect(within(google).getByRole("button", { name: copy.showLess })).toHaveAttribute("aria-expanded", "true");
    await userEvent.keyboard(" ");
    expect(rowNames(google)).toHaveLength(6);
  });
  it("shows the no-competitor note with a link to settings and still renders the grid", async () => {
    setup({ competitors: [] }); const note = await screen.findByTestId("dominance-no-competitors");
    expect(note).toHaveTextContent(copy.noCompetitorsTitle); expect(note).toHaveTextContent(copy.noCompetitorsText);
    expect(within(note).getByRole("link", { name: copy.noCompetitorsButton })).toHaveAttribute("href", "/dashboard/configuracoes");
    expect(screen.getByTestId("dominance-grid")).toBeInTheDocument();
  });
  it("footer shows the date, the next date only when future, and the answer count", async () => {
    setup({ next: "2099-01-17T12:00:00Z" });
    expect(await screen.findByTestId("dominance-footer")).toHaveTextContent("Verificação de 28/12 · a próxima vem a partir de 17/01. Cada IA respondeu 15 vezes, então diferenças de 1 ou 2 respostas são pequenas.");
    cleanup(); setup({ next: "2020-01-17T12:00:00Z" });
    expect(await screen.findByTestId("dominance-footer")).toHaveTextContent(/^Verificação de 28\/12\. Cada IA respondeu 15 vezes, então diferenças de 1 ou 2 respostas são pequenas\.$/);
  });
  it("footer gives a range and a pending line when counts differ", async () => {
    const rows = referenceRows(); rows[0] = { ...rows[0], cited: null };
    setup({ rows });
    expect(await screen.findByTestId("dominance-footer")).toHaveTextContent("Cada IA respondeu entre 14 e 15 vezes");
    expect(screen.getByText(copy.pending(1))).toBeInTheDocument();
  });
  it("shows the empty state without a finished verification", async () => {
    setup({ none: true }); const card = await screen.findByTestId("dominance-empty");
    expect(card).toHaveTextContent(copy.emptyTitle); expect(card).toHaveTextContent(copy.emptyText);
    expect(screen.getByRole("link", { name: copy.monitor })).toHaveAttribute("href", "/dashboard/monitoramento");
  });
  it.each(["collection_readings", "collection_answer_results", "competitors", "status"])("shows one quiet error line when %s fails", async table => {
    setup({ error: table });
    expect(await screen.findByRole("status")).toHaveTextContent(copy.error);
  });
  it("renders nothing when the plan does not allow it", async () => {
    const { container } = setup({ plan: false });
    await vi.waitFor(() => expect(invoke).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(container).toBeEmptyDOMElement();
  });
  it("only reads: allowed builders, latest finished verification and status-only function calls", async () => {
    const { calls } = setup(); await screen.findByTestId("dominance-grid");
    expect(new Set(calls.map(call => call.method))).toEqual(new Set(["select", "eq", "in", "order", "limit"]));
    expect(calls).toContainEqual({ table: "collection_readings", method: "in", args: ["status", ["completed", "partial"]] });
    expect(calls).toContainEqual({ table: "collection_readings", method: "order", args: ["started_at", { ascending: false }] });
    expect(calls).toContainEqual({ table: "collection_readings", method: "limit", args: [1] });
    expect(calls).toContainEqual({ table: "collection_answer_results", method: "eq", args: ["reading_id", "r1"] });
    invoke.mock.calls.forEach(([, body]) => expect(JSON.stringify(body ?? {})).not.toMatch(/suggest|confirm/));
  });
  it("refuses exactly 1000 answer rows", async () => {
    setup({ rows: Array.from({ length: 1000 }, () => referenceRows()[0]) });
    expect(await screen.findByRole("status")).toHaveTextContent(copy.error);
  });
  it("uses none of the prohibited words in the screen code", () => {
    for (const path of ["src/components/dashboard/dominancia/DominanceSection.tsx", "src/components/dashboard/dominancia/dominance-copy.ts", "src/pages/dashboard/DominanciaPage.tsx"]) {
      const code = readFileSync(path, "utf8");
      expect(code).not.toMatch(/leitura|rodada|coleta|a bordo|\bvoo\b|citada pela IA/i);
      expect(code).not.toMatch(/\b(?:Sparkles?|Stars?|Wand\w*)\b/);
    }
  });
});

const ranks = (card: HTMLElement) => within(card).getAllByTestId("dominance-rank").map(e => Number(e.textContent!.replace("º", "")));
const syntheticRows = (count: number, brandCount: number, names: string[], engine = "chatgpt"): DominanceRow[] => Array.from({ length: count }, (_, i) => ({ reading_id: "r1", question_id: `q${i}`, engine, repetition: 1, cited: i < brandCount, brand_position: null, companies: names.filter((_, n) => i < count - n).map(name => ({ name })) }));
describe("P206 ranked rendering", () => {
  it("Google reference shows Santander and both fifth positions, with the exact hidden count and ordered expanded ranks", async () => {
    setup(); const google = await screen.findByTestId("dominance-engine-google_ai");
    expect(within(google).getByLabelText("5º, Banco do Brasil: 4 de 15 respostas")).toBeInTheDocument();
    expect(within(google).getByLabelText("5º, Santander: 4 de 15 respostas")).toBeInTheDocument();
    expect(ranks(google)).toEqual([1, 2, 3, 3, 5, 5]);
    const collapsedCount = rowNames(google).length;
    const button = within(google).getByRole("button", { name: "Mostrar o restante do ranking (8)" });
    const hiddenCount = Number(button.textContent!.match(/\((\d+)\)/)![1]);
    fireEvent.click(button);
    expect(rowNames(google)).toEqual(["Sicredi", "Sicoob", "Cresol", "Itaú", "Banco do Brasil", "Santander", "C6 Bank", "Nubank", "Banco Inter", "Bradesco", "PagBank", "Caixa Econômica Federal", "Cora", "Unicred"]);
    expect(ranks(google)).toEqual([1, 2, 3, 3, 5, 5, 7, 7, 9, 9, 9, 12, 12, 12]);
    expect(rowNames(google).length - collapsedCount).toBe(hiddenCount);
  });
  it("R12 lists each registered company once in ranking order in both states and never in the summary", async () => {
    setup(); const grid = await screen.findByTestId("dominance-grid");
    const card = screen.getByTestId("dominance-competitors");
    const expected = [
      ["Sicoob", "ChatGPT 1º (47%)", "Google IA 2º (60%)"],
      ["Banco do Brasil", "ChatGPT 3º (20%)", "Google IA 5º (27%)"],
      ["Itaú", "ChatGPT 3º (20%)", "Google IA 3º (33%)"],
      ["Unicred", "ChatGPT 6º (13%)", "Google IA 12º (7%)"],
      ["Bradesco", "ChatGPT 8º (0%)", "Google IA 9º (13%)"],
    ];
    const check = () => {
      expect(within(card).getAllByTestId("dominance-competitor-row")).toHaveLength(5);
      expect(within(card).getAllByTestId("dominance-competitor-row").map(row => row.querySelector(".truncate")?.textContent)).toEqual(["Sicoob", "Itaú", "Banco do Brasil", "Unicred", "Bradesco"]);
      for (const [name, chatgpt, google] of expected) {
        const row = competitorRow(card, name);
        expect(competitorCell(row, "chatgpt")).toHaveTextContent(chatgpt);
        expect(competitorCell(row, "google_ai")).toHaveTextContent(google);
      }
    };
    check();
    within(grid).getAllByRole("button", { name: /Mostrar o restante do ranking/ }).forEach(button => fireEvent.click(button));
    check();
    expect(within(screen.getByTestId("dominance-summary")).queryByTestId("dominance-competitors")).toBeNull();
    expect(screen.queryByTestId("dominance-registered")).toBeNull();
  });
  it("R12 no competitors card without competitors", async () => {
    setup({ competitors: [] }); await screen.findByTestId("dominance-grid");
    expect(screen.queryByTestId("dominance-competitors")).toBeNull();
    expect(screen.queryByTestId("dominance-registered")).toBeNull();
  });
  it("R6 brand third has a whole-row box, bold name, engine bar and no visible Você chip", async () => {
    setup({ rows: syntheticRows(5, 3, ["A", "B", "C"]), competitors: [] });
    const card = await screen.findByTestId("dominance-engine-chatgpt");
    expect(rowNames(card)).toEqual(["A", "B", "Sicredi", "C"]); expect(ranks(card)).toEqual([1, 2, 3, 3]);
    const brand = within(card).getByLabelText("3º, Sicredi: 3 de 5 respostas");
    expect(brand).toHaveClass("rounded-lg", "border", "border-primary/30", "bg-primary/10", "px-2", "py-1.5");
    expect(brand.querySelector(".truncate")).toHaveClass("font-semibold");
    expect(within(brand).getByTestId("dominance-rank")).toHaveClass("text-primary", "w-6");
    expect(within(brand).getByTestId("dominance-you")).toHaveClass("sr-only");
    expect(brand.querySelector('[aria-hidden="true"]')).toHaveClass("bg-primary/20");
    // jsdom drops hsl(var(...)) colors: verify the binding, not a computed color.
    const code = readFileSync("src/components/dashboard/dominancia/DominanceSection.tsx", "utf8");
    expect(code).toContain("fillColor={entry.brand ? engine.color : undefined}");
    expect(code).toContain("...(fillColor ? { backgroundColor: fillColor } : {})");
    within(card).getAllByTestId("dominance-row").filter(r => r !== brand).forEach(r => expect(r).toHaveClass("border", "border-transparent", "px-2", "py-1.5"));
  });
  it("R7 appends the ninth-place brand after six then opens all rows in order", async () => {
    setup({ rows: syntheticRows(10, 1, Array.from({ length: 8 }, (_, i) => `E${i}`)), competitors: [] });
    const card = await screen.findByTestId("dominance-engine-chatgpt");
    expect(ranks(card)).toEqual([1, 2, 3, 4, 5, 6, 9]);
    fireEvent.click(within(card).getByRole("button", { name: "Mostrar o restante do ranking (2)" }));
    expect(ranks(card)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(rowNames(card)[8]).toBe("Sicredi");
  });
  it("R7 registered fourteenth is hidden in the list but opens at 14º", async () => {
    setup({ rows: syntheticRows(15, 15, [...Array.from({ length: 12 }, (_, i) => `E${i}`), "Registered"]), competitors: ["Registered"] });
    const card = await screen.findByTestId("dominance-engine-chatgpt");
    expect(rowNames(card)).not.toContain("Registered");
    const competitorsCard = screen.getByTestId("dominance-competitors");
    expect(competitorCell(competitorRow(competitorsCard, "Registered"), "chatgpt")).toHaveTextContent("ChatGPT 14º (20%)");
    fireEvent.click(within(card).getByRole("button", { name: "Mostrar o restante do ranking (8)" }));
    expect(within(card).getByLabelText("14º, Registered: 3 de 15 respostas")).toBeInTheDocument();
    expect(competitorCell(competitorRow(competitorsCard, "Registered"), "chatgpt")).toHaveTextContent("ChatGPT 14º (20%)");
  });
  it("R7 fewer than six entries shows no button", async () => {
    setup({ rows: syntheticRows(3, 2, ["A"]), competitors: [] });
    const card = await screen.findByTestId("dominance-engine-chatgpt");
    expect(rowNames(card)).toEqual(["A", "Sicredi"]); expect(within(card).queryByRole("button", { name: /Mostrar o restante do ranking/ })).toBeNull();
  });
  it("R7/R12 registered zero appears only opened in the list but always in the competitors card, tied by name", async () => {
    setup({ rows: syntheticRows(3, 2, ["A"]), competitors: ["Zeta", "Beta"] });
    const card = await screen.findByTestId("dominance-engine-chatgpt");
    expect(rowNames(card)).toEqual(["A", "Sicredi"]);
    const competitorsCard = screen.getByTestId("dominance-competitors");
    expect(competitorCell(competitorRow(competitorsCard, "Beta"), "chatgpt")).toHaveTextContent("ChatGPT 3º (0%)");
    expect(competitorCell(competitorRow(competitorsCard, "Zeta"), "chatgpt")).toHaveTextContent("ChatGPT 3º (0%)");
    fireEvent.click(within(card).getByRole("button", { name: "Mostrar o restante do ranking (2)" }));
    expect(rowNames(card)).toEqual(["A", "Sicredi", "Beta", "Zeta"]); expect(ranks(card)).toEqual([1, 2, 3, 3]);
    expect(competitorCell(competitorRow(competitorsCard, "Beta"), "chatgpt")).toHaveTextContent("ChatGPT 3º (0%)");
    expect(competitorCell(competitorRow(competitorsCard, "Zeta"), "chatgpt")).toHaveTextContent("ChatGPT 3º (0%)");
  });
  it("R10 summary shows four positions plus the ninth-place boxed brand and no toggle", async () => {
    const names = Array.from({ length: 8 }, (_, i) => `E${i}`);
    setup({ rows: [...syntheticRows(10, 1, names), ...syntheticRows(10, 1, names, "google_ai")], competitors: [] });
    const card = await screen.findByTestId("dominance-summary");
    expect(rowNames(card)).toEqual(["E0", "E1", "E2", "E3", "Sicredi"]); expect(ranks(card)).toEqual([1, 2, 3, 4, 9]);
    expect(within(card).getByLabelText("9º, Sicredi: 2 de 20 respostas")).toHaveClass("border-primary/30", "bg-primary/10");
    expect(within(card).queryByRole("button")).toBeNull();
  });
});

describe("P206 registered normalization reference", () => {
  it("R12 suffix variants and duplicate registrations produce one reference per grouped competitor", async () => {
    setup({ rows: [{ reading_id: "r1", question_id: "q", engine: "chatgpt", repetition: 1, cited: true, brand_position: 1, companies: [{ name: "Itaú" }, { name: "Itaú Empresas" }, { name: "Itaú Unibanco" }] }], competitors: ["Itaú", "ITAÚ"] });
    const card = await screen.findByTestId("dominance-engine-chatgpt");
    const competitorsCard = screen.getByTestId("dominance-competitors");
    expect(within(competitorsCard).getAllByTestId("dominance-competitor-row")).toHaveLength(1);
    expect(competitorCell(competitorRow(competitorsCard, "Itaú"), "chatgpt")).toHaveTextContent("ChatGPT 1º (100%)");
    expect(rowNames(card)).toEqual(["Sicredi", "Itaú"]);
  });
});

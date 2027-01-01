import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import type { Competitor } from "@/hooks/useCompetitors";
import type { DominanceRow } from "./dominance-model";
import { DominanceSection } from "./DominanceSection";
import { dominanceCopy as copy } from "./dominance-copy";
import { competitorAtLimitMessage } from "@/lib/competitor-limit";

const { from, subscription, dominance, toast } = vi.hoisted(() => ({ from: vi.fn(), subscription: vi.fn(), dominance: vi.fn(), toast: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: subscription }));
vi.mock("@/hooks/useCollectionDominance", () => ({ useCollectionDominance: dominance }));
vi.mock("@/hooks/useCollectionQuestions", () => ({ useCollectionQuestions: () => ({ status: { data: { plan_allowed: true }, isLoading: false, isError: false } }) }));
vi.mock("@/hooks/use-toast", () => ({ toast }));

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

type Call = { operation: string; payload?: Record<string, unknown> | Record<string, unknown>[]; filters: [string, unknown][] };
let db: Competitor[], calls: Call[], failure: string | null, readGate: Promise<void> | null, sequence: number;
const clients: QueryClient[] = [];
const makeRow = (nome: string, i: number): Competitor => ({ id: `c${i}`, brand_id: "brand", nome, url: i === 0 ? "https://example.com" : null, sugerido_por_ia: i === 0, aprovado_pelo_usuario: true, created_at: `2026-12-${String(i + 1).padStart(2, "0")}T12:00:00Z` });
beforeEach(() => {
  db = COMPETITORS.map(makeRow); calls = []; failure = null; readGate = null; sequence = 0;
  toast.mockReset(); subscription.mockReset(); dominance.mockReset(); from.mockReset();
  subscription.mockReturnValue({ plano: "influencia", planoPretendido: null, isTrial: false, isAdmin: false });
  dominance.mockReturnValue({ data: { reading: { id: "r1", status: "completed", started_at: "2026-12-28T19:30:00Z" }, rows: referenceRows() }, isLoading: false, isError: false });
  from.mockImplementation((table: string) => {
    expect(table).toBe("competitors");
    const call: Call = { operation: "read", filters: [] };
    let promise: Promise<{ data: unknown; error: Error | null }> | undefined;
    const execute = () => promise ??= (async () => {
      if (call.operation === "read" && readGate) await readGate;
      calls.push(call);
      if (failure === call.operation) { failure = null; return { data: null, error: new Error("mocked failure") }; }
      const matches = (row: Competitor) => call.filters.every(([key, value]) => {
        const current = row[key as keyof Competitor];
        return Array.isArray(value) ? value.includes(current) : current === value;
      });
      if (call.operation === "read") return { data: db.filter(matches).map(row => ({ ...row })).sort((a, b) => a.created_at.localeCompare(b.created_at)), error: null };
      if (call.operation === "delete") { db = db.filter(row => !matches(row)); return { data: null, error: null }; }
      if (call.operation === "update") { const payload = call.payload as Record<string, unknown>; db = db.map(row => matches(row) ? { ...row, ...payload } as Competitor : row); return { data: null, error: null }; }
      const payloads = (Array.isArray(call.payload) ? call.payload : [call.payload ?? {}]) as Record<string, unknown>[];
      const inserted = payloads.map(payload => ({ id: `new-${++sequence}`, url: null, created_at: "2026-12-31T12:00:00Z", ...payload } as Competitor));
      db.push(...inserted); return { data: inserted.length === 1 ? { id: inserted[0].id } : inserted.map(row => ({ id: row.id })), error: null };
    })();
    const chain = {
      select: () => chain,
      eq: (key: string, value: unknown) => { call.filters.push([key, value]); return chain; },
      in: (key: string, value: unknown[]) => { call.filters.push([key, value]); return chain; },
      order: () => chain,
      insert: (payload: Record<string, unknown> | Record<string, unknown>[]) => { call.operation = "insert"; call.payload = payload; return chain; },
      update: (payload: Record<string, unknown>) => { call.operation = "update"; call.payload = payload; return chain; },
      delete: () => { call.operation = "delete"; return chain; },
      single: () => execute(),
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => execute().then(resolve, reject),
    };
    return chain;
  });
});
afterEach(() => { cleanup(); clients.forEach(client => client.clear()); clients.length = 0; });
async function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); clients.push(client);
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const view = render(<QueryClientProvider client={client}><MemoryRouter><DominanceSection brandId="brand" brandName="Sicredi" /></MemoryRouter></QueryClientProvider>);
  const chatgpt = await screen.findByTestId("dominance-engine-chatgpt");
  return { chatgpt, client, invalidate, ...view };
}
const writes = () => calls.filter(call => call.operation !== "read");
const rowFor = (card: HTMLElement, name: string) => within(card).getAllByTestId("dominance-row").find(row => row.querySelector(".truncate")!.textContent === name)!;
const actionFor = (card: HTMLElement, name: string) => within(rowFor(card, name)).getByTestId("dominance-row-action");
const expand = (card: HTMLElement) => fireEvent.click(within(card).getByRole("button", { name: /Mostrar o restante do ranking/ }));

const competitorRow = (name: string) => within(screen.getByTestId("dominance-competitors")).getAllByTestId("dominance-competitor-row").find(row => row.querySelector(".truncate")?.textContent === name)!;
const competitorCell = (row: HTMLElement, engine: string) => within(row).getAllByTestId("dominance-competitor-cell").find(cell => cell.getAttribute("data-engine") === engine)!;

describe("P211 competitor controls", () => {
  it("shows add/remove controls only on engine companies, a brand spacer and no summary actions", async () => {
    const { chatgpt } = await setup();
    const google = screen.getByTestId("dominance-engine-google_ai");
    for (const card of [chatgpt, google]) {
      const brand = actionFor(card, "Sicredi");
      expect(brand.tagName).toBe("SPAN"); expect(brand).toHaveAttribute("aria-hidden", "true"); expect(brand).toHaveAttribute("data-state", "brand");
      within(card).getAllByTestId("dominance-row").forEach(row => {
        const name = row.querySelector(".truncate")!.textContent!;
        const action = within(row).getByTestId("dominance-row-action");
        expect(row.lastElementChild).toBe(action);
        expect(action).toHaveClass("h-7", "w-7", "shrink-0", "rounded-full");
        if (name === "Sicredi") return;
        const registered = COMPETITORS.includes(name);
        expect(action).toHaveAttribute("data-state", registered ? "remove" : "add");
        expect(action).toHaveAccessibleName(registered ? copy.removeLabel(name) : copy.addLabel(name));
        expect(action).toHaveAttribute("title", registered ? copy.removeTitle : copy.addTitle);
        expect(action).toHaveClass("relative", "before:-inset-2", "focus-visible:ring-2", "focus-visible:ring-ring");
        expect(action.querySelector("svg")).toHaveClass("h-4", "w-4", registered ? "lucide-check" : "lucide-plus");
        expect(action.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
        expect(action).toHaveClass(...(registered ? ["border-success/30", "bg-success/10", "text-success"] : ["border-border", "text-foreground"]));
      });
    }
    expect(within(screen.getByTestId("dominance-summary")).queryByTestId("dominance-row-action")).toBeNull();
    expect(within(screen.getByTestId("dominance-summary")).queryByTestId("dominance-legend")).toBeNull();
    expect(screen.queryByTestId("dominance-registered")).toBeNull();
    expand(chatgpt);
    expect(actionFor(chatgpt, "Bradesco")).toHaveAttribute("data-state", "remove");
  });
  it("marks an addition without writing, then confirms one batch insert and refreshes both cards", async () => {
    const { chatgpt, invalidate } = await setup();
    const google = screen.getByTestId("dominance-engine-google_ai");
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Cresol marcado. Falta confirmar.", duration: 2500 }));
    expect(writes()).toEqual([]);
    expect(screen.getByTestId("dominance-competitors-count")).toHaveTextContent("6 de 10");
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
    expect(screen.getByTestId("dominance-confirm")).toHaveTextContent("Confirmar mudança");
    expect(actionFor(google, "Cresol")).toHaveAttribute("data-state", "remove");
    expect(competitorRow("Cresol")).toHaveTextContent("vai entrar");
    fireEvent.click(screen.getByTestId("dominance-confirm"));
    await waitFor(() => expect(screen.queryByTestId("dominance-confirm")).toBeNull());
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
    expect(writes()).toEqual([{ operation: "insert", filters: [], payload: [{ brand_id: "brand", nome: "Cresol", sugerido_por_ia: false, aprovado_pelo_usuario: true }] }]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["competitors", "brand"] });
    await waitFor(() => expect(competitorRow("Cresol")).toHaveTextContent("mantido"));
    for (const card of [chatgpt, google]) expect(actionFor(card, "Cresol")).toHaveAttribute("data-state", "remove");
    expect(screen.queryByRole("button", { name: /desfazer/i })).toBeNull();
  });
  it("marks a removal without writing, confirms a delete, then adds a new row later", async () => {
    const original = { ...db[0] };
    const { chatgpt } = await setup();
    fireEvent.click(actionFor(chatgpt, "Sicoob"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Sicoob desmarcado. Falta confirmar." }));
    expect(writes()).toEqual([]);
    expect(competitorRow("Sicoob").querySelector(".truncate")).toHaveClass("line-through");
    fireEvent.click(screen.getByTestId("dominance-confirm"));
    await waitFor(() => expect(screen.queryByTestId("dominance-confirm")).toBeNull());
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
    expect(writes()[0]).toEqual({ operation: "delete", filters: [["id", ["c0"]]] });
    await waitFor(() => expect(actionFor(chatgpt, "Sicoob")).toHaveAttribute("data-state", "add"));
    fireEvent.click(actionFor(chatgpt, "Sicoob"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Sicoob marcado. Falta confirmar." }));
    fireEvent.click(screen.getByTestId("dominance-confirm"));
    await waitFor(() => expect(screen.queryByTestId("dominance-confirm")).toBeNull());
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
    expect(writes()[1]).toEqual({ operation: "insert", filters: [], payload: [{ brand_id: "brand", nome: "Sicoob", sugerido_por_ia: false, aprovado_pelo_usuario: true }] });
    expect(db).toHaveLength(5);
    const added = db.find(row => row.nome === original.nome)!;
    expect(added.id).not.toBe(original.id);
    expect(added.created_at).not.toBe(original.created_at);
  });
  it("ignores a double click on Confirmar and keeps buttons busy until the write finishes", async () => {
    const { chatgpt } = await setup();
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    let finish!: () => void; readGate = new Promise<void>(resolve => { finish = resolve; });
    const confirm = screen.getByTestId("dominance-confirm");
    fireEvent.click(confirm); fireEvent.click(confirm);
    await waitFor(() => expect(confirm).toHaveAttribute("aria-busy", "true"));
    expect(confirm).toHaveTextContent("Salvando…");
    expect(actionFor(chatgpt, "Cresol")).toHaveAttribute("aria-busy", "true");
    fireEvent.click(actionFor(chatgpt, "Sicoob"));
    await act(async () => { readGate = null; finish(); });
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].operation).toBe("insert");
    expect(writes()).toHaveLength(1);
  });
  it("locks by effective count, keeps the padlock notice local and opens space with a removal mark", async () => {
    db.push(...Array.from({ length: 5 }, (_, i) => makeRow(`Extra ${i}`, i + 5)));
    const { chatgpt } = await setup();
    const google = screen.getByTestId("dominance-engine-google_ai");
    expect(actionFor(chatgpt, "Cresol")).toHaveAttribute("data-state", "locked");
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    expect(toast).not.toHaveBeenCalled();
    expect(within(chatgpt).getByTestId("dominance-notice")).toHaveTextContent(competitorAtLimitMessage("influencia"));
    expect(within(google).queryByTestId("dominance-notice")).toBeNull();
    expect(writes()).toEqual([]);
    fireEvent.click(actionFor(chatgpt, "Sicoob"));
    expect(within(chatgpt).queryByTestId("dominance-notice")).toBeNull();
    expect(actionFor(chatgpt, "Cresol")).toHaveAttribute("data-state", "add");
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
    expect(screen.getByTestId("dominance-competitors-count")).toHaveTextContent("9 de 10");
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    expect(actionFor(google, "Santander")).toHaveAttribute("data-state", "locked");
    fireEvent.click(actionFor(google, "Santander"));
    expect(within(google).getByTestId("dominance-notice")).toHaveTextContent(competitorAtLimitMessage("influencia"));
    expect(within(chatgpt).queryByTestId("dominance-notice")).toBeNull();
    const list = within(google).getByRole("list");
    const notice = within(google).getByTestId("dominance-notice");
    const legend = within(google).getByTestId("dominance-legend");
    expect(list.nextElementSibling).toBe(notice);
    expect(notice.nextElementSibling).toBe(legend);
    expect(legend.nextElementSibling).toBe(within(google).getByRole("button", { name: /Mostrar o restante do ranking/ }));
    expect(toast).toHaveBeenCalledTimes(2);
    expect(writes()).toEqual([]);
  });
  it.each([
    ["autoridade", false, false, null],
    ["influencia", true, false, null],
    [null, false, true, "autoridade"],
  ])("never locks unlimited plan/admin/trial choices %s %s %s", async (plano, isAdmin, isTrial, planoPretendido) => {
    subscription.mockReturnValue({ plano, isAdmin, isTrial, planoPretendido });
    db.push(...Array.from({ length: 10 }, (_, i) => makeRow(`Extra ${i}`, i + 5)));
    const { chatgpt } = await setup();
    expect(actionFor(chatgpt, "Cresol")).toHaveAttribute("data-state", "add");
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    fireEvent.click(screen.getByTestId("dominance-confirm"));
    await waitFor(() => expect(screen.queryByTestId("dominance-confirm")).toBeNull());
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
  });
  it("keeps the normal legend and orders legend and show-all without a registered line", async () => {
    const { chatgpt } = await setup();
    for (const card of [chatgpt, screen.getByTestId("dominance-engine-google_ai")]) {
      const legend = within(card).getByTestId("dominance-legend");
      expect(legend).toHaveTextContent("Clique em para adicionar a empresa aos seus concorrentes. Só vale depois de confirmar.");
      expect(legend.querySelector("svg")).toHaveClass("lucide-plus", "h-3.5", "w-3.5", "align-text-bottom");
      expect(legend.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
      expect(within(card).getByRole("list").nextElementSibling).toBe(legend);
    }
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    const legend = within(chatgpt).getByTestId("dominance-legend");
    const showAll = within(chatgpt).getByRole("button", { name: /Mostrar o restante do ranking/ });
    expect(within(chatgpt).getByRole("list").nextElementSibling).toBe(legend);
    expect(legend.nextElementSibling).toBe(showAll);
    expect(screen.queryByTestId("dominance-registered")).toBeNull();
  });
  it("omits the legend when all visible companies are registered", async () => {
    db = [makeRow("Sicoob", 0)];
    dominance.mockReturnValue({ data: { reading: { id: "r1", started_at: "2026-12-28T19:30:00Z" }, rows: [{ reading_id: "r1", question_id: "q", repetition: 1, engine: "chatgpt", cited: true, brand_position: 1, companies: [{ name: "Sicoob" }] }] }, isLoading: false, isError: false });
    const { chatgpt } = await setup();
    expect(within(chatgpt).queryByTestId("dominance-legend")).toBeNull();
  });
  it("shows the legend as soon as a visible company turns into a plus and hides it again when the mark is undone", async () => {
    db = [makeRow("Sicoob", 0)];
    dominance.mockReturnValue({ data: { reading: { id: "r1", started_at: "2026-12-28T19:30:00Z" }, rows: [{ reading_id: "r1", question_id: "q", repetition: 1, engine: "chatgpt", cited: true, brand_position: 1, companies: [{ name: "Sicoob" }] }] }, isLoading: false, isError: false });
    const { chatgpt } = await setup();
    expect(within(chatgpt).queryByTestId("dominance-legend")).toBeNull();
    fireEvent.click(actionFor(chatgpt, "Sicoob"));
    expect(actionFor(chatgpt, "Sicoob")).toHaveAttribute("data-state", "add");
    expect(within(chatgpt).getByTestId("dominance-legend")).toHaveTextContent("Clique em para adicionar a empresa aos seus concorrentes. Só vale depois de confirmar.");
    expect(writes()).toEqual([]);
    fireEvent.click(actionFor(chatgpt, "Sicoob"));
    expect(actionFor(chatgpt, "Sicoob")).toHaveAttribute("data-state", "remove");
    expect(within(chatgpt).queryByTestId("dominance-legend")).toBeNull();
    expect(writes()).toEqual([]);
  });
  it("outlines the status tags with brand tokens and no fill", async () => {
    const { chatgpt } = await setup();
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    fireEvent.click(actionFor(chatgpt, "Sicoob"));
    const tag = (name: string) => within(competitorRow(name)).getByTestId("dominance-competitor-tag");
    expect(tag("Cresol")).toHaveTextContent("vai entrar");
    expect(tag("Cresol")).toHaveClass("border", "border-success/50", "text-success");
    expect(tag("Sicoob")).toHaveTextContent("vai sair");
    expect(tag("Sicoob")).toHaveClass("border", "border-destructive/50", "text-destructive");
    expect(tag("Unicred")).toHaveTextContent("mantido");
    expect(tag("Unicred")).toHaveClass("border", "border-transparent", "text-foreground/70");
    for (const name of ["Cresol", "Sicoob", "Unicred"]) expect(tag(name).className).not.toMatch(/(?:^|\s)bg-/);
  });
  it("shares marks between both engine cards and the new card while keeping padlock notices local", async () => {
    const { chatgpt } = await setup(); const google = screen.getByTestId("dominance-engine-google_ai");
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    expect(actionFor(google, "Cresol")).toHaveAttribute("data-state", "remove");
    expect(within(chatgpt).queryByTestId("dominance-pending-hint")).toBeNull();
    expect(within(google).queryByTestId("dominance-pending-hint")).toBeNull();
    expect(within(google).queryByTestId("dominance-notice")).toBeNull();
    fireEvent.click(actionFor(google, "Sicoob"));
    expect(screen.getByTestId("dominance-competitors-count")).toHaveTextContent("5 de 10");
    expect(screen.getByTestId("dominance-confirm")).toHaveTextContent("Confirmar mudanças");
  });
  it("refreshes an already approved match on confirm without a write or result notice", async () => {
    const { chatgpt } = await setup(); db.push(makeRow("Cresol", 5));
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    fireEvent.click(screen.getByTestId("dominance-confirm"));
    await waitFor(() => expect(screen.queryByTestId("dominance-confirm")).toBeNull());
    expect(writes()).toEqual([]);
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
  });
  it("reactivates an unapproved match on confirm", async () => {
    db.push({ ...makeRow("Cresol", 5), aprovado_pelo_usuario: false });
    const { chatgpt } = await setup();
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    fireEvent.click(screen.getByTestId("dominance-confirm"));
    await waitFor(() => expect(screen.queryByTestId("dominance-confirm")).toBeNull());
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
    expect(writes()[0]).toEqual({ operation: "update", filters: [["id", ["c5"]]], payload: { aprovado_pelo_usuario: true } });
    expect(writes()).toHaveLength(1);
    expect(actionFor(chatgpt, "Cresol")).toHaveAttribute("data-state", "remove");
  });
  it("shows the limit notice on confirm if the fresh approved list fills the last spaces", async () => {
    const { chatgpt } = await setup(); db.push(...Array.from({ length: 5 }, (_, i) => makeRow(`Extra ${i}`, i + 5)));
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    fireEvent.click(screen.getByTestId("dominance-confirm"));
    await waitFor(() => expect(screen.getByTestId("dominance-competitors-notice")).toHaveTextContent(competitorAtLimitMessage("influencia")));
    expect(writes()).toEqual([]);
    expect(screen.getByTestId("dominance-confirm")).toBeInTheDocument();
  });
  it.each(["insert", "delete"])("shows a destructive toast, clears marks and hides the result on %s failure", async operation => {
    const { chatgpt, invalidate } = await setup();
    failure = operation;
    fireEvent.click(actionFor(chatgpt, operation === "delete" ? "Sicoob" : "Cresol"));
    fireEvent.click(screen.getByTestId("dominance-confirm"));
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: "Não conseguimos atualizar seus concorrentes", description: "Confira a lista e tente de novo.", variant: "destructive" }));
    expect(screen.queryByTestId("dominance-confirm")).toBeNull();
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
    expect(invalidate).toHaveBeenCalled();
  });
  it("un-marks with the same round button and restores the original state without writing", async () => {
    const { chatgpt } = await setup();
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    expect(toast).toHaveBeenNthCalledWith(1, expect.objectContaining({ title: "Cresol marcado. Falta confirmar." }));
    expect(screen.getByTestId("dominance-confirm")).toBeInTheDocument();
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    expect(toast).toHaveBeenNthCalledWith(2, expect.objectContaining({ title: "Cresol desmarcado." }));
    expect(actionFor(chatgpt, "Cresol")).toHaveAttribute("data-state", "add");
    expect(screen.queryByTestId("dominance-confirm")).toBeNull();
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
    expect(writes()).toEqual([]);
  });
  it("confirms a single removal without a result sentence", async () => {
    db = ["Sicoob", "Unicred", "Banco do Brasil", "Santander"].map(makeRow);
    const { } = await setup();
    const google = screen.getByTestId("dominance-engine-google_ai");
    fireEvent.click(actionFor(google, "Santander"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Santander desmarcado. Falta confirmar." }));
    expect(screen.getByTestId("dominance-competitors-count")).toHaveTextContent("3 de 10");
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
    fireEvent.click(screen.getByTestId("dominance-confirm"));
    await waitFor(() => expect(screen.queryByTestId("dominance-confirm")).toBeNull());
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
    expect(screen.getByTestId("dominance-competitors-count")).toHaveTextContent("3 de 10");
  });
  it("confirms two marks as one delete and one insert without a result notice", async () => {
    const { chatgpt } = await setup(); const google = screen.getByTestId("dominance-engine-google_ai");
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    fireEvent.click(actionFor(google, "Sicoob"));
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
    fireEvent.click(screen.getByTestId("dominance-confirm"));
    await waitFor(() => expect(screen.queryByTestId("dominance-confirm")).toBeNull());
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
    expect(screen.getByTestId("dominance-competitors-count")).toHaveTextContent("5 de 10");
    expect(writes().map(call => call.operation)).toEqual(["delete", "insert"]);
  });
  it("shows não apareceu for a marked company missing from one engine", async () => {
    db = [];
    dominance.mockReturnValue({ data: { reading: { id: "r1", started_at: "2026-12-28T19:30:00Z" }, rows: [
      { reading_id: "r1", question_id: "q1", repetition: 1, engine: "chatgpt", cited: true, brand_position: 1, companies: [{ name: "Solo" }] },
      { reading_id: "r1", question_id: "q1", repetition: 1, engine: "google_ai", cited: true, brand_position: 1, companies: [] },
    ] }, isLoading: false, isError: false });
    const { chatgpt } = await setup();
    fireEvent.click(actionFor(chatgpt, "Solo"));
    const row = competitorRow("Solo");
    expect(competitorCell(row, "google_ai")).toHaveTextContent("Google IA: não apareceu");
    expect(screen.getByTestId("dominance-no-competitors")).toBeInTheDocument();
  });
  it("prunes a stale mark when the competitors data changes", async () => {
    const { chatgpt, client } = await setup();
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    db.push(makeRow("Cresol", 5));
    await act(async () => { await client.invalidateQueries({ queryKey: ["competitors", "brand"] }); });
    await waitFor(() => expect(actionFor(chatgpt, "Cresol")).toHaveAttribute("data-state", "remove"));
    expect(screen.queryByTestId("dominance-confirm")).toBeNull();
    expect(writes()).toEqual([]);
  });
  it("adds and removes beforeunload with marks, including on unmount", async () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const { chatgpt, unmount } = await setup();
    try {
      fireEvent.click(actionFor(chatgpt, "Cresol"));
      await waitFor(() => expect(add).toHaveBeenCalledWith("beforeunload", expect.any(Function)));
      const handler = add.mock.calls.find(call => call[0] === "beforeunload")?.[1] as EventListener;
      fireEvent.click(actionFor(chatgpt, "Cresol"));
      await waitFor(() => expect(remove).toHaveBeenCalledWith("beforeunload", handler));
      fireEvent.click(actionFor(chatgpt, "Cresol"));
      unmount();
      expect(remove).toHaveBeenCalledWith("beforeunload", expect.any(Function));
    } finally { add.mockRestore(); remove.mockRestore(); }
  });
  it("removes the beforeunload handler after a successful confirmation", async () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const { chatgpt } = await setup();
    try {
      fireEvent.click(actionFor(chatgpt, "Cresol"));
      await waitFor(() => expect(add).toHaveBeenCalledWith("beforeunload", expect.any(Function)));
      fireEvent.click(screen.getByTestId("dominance-confirm"));
      await waitFor(() => expect(screen.queryByTestId("dominance-confirm")).toBeNull());
      expect(remove).toHaveBeenCalledWith("beforeunload", expect.any(Function));
    } finally { add.mockRestore(); remove.mockRestore(); }
  });
  it("shows no pending hint, help, preview or result notice, and still shows the confirmation-limit notice", async () => {
    const { chatgpt } = await setup();
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    expect(screen.queryByTestId("dominance-pending-hint")).toBeNull();
    expect(screen.queryByTestId("dominance-competitors-help")).toBeNull();
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
    expect(screen.queryByText("Revisar e confirmar")).toBeNull();
    expect(writes()).toEqual([]);
    fireEvent.click(screen.getByTestId("dominance-confirm"));
    await waitFor(() => expect(screen.queryByTestId("dominance-confirm")).toBeNull());
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
    expect(screen.queryByTestId("dominance-pending-hint")).toBeNull();
    expect(screen.queryByTestId("dominance-competitors-help")).toBeNull();
    expect(screen.queryByText("Revisar e confirmar")).toBeNull();
    expect(screen.queryByTestId("dominance-confirm")).toBeNull();
    await waitFor(() => expect(competitorRow("Cresol")).toHaveTextContent("mantido"));
    fireEvent.click(actionFor(screen.getByTestId("dominance-engine-google_ai"), "Santander"));
    expect(screen.queryByTestId("dominance-competitors-notice")).toBeNull();
    db.push(...Array.from({ length: 4 }, (_, i) => makeRow(`Extra ${i}`, i + 6)));
    const previousWrites = writes().length;
    fireEvent.click(screen.getByTestId("dominance-confirm"));
    await waitFor(() => expect(screen.getByTestId("dominance-competitors-notice")).toHaveTextContent(competitorAtLimitMessage("influencia")));
    expect(writes()).toHaveLength(previousWrites);
    expect(screen.getByTestId("dominance-confirm")).toBeInTheDocument();
  });
  it("keeps the new card absent when there are no registered companies and no marks", async () => {
    db = [];
    await setup();
    expect(screen.queryByTestId("dominance-competitors")).toBeNull();
  });
  it("shows one short toast per click that changes a mark and never for a padlock", async () => {
    const { chatgpt } = await setup();
    for (const name of ["Cresol", "Sicoob", "Sicoob", "Cresol"]) fireEvent.click(actionFor(chatgpt, name));
    const titles = ["Cresol marcado. Falta confirmar.", "Sicoob desmarcado. Falta confirmar.", "Sicoob marcado. Falta confirmar.", "Cresol desmarcado."];
    titles.forEach((title, index) => expect(toast).toHaveBeenNthCalledWith(index + 1, expect.objectContaining({ title })));
    expect(toast).toHaveBeenCalledTimes(4);
    toast.mock.calls.forEach(([message]) => {
      expect(message).toHaveProperty("duration", 2500);
      expect(message).not.toHaveProperty("variant");
    });
    expect(writes()).toEqual([]);
  });
  it("centers the status tags inside their pill", async () => {
    const { chatgpt } = await setup();
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    fireEvent.click(actionFor(chatgpt, "Sicoob"));
    for (const [name, text] of [["Cresol", "vai entrar"], ["Sicoob", "vai sair"], ["Unicred", "mantido"]]) {
      const tag = within(competitorRow(name)).getByTestId("dominance-competitor-tag");
      expect(tag).toHaveTextContent(text);
      expect(tag).toHaveClass("text-center");
      expect(tag).not.toHaveClass("text-right", "sm:text-right");
    }
  });
  it("keeps all new copy exact and the changed components on semantic tokens without banned vocabulary", () => {
    expect(copy.clickMarked("Cresol", true)).toBe("Cresol marcado. Falta confirmar.");
    expect(copy.clickMarked("Cresol", false)).toBe("Cresol marcado.");
    expect(copy.clickUnmarked("Sicoob", true)).toBe("Sicoob desmarcado. Falta confirmar.");
    expect(copy.clickUnmarked("Sicoob", false)).toBe("Sicoob desmarcado.");
    expect(copy.legendAdd).toEqual({ before: "Clique em", after: "para adicionar a empresa aos seus concorrentes. Só vale depois de confirmar." });
    expect(copy.legendLimit(10)).toEqual({ start: "Seu plano já chegou ao limite de 10 concorrentes. Clique em", end: "para tirar um e abrir espaço." });
    expect(copy.actionErrorText).toBe("Confira a lista e tente de novo.");
    for (const path of ["src/components/dashboard/dominancia/DominanceSection.tsx", "src/components/dashboard/dominancia/CompetitorsCard.tsx", "src/components/dashboard/dominancia/dominance-copy.ts"]) {
      const code = readFileSync(path, "utf8");
      expect(code).not.toContain("Desfazer");
      expect(code).not.toMatch(/leitura|rodada|coleta|a bordo|\bvoo\b|citada pela IA|\b(?:Sparkles?|Stars?|Wand\w*)\b/i);
      expect(code).not.toMatch(/#[0-9a-f]{3,8}\b/i);
      expect(code).not.toMatch(/\b(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/);
      expect(code).not.toMatch(/text-muted-foreground|gradient|shadow/);
    }
  });
});

describe("P213 phone ranking structure (jsdom does not measure layout)", () => {
  it("opts every engine row into the phone grid and sm flex, including expanded rows and Claude", async () => {
    const rows = referenceRows();
    dominance.mockReturnValue({ data: { reading: { id: "r1", status: "completed", started_at: "2026-12-28T19:30:00Z" }, rows: [...rows, ...rows.filter(row => row.engine === "chatgpt").map(row => ({ ...row, engine: "claude" }))] }, isLoading: false, isError: false });
    await setup();
    const cards = within(screen.getByTestId("dominance-grid")).getAllByTestId(/dominance-engine-/);
    expect(cards).toHaveLength(3);
    for (const card of cards) {
      const check = () => within(card).getAllByTestId("dominance-row").forEach(row => {
        expect(row).toHaveClass("grid", "grid-cols-[1.5rem_minmax(0,1fr)_3rem]", "items-center", "gap-x-3", "gap-y-1", "sm:flex", "sm:gap-3");
        expect(row).not.toHaveClass("flex");
        expect(row).toHaveClass("[&>[data-testid=dominance-row-action]]:col-start-3", "[&>[data-testid=dominance-row-action]]:row-start-1", "[&>[data-testid=dominance-row-action]]:justify-self-end");
      });
      check(); expand(card); check();
    }
    expect(writes()).toEqual([]);
  });
  it("keeps summary rows on their exact single-line classes without the opt-in", async () => {
    await setup();
    for (const row of within(screen.getByTestId("dominance-summary")).getAllByTestId("dominance-row")) {
      const brand = row.querySelector('[data-testid="dominance-you"]') !== null;
      expect(row.className).toBe(`flex items-center gap-3 rounded-lg border px-2 py-1.5 ${brand ? "border-primary/30 bg-primary/10" : "border-transparent"}`);
      expect(row).not.toHaveClass("grid", "sm:flex");
      expect(row.children[1].className).toBe("flex w-28 min-w-0 shrink-0 items-center gap-1.5 sm:w-40");
      expect(row.children).toHaveLength(4);
      expect(row.lastElementChild).toBe(row.children[3]);
    }
  });
  it("keeps rank, name, bar, percentage and action in DOM order with the bar first aria-hidden", async () => {
    await setup();
    for (const card of within(screen.getByTestId("dominance-grid")).getAllByTestId(/dominance-engine-/)) {
      for (const row of within(card).getAllByTestId("dominance-row")) {
        expect(row.children).toHaveLength(5);
        const [rank, name, bar, percentage, action] = Array.from(row.children);
        expect(rank).toBe(within(row).getByTestId("dominance-rank"));
        expect(name.querySelector(".truncate")).not.toBeNull();
        expect(row.querySelector('[aria-hidden="true"]')).toBe(bar);
        expect(bar).toHaveAttribute("aria-hidden", "true");
        expect(percentage.textContent).toMatch(/^\d+%$/);
        expect(percentage.nextElementSibling).toBe(action);
        expect(action).toBe(within(row).getByTestId("dominance-row-action"));
        expect(row.lastElementChild).toBe(action);
      }
    }
  });
  it("gives the phone name the flexible column without a bare fixed width and retains truncation", async () => {
    await setup();
    for (const row of within(screen.getByTestId("dominance-grid")).getAllByTestId("dominance-row")) {
      const name = row.children[1];
      expect(name).toHaveClass("min-w-0", "col-start-2", "row-start-1", "sm:w-40", "sm:col-auto", "sm:row-auto");
      expect(name.querySelector(".truncate")).toHaveClass("truncate");
      expect(name.className).not.toMatch(/(?:^|\s)w-(?:28|40)(?:\s|$)/);
    }
  });
  it("preserves brand styling, the fill percentage and the last-child invisible 28px spacer", async () => {
    await setup();
    for (const card of within(screen.getByTestId("dominance-grid")).getAllByTestId(/dominance-engine-/)) {
      const row = rowFor(card, "Sicredi");
      expect(row).toHaveClass("rounded-lg", "border", "px-2", "py-1.5", "border-primary/30", "bg-primary/10");
      expect(row.children[0]).toHaveClass("w-6", "text-primary");
      expect(row.querySelector(".truncate")).toHaveClass("font-semibold");
      expect(row.children[2]).toHaveClass("bg-primary/20", "col-start-2", "row-start-2");
      expect((row.children[2].firstElementChild as HTMLElement).style.width).toBe(row.children[3].textContent);
      expect(row.lastElementChild).toHaveAttribute("data-state", "brand");
      expect(row.lastElementChild).toHaveAttribute("aria-hidden", "true");
      expect(row.lastElementChild).toHaveClass("h-7", "w-7", "shrink-0", "rounded-full");
    }
  });
  it("retains desktop widths and resets all grid positions without changing button geometry", async () => {
    await setup();
    for (const row of within(screen.getByTestId("dominance-grid")).getAllByTestId("dominance-row")) {
      expect(row.children[0]).toHaveClass("w-6", "col-start-1", "row-start-1", "sm:col-auto", "sm:row-auto");
      expect(row.children[1]).toHaveClass("sm:w-40", "shrink-0");
      expect(row.children[2]).toHaveClass("flex-1", "min-w-0", "sm:col-auto", "sm:row-auto");
      expect(row.children[3]).toHaveClass("w-12", "text-right", "col-start-3", "row-start-2", "sm:col-auto", "sm:row-auto");
      expect(row).toHaveClass("sm:[&>[data-testid=dominance-row-action]]:col-auto", "sm:[&>[data-testid=dominance-row-action]]:row-auto", "sm:[&>[data-testid=dominance-row-action]]:justify-self-auto");
      const action = row.lastElementChild!;
      expect(action).toHaveClass("h-7", "w-7");
      if (action.tagName === "BUTTON") expect(action).toHaveClass("before:-inset-2", "focus-visible:ring-2");
    }
  });
  it("keeps the changed component on brand tokens with no gradient or shadow", () => {
    const code = readFileSync("src/components/dashboard/dominancia/DominanceSection.tsx", "utf8");
    expect(code).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(code).not.toMatch(/\b(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/);
    expect(code).not.toMatch(/text-muted-foreground|gradient|shadow/);
  });
});

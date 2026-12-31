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

type Call = { operation: string; payload?: Record<string, unknown>; filters: [string, unknown][] };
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
      const matches = (row: Competitor) => call.filters.every(([key, value]) => row[key as keyof Competitor] === value);
      if (call.operation === "read") return { data: db.filter(matches).map(row => ({ ...row })).sort((a, b) => a.created_at.localeCompare(b.created_at)), error: null };
      if (call.operation === "delete") { db = db.filter(row => !matches(row)); return { data: null, error: null }; }
      if (call.operation === "update") { db = db.map(row => matches(row) ? { ...row, ...call.payload } as Competitor : row); return { data: null, error: null }; }
      const row = { id: `new-${++sequence}`, url: null, created_at: "2026-12-31T12:00:00Z", ...call.payload } as Competitor;
      db.push(row); return { data: { id: row.id }, error: null };
    })();
    const chain = {
      select: () => chain,
      eq: (key: string, value: unknown) => { call.filters.push([key, value]); return chain; },
      order: () => chain,
      insert: (payload: Record<string, unknown>) => { call.operation = "insert"; call.payload = payload; return chain; },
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
  render(<QueryClientProvider client={client}><MemoryRouter><DominanceSection brandId="brand" brandName="Sicredi" /></MemoryRouter></QueryClientProvider>);
  const chatgpt = await screen.findByTestId("dominance-engine-chatgpt");
  return { chatgpt, client, invalidate };
}
const writes = () => calls.filter(call => call.operation !== "read");
const rowFor = (card: HTMLElement, name: string) => within(card).getAllByTestId("dominance-row").find(row => row.querySelector(".truncate")!.textContent === name)!;
const actionFor = (card: HTMLElement, name: string) => within(rowFor(card, name)).getByTestId("dominance-row-action");
const expand = (card: HTMLElement) => fireEvent.click(within(card).getByRole("button", { name: /Mostrar o restante do ranking/ }));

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
    expand(chatgpt);
    expect(actionFor(chatgpt, "Bradesco")).toHaveAttribute("data-state", "remove");
  });
  it("adds once, refreshes both cards and the registered line, then undoes the single insertion", async () => {
    const { chatgpt, invalidate } = await setup();
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    const notice = await within(chatgpt).findByTestId("dominance-notice");
    expect(notice).toHaveTextContent("Cresol entrou nos seus concorrentes (6 de 10).");
    expect(within(notice).getByRole("button", { name: "Desfazer" })).toBeInTheDocument();
    expect(writes()).toEqual([{ operation: "insert", filters: [], payload: { brand_id: "brand", nome: "Cresol", sugerido_por_ia: false, aprovado_pelo_usuario: true } }]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["competitors", "brand"] });
    for (const card of [chatgpt, screen.getByTestId("dominance-engine-google_ai")]) {
      expect(actionFor(card, "Cresol")).toHaveAttribute("data-state", "remove");
      expect(within(card).getByTestId("dominance-registered")).toHaveTextContent("Cresol 3º");
    }
    fireEvent.click(within(notice).getByRole("button", { name: "Desfazer" }));
    await waitFor(() => expect(within(chatgpt).queryByTestId("dominance-notice")).toBeNull());
    expect(actionFor(chatgpt, "Cresol")).toHaveAttribute("data-state", "add");
    expect(writes()[1]).toEqual({ operation: "delete", filters: [["id", "new-1"]] });
    expect(db.map(row => row.nome)).toEqual(COMPETITORS);
  });
  it("removes an originally registered row by id and restores the same row and order with undo", async () => {
    const original = { ...db[0] };
    const { chatgpt } = await setup();
    fireEvent.click(actionFor(chatgpt, "Sicoob"));
    const notice = await within(chatgpt).findByTestId("dominance-notice");
    expect(notice).toHaveTextContent("Sicoob saiu dos seus concorrentes (4 de 10).");
    expect(writes()).toEqual([{ operation: "delete", filters: [["id", "c0"]] }]);
    expect(actionFor(chatgpt, "Sicoob")).toHaveAttribute("data-state", "add");
    fireEvent.click(within(notice).getByRole("button", { name: "Desfazer" }));
    await waitFor(() => expect(actionFor(chatgpt, "Sicoob")).toHaveAttribute("data-state", "remove"));
    expect(within(chatgpt).queryByTestId("dominance-notice")).toBeNull();
    expect(writes()[1]).toEqual({ operation: "insert", filters: [], payload: original });
    expect(db.find(row => row.id === original.id)).toEqual(original);
    expect(db.map(row => row.id).sort()).toEqual(COMPETITORS.map((_, i) => `c${i}`));
  });
  it("ignores a double click and keeps busy buttons in the DOM until refetch finishes", async () => {
    const { chatgpt } = await setup();
    let finish!: () => void; readGate = new Promise<void>(resolve => { finish = resolve; });
    const button = actionFor(chatgpt, "Cresol");
    fireEvent.click(button); fireEvent.click(button);
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toBeInTheDocument();
    fireEvent.click(actionFor(chatgpt, "Sicoob"));
    await act(async () => { readGate = null; finish(); });
    await within(chatgpt).findByTestId("dominance-notice");
    expect(writes()).toHaveLength(1); expect(writes()[0].operation).toBe("insert");
  });
  it("locks all unregistered rows at ten, shows the message without writing, and removal opens space", async () => {
    db.push(...Array.from({ length: 5 }, (_, i) => makeRow(`Extra ${i}`, i + 5)));
    const { chatgpt } = await setup();
    for (const card of [chatgpt, screen.getByTestId("dominance-engine-google_ai")]) {
      within(card).getAllByTestId("dominance-row-action").forEach(button => {
        expect(button.dataset.state).not.toBe("add");
        if (button.dataset.state === "locked") {
          expect(button).toHaveAccessibleName(copy.lockLabel); expect(button).toHaveAttribute("title", copy.lockTitle);
          expect(button).toHaveClass("border-dashed", "text-foreground/70");
          expect(button.querySelector("svg")).toHaveClass("lucide-lock");
        }
      });
    }
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    const lockedNotice = within(chatgpt).getByTestId("dominance-notice");
    expect(lockedNotice).toHaveTextContent(competitorAtLimitMessage("influencia"));
    expect(within(lockedNotice).queryByRole("button", { name: "Desfazer" })).toBeNull();
    expect(writes()).toEqual([]);
    expect(within(chatgpt).getByTestId("dominance-legend")).toHaveTextContent("Seu plano já chegou ao limite de 10 concorrentes. Clique em para tirar um e abrir espaço.");
    fireEvent.click(actionFor(chatgpt, "Sicoob"));
    await waitFor(() => expect(actionFor(chatgpt, "Cresol")).toHaveAttribute("data-state", "add"));
    expect(within(chatgpt).getByTestId("dominance-notice")).toHaveTextContent("Sicoob saiu dos seus concorrentes (9 de 10).");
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
    const notice = await within(chatgpt).findByTestId("dominance-notice");
    expect(notice).toHaveTextContent("Cresol entrou nos seus concorrentes.");
    expect(notice.textContent).not.toMatch(/de \d|\(/);
  });
  it("uses only visible add rows for the normal legend and keeps the required sibling order", async () => {
    const { chatgpt } = await setup();
    const google = screen.getByTestId("dominance-engine-google_ai");
    for (const card of [chatgpt, google]) {
      const legend = within(card).getByTestId("dominance-legend");
      expect(legend).toHaveTextContent("Clique em para adicionar a empresa aos seus concorrentes.");
      expect(legend.querySelector("svg")).toHaveClass("lucide-plus", "h-3.5", "w-3.5", "align-text-bottom");
      expect(legend.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
      expect(within(card).getByRole("list").nextElementSibling).toBe(legend);
    }
    expand(chatgpt);
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    const notice = await within(chatgpt).findByTestId("dominance-notice");
    const legend = within(chatgpt).getByTestId("dominance-legend");
    const showAll = within(chatgpt).getByRole("button", { name: "Mostrar menos" });
    const registered = within(chatgpt).getByTestId("dominance-registered");
    expect(within(chatgpt).getByRole("list").nextElementSibling).toBe(notice);
    expect(notice.nextElementSibling).toBe(legend); expect(legend.nextElementSibling).toBe(showAll); expect(showAll.nextElementSibling).toBe(registered);
    expect(notice).toHaveAttribute("role", "status");
    expect(notice).toHaveClass("mt-3", "flex", "items-center", "justify-between", "gap-3", "rounded-lg", "bg-muted", "px-3", "py-2", "text-xs", "text-foreground");
  });
  it("omits the legend when all visible companies are registered", async () => {
    db = [makeRow("Sicoob", 0)];
    dominance.mockReturnValue({ data: { reading: { id: "r1", started_at: "2026-12-28T19:30:00Z" }, rows: [{ reading_id: "r1", question_id: "q", repetition: 1, engine: "chatgpt", cited: true, brand_position: 1, companies: [{ name: "Sicoob" }] }] }, isLoading: false, isError: false });
    const { chatgpt } = await setup();
    expect(within(chatgpt).queryByTestId("dominance-legend")).toBeNull();
  });
  it("replaces notices independently in each card", async () => {
    const { chatgpt } = await setup(); const google = screen.getByTestId("dominance-engine-google_ai");
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    await within(chatgpt).findByTestId("dominance-notice");
    expect(within(google).queryByTestId("dominance-notice")).toBeNull();
    fireEvent.click(actionFor(google, "Sicoob"));
    expect(await within(google).findByTestId("dominance-notice")).toHaveTextContent("Sicoob saiu dos seus concorrentes (5 de 10).");
    expect(within(chatgpt).getByTestId("dominance-notice")).toHaveTextContent("Cresol entrou nos seus concorrentes (6 de 10).");
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    await waitFor(() => expect(within(chatgpt).getByTestId("dominance-notice")).toHaveTextContent("Cresol saiu dos seus concorrentes (4 de 10)."));
  });
  it("refreshes an already approved match without a notice or write", async () => {
    const { chatgpt } = await setup(); db.push(makeRow("Cresol", 5));
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    await waitFor(() => expect(actionFor(chatgpt, "Cresol")).toHaveAttribute("data-state", "remove"));
    expect(writes()).toEqual([]); expect(within(chatgpt).queryByTestId("dominance-notice")).toBeNull();
  });
  it("reactivates an unapproved match and undo restores unapproved status", async () => {
    db.push({ ...makeRow("Cresol", 5), aprovado_pelo_usuario: false });
    const { chatgpt } = await setup();
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    const notice = await within(chatgpt).findByTestId("dominance-notice");
    expect(notice).toHaveTextContent("Cresol entrou nos seus concorrentes (6 de 10).");
    expect(writes()[0]).toEqual({ operation: "update", filters: [["id", "c5"]], payload: { aprovado_pelo_usuario: true } });
    fireEvent.click(within(notice).getByRole("button", { name: "Desfazer" }));
    await waitFor(() => expect(actionFor(chatgpt, "Cresol")).toHaveAttribute("data-state", "add"));
    expect(writes()[1]).toEqual({ operation: "update", filters: [["id", "c5"]], payload: { aprovado_pelo_usuario: false } });
  });
  it("shows the limit notice if the fresh approved list fills the last spaces", async () => {
    const { chatgpt } = await setup(); db.push(...Array.from({ length: 5 }, (_, i) => makeRow(`Extra ${i}`, i + 5)));
    fireEvent.click(actionFor(chatgpt, "Cresol"));
    expect(await within(chatgpt).findByTestId("dominance-notice")).toHaveTextContent(competitorAtLimitMessage("influencia"));
    expect(writes()).toEqual([]);
  });
  it.each(["insert", "delete", "undo"])("shows a destructive toast and clears notices on %s failure", async operation => {
    const { chatgpt } = await setup();
    if (operation === "undo") {
      fireEvent.click(actionFor(chatgpt, "Cresol"));
      const notice = await within(chatgpt).findByTestId("dominance-notice"); failure = "delete";
      fireEvent.click(within(notice).getByRole("button", { name: "Desfazer" }));
    } else {
      failure = operation;
      fireEvent.click(actionFor(chatgpt, operation === "delete" ? "Sicoob" : "Cresol"));
    }
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: "Não conseguimos atualizar seus concorrentes", description: "Tente de novo em instantes.", variant: "destructive" }));
    expect(within(chatgpt).queryByTestId("dominance-notice")).toBeNull();
  });
  it("keeps all new copy exact and the component on semantic tokens without banned vocabulary", () => {
    expect(copy.noticeAdded("Cresol", 6, 10)).toBe("Cresol entrou nos seus concorrentes (6 de 10).");
    expect(copy.noticeRemoved("Sicoob", 4, 10)).toBe("Sicoob saiu dos seus concorrentes (4 de 10).");
    expect(copy.noticeAdded("Cresol", 16, null)).toBe("Cresol entrou nos seus concorrentes.");
    expect(copy.noticeRemoved("Sicoob", 14, null)).toBe("Sicoob saiu dos seus concorrentes.");
    expect(copy.legendAdd).toEqual({ before: "Clique em", after: "para adicionar a empresa aos seus concorrentes." });
    expect(copy.legendLimit(10)).toEqual({ start: "Seu plano já chegou ao limite de 10 concorrentes. Clique em", end: "para tirar um e abrir espaço." });
    for (const path of ["src/components/dashboard/dominancia/DominanceSection.tsx", "src/components/dashboard/dominancia/dominance-copy.ts"]) {
      const code = readFileSync(path, "utf8");
      expect(code).not.toMatch(/leitura|rodada|coleta|a bordo|\bvoo\b|\b(?:Sparkles?|Stars?|Wand\w*)\b/i);
      expect(code).not.toMatch(/#[0-9a-f]{3,8}\b/i);
      expect(code).not.toMatch(/\b(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/);
      expect(code).not.toContain("text-muted-foreground");
    }
  });
});

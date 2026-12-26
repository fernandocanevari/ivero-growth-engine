import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
import { QuestionsSection } from "./QuestionsSection";
import { CollectionReviewCard } from "./QuestionReviewNotice";
import { questionCopy, questionErrors } from "./questions-copy";
import { collectionQuestionsKey } from "@/hooks/useCollectionQuestions";
import type { QuestionsStatus } from "@/lib/collection-questions-client";
const texts = ["Como escolher um dentista?", "Qual tratamento é acessível?", "Como avaliar a qualidade?", "Qual opção atende crianças?", "Como cuidar dos dentes sensíveis?"];
const suggestion = { questions: texts, source: "site" as const, site_read_at: "2026-12-26T01:00:00Z", created_at: "2026-12-26T01:00:00Z" };
const base: QuestionsStatus = { ok: true, questions: [], locked_until: null, adjustable: false, can_change: true, review_due: false, suggestions_left_today: 3, latest_suggestion: null, latest_reading: null, next_reading_not_before: null, plan_allowed: true };
const confirmed = texts.map((texto, i) => ({ id: `q${i}`, texto, origem: "ivero" }));
const clients: QueryClient[] = [];
function setup(overrides: Partial<QuestionsStatus> = {}, node?: React.ReactNode) {
  let status = { ...base, ...overrides };
  invoke.mockImplementation(async (_name, { body }) => {
    if (body.action === "status") return { data: status, error: null };
    if (body.action === "suggest") return { data: { ok: true, ...suggestion }, error: null };
    status = { ...status, questions: body.questions.map((texto: string, i: number) => ({ id: `n${i}`, texto, origem: "cliente" })), latest_suggestion: null, adjustable: true };
    return { data: { ok: true }, error: null };
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }); clients.push(client);
  const view = render(<QueryClientProvider client={client}><MemoryRouter>{node ?? <QuestionsSection brandId="brand" />}</MemoryRouter></QueryClientProvider>);
  return { client, view, setStatus: (next: QuestionsStatus) => { status = next; } };
}
const actions = () => invoke.mock.calls.map(call => call[1].body.action);
const enterEditor = async () => { fireEvent.click(await screen.findByRole("button", { name: "Sugerir perguntas" })); await screen.findByLabelText("Pergunta 1", { exact: true }); };
beforeEach(() => { invoke.mockReset(); localStorage.clear(); Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" }); });
afterEach(() => { cleanup(); clients.forEach(c => c.clear()); clients.length = 0; vi.useRealTimers(); });
describe("five question screen", () => {
  it("never suggests or confirms on mount or status refetch", async () => {
    const h = setup(); await screen.findByText(questionCopy.startTitle);
    await act(async () => { await h.client.invalidateQueries({ queryKey: collectionQuestionsKey("brand") }); });
    expect(actions()).toEqual(["status", "status"]);
  });
  it("S0 quietly offers the existing plans link", async () => {
    setup({ plan_allowed: false, can_change: false }); await screen.findByText(questionCopy.planTitle);
    expect(screen.getByRole("link", { name: "Ver planos" })).toHaveAttribute("href", "/dashboard/assinatura");
    expect(screen.queryByRole("button", { name: "Sugerir perguntas" })).toBeNull(); expect(actions()).toEqual(["status"]);
  });
  it("S1 with zero allowance disables suggestions and explains the limit", async () => {
    setup({ suggestions_left_today: 0 }); expect(await screen.findByRole("button", { name: "Sugerir perguntas" })).toBeDisabled();
    expect(screen.getByText(questionCopy.rateLimited)).toBeInTheDocument(); expect(actions()).toEqual(["status"]);
  });
  it("S1 reuses the paid latest suggestion without calling suggest", async () => {
    setup({ latest_suggestion: suggestion }); expect(await screen.findByLabelText("Pergunta 1", { exact: true })).toHaveValue(texts[0]);
    expect(screen.getAllByRole("textbox")).toHaveLength(5); expect(actions()).toEqual(["status"]);
    expect(screen.getByText("Preparadas a partir do seu site, consultado em 25/12")).toBeInTheDocument();
  });
  it("S2 registration source keeps its exact warning", async () => {
    setup({ latest_suggestion: { ...suggestion, source: "cadastro" } }); await screen.findByLabelText("Pergunta 1", { exact: true });
    expect(screen.getByText(questionCopy.registration)).toBeInTheDocument();
  });
  it("protects a pending suggestion from double clicks", async () => {
    setup(); const button = await screen.findByRole("button", { name: "Sugerir perguntas" });
    let finish!: (value: any) => void;
    invoke.mockImplementation((_name, { body }) => body.action === "status" ? Promise.resolve({ data: base }) : new Promise(resolve => { finish = resolve; }));
    fireEvent.click(button); fireEvent.click(button);
    await screen.findByText(questionCopy.preparing); expect(button).toBeDisabled(); expect(actions().filter(a => a === "suggest")).toHaveLength(1);
    await act(async () => { finish({ data: { ok: true, ...suggestion } }); });
  });
  it.each([true, false])("confirmation dialog has correct first-window wording: %s", async first => {
    setup({ latest_suggestion: suggestion, latest_reading: first ? null : { status: "completed", started_at: "2026-12-25", finished_at: "2026-12-25" } });
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar estas 5 perguntas" }));
    const dialog = screen.getByRole("alertdialog"); expect(within(dialog).getByText(first ? questionCopy.firstConfirmation : questionCopy.confirmation)).toBeInTheDocument();
    expect(actions()).not.toContain("confirm"); fireEvent.click(within(dialog).getByRole("button", { name: "Voltar" })); expect(actions()).not.toContain("confirm");
  });
  it("sends five edited texts in order only after dialog approval", async () => {
    setup({ latest_suggestion: suggestion }); await screen.findByLabelText("Pergunta 1", { exact: true });
    fireEvent.change(screen.getByLabelText("Pergunta 2", { exact: true }), { target: { value: "Qual tratamento serve para crianças?" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar estas 5 perguntas" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Confirmar" }));
    await screen.findByText("As 5 perguntas da sua marca");
    expect(invoke.mock.calls.find(c => c[1].body.action === "confirm")?.[1].body.questions).toEqual([texts[0], "Qual tratamento serve para crianças?", ...texts.slice(2)]);
    expect(actions().filter(a => a === "status").length).toBeGreaterThan(1);
  });
  it("protects pending confirmation from double clicks", async () => {
    setup({ latest_suggestion: suggestion }); fireEvent.click(await screen.findByRole("button", { name: "Confirmar estas 5 perguntas" }));
    let finish!: (value: any) => void; invoke.mockImplementation((_name, { body }) => body.action === "status" ? Promise.resolve({ data: { ...base, latest_suggestion: suggestion } }) : new Promise(resolve => { finish = resolve; }));
    const button = within(screen.getByRole("alertdialog")).getByRole("button", { name: "Confirmar" }); fireEvent.click(button); fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled()); expect(actions().filter(a => a === "confirm")).toHaveLength(1);
    await act(async () => { finish({ data: { ok: false, reason: "locked", message: "Aguarde este prazo." } }); });
    expect(await screen.findByRole("alert")).toHaveTextContent("Aguarde este prazo.");
  });
  it.each([...Object.keys(questionErrors), "unknown"])("HTTP 400 maps %s only under the indexed field", async reason => {
    setup({ latest_suggestion: suggestion }); await screen.findByLabelText("Pergunta 1", { exact: true });
    const status = { ...base, latest_suggestion: suggestion };
    invoke.mockImplementation(async (_name, { body }) => body.action === "status" ? { data: status } : { error: { context: new Response(JSON.stringify({ ok: false, reason: "invalid_questions", message: "Confira suas perguntas.", failures: [{ index: 2, reason }] }), { status: 400 }) } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar estas 5 perguntas" })); fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(screen.getByLabelText("Pergunta 3", { exact: true })).toHaveAttribute("aria-invalid", "true"));
    expect(screen.getByLabelText("Pergunta 3", { exact: true }).parentElement).toHaveTextContent(questionErrors[reason] ?? "Ajuste esta pergunta e tente de novo.");
    expect(screen.getByLabelText("Pergunta 2", { exact: true })).toHaveAttribute("aria-invalid", "false");
  });
  it.each(["plan_not_allowed", "reading_in_progress", "locked", "suggestion_in_progress", "rate_limited", "provider_unavailable", "generation_failed", "site_read_failed", "site_reader_busy", "login_required", "access_denied", "collection_questions_failed"])("refusal %s stays inline with only the approved replacements", async reason => {
    setup(); await screen.findByText(questionCopy.startTitle);
    invoke.mockImplementation(async (_name, { body }) => body.action === "status" ? { data: base } : { data: { ok: false, reason, message: "Mensagem exata do servidor." } });
    fireEvent.click(screen.getByRole("button", { name: "Sugerir perguntas" }));
    const expected = reason === "plan_not_allowed" ? "Seu plano atual não inclui estas perguntas." : reason === "reading_in_progress" ? "Estamos perguntando às IAs agora. Aguarde a conclusão para mudar as perguntas." : "Mensagem exata do servidor.";
    expect(await screen.findByRole("alert")).toHaveTextContent(expected);
    expect(actions().filter(a => a === "suggest")).toHaveLength(1);
  });
  it("network failure stays inline and never retries suggestions", async () => {
    setup(); await screen.findByText(questionCopy.startTitle); invoke.mockResolvedValue({ error: new Error("connection") });
    fireEvent.click(screen.getByRole("button", { name: "Sugerir perguntas" })); expect(await screen.findByRole("alert")).toHaveTextContent(questionCopy.network);
    expect(actions().filter(a => a === "suggest")).toHaveLength(1);
  });
  it("asks before replacing edits and keeps them until a successful response", async () => {
    setup({ latest_suggestion: suggestion }); const field = await screen.findByLabelText("Pergunta 1", { exact: true });
    fireEvent.change(field, { target: { value: "O que eu escrevi aqui?" } }); fireEvent.click(screen.getByRole("button", { name: "Pedir outras sugestões" }));
    expect(within(screen.getByRole("alertdialog")).getByText(questionCopy.replace)).toBeInTheDocument(); expect(actions()).not.toContain("suggest");
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Voltar" })); expect(field).toHaveValue("O que eu escrevi aqui?");
    fireEvent.click(screen.getByRole("button", { name: "Pedir outras sugestões" })); fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Trocar" }));
    await waitFor(() => expect(screen.getByLabelText("Pergunta 1", { exact: true })).toHaveValue(texts[0]));
  });
  it("cancel asks before discarding edits and returns to S1", async () => {
    setup({ latest_suggestion: suggestion }); fireEvent.change(await screen.findByLabelText("Pergunta 1", { exact: true }), { target: { value: "Outra pergunta aqui?" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" })); expect(screen.getByRole("alertdialog")).toHaveTextContent(questionCopy.discard);
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Descartar" })); await screen.findByRole("button", { name: "Sugerir perguntas" }); expect(actions()).toEqual(["status"]);
  });
  it("adjust opens confirmed texts without suggesting and cancel returns to S3", async () => {
    setup({ questions: confirmed, adjustable: true }); fireEvent.click(await screen.findByRole("button", { name: "Ajustar perguntas" }));
    expect(screen.getByLabelText("Pergunta 1", { exact: true })).toHaveValue(texts[0]); expect(actions()).toEqual(["status"]);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" })); await screen.findByText("As 5 perguntas da sua marca");
  });
  it.each([null, "reserved", "running", "completed", "partial", "failed"])("S3 progress %s uses customer wording and Brazil dates", async progress => {
    setup({ questions: confirmed, can_change: !["reserved", "running"].includes(progress ?? ""), locked_until: "2027-04-05T01:00:00Z", latest_reading: progress ? { status: progress, questions_done: 2, questions_total: 5, started_at: "2026-12-26T01:00:00Z", finished_at: "2026-12-26T02:00:00Z" } : null });
    await screen.findByText("As 5 perguntas da sua marca"); expect(screen.getByText("Perguntas fixas até 04/04.")).toBeInTheDocument();
    const text = progress === null ? questionCopy.noProgress : progress === "reserved" ? questionCopy.reserved : progress === "running" ? "Perguntando às IAs agora: 2 de 5 perguntas respondidas." : progress === "failed" ? questionCopy.failed : "Última vez que perguntamos às IAs: 25/12.";
    expect(screen.getByText(text)).toBeInTheDocument(); if (progress === "partial") expect(screen.getByText(questionCopy.partial)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ajustar perguntas" })).toBeNull(); expect(screen.queryByRole("alert")).toBeNull();
  });
  it("S3 omits the fixed-date line when unset", async () => { setup({ questions: confirmed }); await screen.findByText("As 5 perguntas da sua marca"); expect(screen.queryByText(/Perguntas fixas até/)).toBeNull(); });
  it("S4 page suggests only when its notice button is clicked", async () => {
    setup({ questions: confirmed, review_due: true }); await screen.findByText(questionCopy.review); expect(actions()).toEqual(["status"]);
    fireEvent.click(screen.getByRole("button", { name: "Ver novas sugestões" })); await screen.findByLabelText("Pergunta 1", { exact: true }); expect(actions().filter(a => a === "suggest")).toHaveLength(1);
  });
  it("S4 keep-same dismisses for seven days and sends no server write", async () => {
    const h = setup({ questions: confirmed, review_due: true }); await screen.findByText(questionCopy.review);
    fireEvent.click(screen.getByRole("button", { name: "Continuar com as mesmas" })); expect(screen.queryByText(questionCopy.review)).toBeNull(); expect(actions()).toEqual(["status"]);
    const until = Number(localStorage.getItem("ivero:questions-review:brand")); expect(until - Date.now()).toBeGreaterThan(7 * 86400000 - 2000);
    const actual = Date.now; Date.now = () => until + 1;
    try { h.view.rerender(<QueryClientProvider client={h.client}><MemoryRouter><QuestionsSection brandId="brand" /></MemoryRouter></QueryClientProvider>); expect(await screen.findByText(questionCopy.review)).toBeInTheDocument(); }
    finally { Date.now = actual; }
  });
  it("overview notice is absent while status waits, then links without suggesting", async () => {
    let finish!: (value: any) => void; const h = setup({}, <><h1>Painel já disponível</h1><CollectionReviewCard brandId="brand" /></>);
    invoke.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    // The first request was already started by setup; force a deferred revalidation with no cached notice.
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText("Painel já disponível")).toBeInTheDocument();
    h.client.setQueryData(collectionQuestionsKey("brand"), { ...base, questions: confirmed, review_due: true });
    expect(await screen.findByText(questionCopy.review)).toBeInTheDocument(); expect(screen.getByRole("link", { name: "Ver novas sugestões" })).toHaveAttribute("href", "/dashboard/monitoramento");
    fireEvent.click(screen.getByRole("button", { name: "Continuar com as mesmas" })); expect(screen.queryByText(questionCopy.review)).toBeNull(); expect(actions()).not.toContain("suggest"); expect(actions()).not.toContain("confirm");
  });

  it("uses a primary main card and an accent Andamento card", async () => {
    setup({ questions: confirmed }); await screen.findByText("As 5 perguntas da sua marca");
    expect(screen.getByTestId("questions-main-card")).toHaveClass("border-t-4", "border-t-primary");
    expect(screen.getByTestId("questions-progress-card")).toHaveClass("border-t-4", "border-t-accent");
    expect(screen.getByRole("heading", { name: "Andamento" })).toBeInTheDocument();
    expect(screen.getByText("O que já perguntamos às IAs.")).toHaveClass("text-foreground/70");
  });
  it("shows Andamento only when the brand has confirmed questions", async () => {
    const h = setup(); await screen.findByText(questionCopy.startTitle);
    expect(screen.queryByTestId("questions-progress-card")).toBeNull();
    h.setStatus({ ...base, latest_suggestion: suggestion });
    await act(async () => { await h.client.invalidateQueries({ queryKey: collectionQuestionsKey("brand") }); });
    await screen.findByLabelText("Pergunta 1", { exact: true });
    expect(screen.queryByTestId("questions-progress-card")).toBeNull();
    h.setStatus({ ...base, questions: confirmed });
    await act(async () => { await h.client.invalidateQueries({ queryKey: collectionQuestionsKey("brand") }); });
    await screen.findByText("As 5 perguntas da sua marca");
    expect(screen.getByTestId("questions-progress-card")).toBeVisible();
  });
  it("darkens the descriptions of confirm, replace and discard dialogs", async () => {
    setup({ latest_suggestion: suggestion }); const field = await screen.findByLabelText("Pergunta 1", { exact: true });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar estas 5 perguntas" }));
    expect(screen.getByText(questionCopy.firstConfirmation)).toHaveClass("text-foreground/80");
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    fireEvent.change(field, { target: { value: "O que eu escrevi aqui?" } });
    fireEvent.click(screen.getByRole("button", { name: "Pedir outras sugestões" }));
    expect(screen.getByText("Suas alterações só serão trocadas quando as novas sugestões estiverem prontas.")).toHaveClass("text-foreground/80");
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByText(questionCopy.discardText)).toHaveClass("text-foreground/80");
  });
});

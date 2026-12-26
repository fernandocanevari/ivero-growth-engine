import { describe, it, expect, vi, beforeEach } from "vitest";
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
import { requestCollectionQuestions } from "./collection-questions-client";
beforeEach(() => invoke.mockReset());
describe("structured function responses", () => {
  it("recovers HTTP 400 reason, message and indexed failures", async () => {
    const body = { ok: false, reason: "invalid_questions", message: "Confira suas perguntas.", failures: [{ index: 3, reason: "has_brand" }] };
    invoke.mockResolvedValue({ error: { context: new Response(JSON.stringify(body), { status: 400 }) } });
    expect(await requestCollectionQuestions({ action: "confirm", brand_id: "b", questions: ["1", "2", "3", "4", "5"] })).toEqual(body);
    expect(invoke).toHaveBeenCalledWith("collection-questions", { body: { action: "confirm", brand_id: "b", questions: ["1", "2", "3", "4", "5"] } });
  });
  it("keeps HTTP 200 refusals intact", async () => {
    const body = { ok: false, reason: "locked", message: "Aguarde este prazo." };
    invoke.mockResolvedValue({ data: body, error: null });
    expect(await requestCollectionQuestions({ action: "suggest", brand_id: "b" })).toEqual(body);
  });
  it("returns successful data", async () => {
    invoke.mockResolvedValue({ data: { ok: true, questions: [] }, error: null });
    expect(await requestCollectionQuestions({ action: "status", brand_id: "b" })).toEqual({ ok: true, questions: [] });
  });
  it("throws connection errors without inventing refusal fields", async () => {
    const error = new Error("connection"); invoke.mockResolvedValue({ error });
    await expect(requestCollectionQuestions({ action: "status", brand_id: "b" })).rejects.toBe(error);
  });
  it("throws unreadable HTTP errors", async () => {
    const error = { context: new Response("unreadable", { status: 500 }) }; invoke.mockResolvedValue({ error });
    await expect(requestCollectionQuestions({ action: "suggest", brand_id: "b" })).rejects.toBe(error);
  });
  it("rejects unstructured responses", async () => {
    invoke.mockResolvedValue({ data: null, error: null });
    await expect(requestCollectionQuestions({ action: "status", brand_id: "b" })).rejects.toThrow();
  });
});

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { questionCopy, questionErrors, questionError, refusalMessage, questionDate, progressCopy } from "./questions-copy";
import { dismissQuestionReview, reviewHiddenUntil, reviewDismissalKey } from "./review-dismissal";
import type { QuestionsStatus } from "@/lib/collection-questions-client";
const status = { latest_reading: null, next_reading_not_before: null } as QuestionsStatus;
describe("question wording", () => {
  it.each(Object.entries(questionErrors))("maps %s", (reason, text) => expect(questionError(reason)).toBe(text));
  it("maps unknown reasons calmly", () => expect(questionError("other")).toBe("Ajuste esta pergunta e tente de novo."));
  it("covers every server validator reason plus duplicates", () => {
    const code = readFileSync("supabase/functions/_shared/collection-questions.ts", "utf8");
    const reasons = [...code.matchAll(/reason: '(\w+)'/g)].map(match => match[1]);
    expect([...new Set(reasons), "duplicate"].sort()).toEqual(Object.keys(questionErrors).sort());
    expect(code).toContain("if (length < 8)"); expect(code).toContain("if (length > 300)");
    expect(code).toMatch(/@.*has_url|has_url/s);
  });
  it("only replaces the two approved reasons, never message substrings", () => {
    expect(refusalMessage({ ok: false, reason: "plan_not_allowed", message: "original" })).toBe("Seu plano atual não inclui estas perguntas.");
    expect(refusalMessage({ ok: false, reason: "reading_in_progress", message: "original" })).toBe("Estamos perguntando às IAs agora. Aguarde a conclusão para mudar as perguntas.");
    expect(refusalMessage({ ok: false, reason: "locked", message: "plan_not_allowed original" })).toBe("plan_not_allowed original");
  });
  it.each(["locked", "suggestion_in_progress", "rate_limited", "provider_unavailable", "generation_failed", "site_read_failed", "site_reader_busy", "login_required", "access_denied", "collection_questions_failed", "other"])("preserves %s server message", reason => expect(refusalMessage({ ok: false, reason, message: `Texto do servidor ${reason}` })).toBe(`Texto do servidor ${reason}`));
  it("formats dates on the prior Brazil day near UTC midnight", () => expect(questionDate("2026-12-26T01:00:00Z")).toBe("25/12"));
  it("handles absent or invalid dates", () => { expect(questionDate(null)).toBe(""); expect(questionDate("invalid")).toBe(""); });
  it("no first-attempt date or time promise", () => expect(progressCopy(status)).toEqual([questionCopy.noProgress]));
  it("partial uses started date if finished date absent", () => expect(progressCopy({ ...status, latest_reading: { status: "partial", started_at: "2026-12-26T01:00:00Z", finished_at: null } })).toEqual(["Última vez que perguntamos às IAs: 25/12.", questionCopy.partial]));
  it("next possible date only when future", () => {
    const value = { ...status, latest_reading: { status: "completed", started_at: null, finished_at: "2026-12-26T01:00:00Z" }, next_reading_not_before: "2027-01-01T01:00:00Z" };
    expect(progressCopy(value, new Date("2026-12-26").getTime()).at(-1)).toBe("A próxima pode ser a partir de 31/12.");
    expect(progressCopy(value, new Date("2027-01-02").getTime())).toHaveLength(1);
  });
  it("new customer wording and icons respect the screen restrictions", () => {
    expect(Object.values(questionCopy).concat(Object.values(questionErrors)).join(" ")).not.toMatch(/bordo|multa|voo|leitura|rodada|coleta/i);
    const paths = ["src/components/dashboard/PanelCard.tsx", "src/components/dashboard/monitoramento/QuestionsSection.tsx", "src/components/dashboard/monitoramento/QuestionReviewNotice.tsx", "src/components/dashboard/monitoramento/questions-copy.ts", "src/pages/dashboard/MonitoramentoPage.tsx"];
    for (const path of paths) {
      const code = readFileSync(path, "utf8");
      expect(code).not.toMatch(/\b(?:Sparkles|Stars|Wand2?)\b/);
      for (const match of code.matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]+)`/g)) expect(match[1] ?? match[2] ?? match[3]).not.toMatch(/bordo|multa|voo|leitura|rodada|coleta/i);
    }
  });

  it("preserves every P190-b customer-facing string", () => {
    const section = readFileSync("src/components/dashboard/monitoramento/QuestionsSection.tsx", "utf8");
    const notice = readFileSync("src/components/dashboard/monitoramento/QuestionReviewNotice.tsx", "utf8");
    const literals = [
      "Ver planos", "Confira as 5 perguntas", "As 5 perguntas da sua marca", "Pergunta ", "/300",
      "Pedir outras sugestões", "Restam ", " hoje", "Confirmar estas 5 perguntas", "Cancelar",
      "Perguntas fixas até ", "Ajustar perguntas", "Confirmar estas 5 perguntas?", "Voltar", "Confirmar",
      "Trocar", "Descartar", "Suas alterações só serão trocadas quando as novas sugestões estiverem prontas.",
      "Buscando suas perguntas…", "Ver novas sugestões", "Continuar com as mesmas",
    ];
    for (const literal of literals) expect(`${section}\n${notice}`).toContain(literal);
    expect({
      copy: questionCopy,
      errors: questionErrors,
      unknownError: questionError("other"),
      replacements: {
        plan: refusalMessage({ ok: false, reason: "plan_not_allowed", message: "original" }),
        progress: refusalMessage({ ok: false, reason: "reading_in_progress", message: "original" }),
      },
      literals,
    }).toMatchSnapshot();
  });
});
describe("local seven-day review preference", () => {
  it("expires exactly seven days later and is brand-scoped", () => {
    const now = Date.now(); dismissQuestionReview("copy-brand", now);
    expect(localStorage.getItem(reviewDismissalKey("copy-brand"))).toBe(String(now + 7 * 86400000));
    expect(reviewHiddenUntil("copy-brand")).toBe(now + 7 * 86400000); expect(reviewHiddenUntil("other-brand")).toBe(0);
  });
  it("falls back to session memory when storage is unavailable", () => {
    const proto = Object.getPrototypeOf(localStorage); const original = proto.setItem;
    proto.setItem = () => { throw new Error("storage"); };
    try { const now = Date.now(); dismissQuestionReview("fallback-brand", now); expect(reviewHiddenUntil("fallback-brand")).toBe(now + 7 * 86400000); }
    finally { proto.setItem = original; }
  });
});

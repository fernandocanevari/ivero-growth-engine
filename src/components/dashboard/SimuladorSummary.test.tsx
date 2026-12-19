import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { SimuladorSummary } from "./SimuladorSummary";
import type { SimuladorAnswer } from "@/lib/simulador-scenario";
import { engineLabel } from "@/lib/engine-labels";

afterEach(cleanup);
const names = ["ChatGPT", "Gemini", "Google Modo IA", "Claude"];
const rows = (answered: number, cited: number): SimuladorAnswer[] => names.map((name, i) => ({
  name, answered: i < answered, mentioned: i < cited,
  text: i < answered ? `Resposta completa de ${engineLabel(name)}` : "Erro HTTP 402 Gemini 2.5 Grounding vertexaisearch",
  pages: [{ title: "Página A", uri: "https://pernambucanas.com.br/a" }, { title: "Página B", uri: "https://pernambucanas.com.br/b" }, { title: "Unknown", uri: "https://vertexaisearch.cloud.google.com/redirect" }],
}));
const mount = (data: SimuladorAnswer[], retry = vi.fn()) => render(<MemoryRouter><Routes>
  <Route path="/" element={<SimuladorSummary brand="Vonder" rows={data} onRetry={retry} />} />
  <Route path="/dashboard/acoes" element={<p>Ações da marca</p>} />
</Routes></MemoryRouter>);

describe("SimuladorSummary", () => {
  it.each([
    [4, 4, "Para essa pergunta, você está no caminho certo.", "Ver minhas ações →"],
    [4, 2, "Para essa pergunta, você já aparece, mas ainda não em todas as IAs.", "Ver minhas ações →"],
    [4, 0, "Para essa pergunta, as IAs ainda não indicam sua marca.", "Ver por onde começar →"],
    [1, 1, "Só 1 das 4 IAs respondeu desta vez.", "Simular de novo"],
  ])("renders scenario with %i answered and %i cited", (answered, cited, headline, label) => {
    const data = rows(answered as number, cited as number);
    const { container } = mount(data);
    expect(screen.getByRole("heading", { name: headline as string })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: label as string })).toBeInTheDocument();
    data.forEach((row) => {
      const item = screen.getByText(engineLabel(row.name), { exact: true }).closest("li")!;
      expect(within(item).getByText(!row.answered ? "não respondeu" : row.mentioned ? "citou" : "não citou", { exact: true })).toBeInTheDocument();
      expect(screen.queryByText(row.text, { exact: true })).not.toBeInTheDocument();
      if (row.answered) {
        const button = within(item).getByRole("button", { name: "Ver resposta" });
        expect(button).toHaveAttribute("aria-expanded", "false");
        fireEvent.click(button);
        expect(within(item).getByText(row.text, { exact: true })).toBeVisible();
        expect(within(item).getByRole("button", { name: "Esconder" })).toHaveAttribute("aria-expanded", "true");
        if (row.name === "Google Modo IA") {
          expect(within(item).getByText("Páginas que o Google consultou")).toBeInTheDocument();
          expect(within(item).getByText("pernambucanas.com.br (2 páginas)")).toBeInTheDocument();
        } else expect(within(item).queryByText("Páginas que o Google consultou")).not.toBeInTheDocument();
        fireEvent.click(within(item).getByRole("button", { name: "Esconder" }));
        expect(screen.queryByText(row.text, { exact: true })).not.toBeInTheDocument();
      } else expect(within(item).queryByRole("button")).not.toBeInTheDocument();
    });
    expect(screen.queryByText("Páginas que o Google consultou")).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/Erro HTTP|Gemini 2\.5|Grounding|vertexaisearch|bordo|multa|voo/i);
  });
  it("labels the result as one consulta", () => {
    mount(rows(4, 4));
    expect(screen.getByRole("region", { name: "Resultado da consulta" })).toBeInTheDocument();
  });
  it("renders Gemini +Google as one exact text label without markup around Google", () => {
    mount(rows(4, 4));
    const label = screen.getByText("Gemini +Google", { exact: true });
    expect(label.innerHTML).toBe("Gemini +Google");
  });
  it("shows zero-response headline without support and retries once", () => {
    const retry = vi.fn(); mount(rows(0, 0), retry);
    expect(screen.getByRole("heading", { name: "Nenhuma das 4 IAs respondeu desta vez." })).toBeInTheDocument();
    expect(screen.queryByText(/Nesta consulta/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Simular de novo" })); expect(retry).toHaveBeenCalledTimes(1);
  });
  it("all with a failed AI reports the missing response", () => {
    mount(rows(3, 3));
    expect(screen.getByText("As 3 IAs que responderam citaram a Vonder. 1 não respondeu desta vez. Nesta consulta; as respostas mudam entre perguntas.")).toBeInTheDocument();
  });
  it("some with missing responses reports the note", () => {
    mount(rows(2, 1)); expect(screen.getByText("1 das 2 IAs citaram a Vonder. Nesta consulta; as respostas mudam entre perguntas. 2 não responderam desta vez.")).toBeInTheDocument();
  });
  it.each([[4, "Ver minhas ações →"], [0, "Ver por onde começar →"]])("navigates to actions with %i citations", (cited, label) => {
    mount(rows(4, cited as number)); fireEvent.click(screen.getByRole("button", { name: label as string }));
    expect(screen.getByText("Ações da marca")).toBeInTheDocument();
  });
  it("formats markdown after opening an answer and preserves the cited pill", () => {
    const data = rows(1, 1);
    data[0].text = "A **Renner** é uma opção.";
    mount(data);
    const item = screen.getByText("ChatGPT", { exact: true }).closest("li")!;
    expect(within(item).getByText("citou", { exact: true })).toBeInTheDocument();
    fireEvent.click(within(item).getByRole("button", { name: "Ver resposta" }));
    expect(within(item).getByText("Renner", { selector: "strong" })).toBeInTheDocument();
    expect(item).not.toHaveTextContent("**");
    expect(within(item).getByText("citou", { exact: true })).toBeInTheDocument();
  });
  it("formats markdown after opening an answer and preserves the not-cited pill", () => {
    const data = rows(1, 0);
    data[0].text = "A **Renner** é uma opção.";
    mount(data);
    const item = screen.getByText("ChatGPT", { exact: true }).closest("li")!;
    expect(within(item).getByText("não citou", { exact: true })).toBeInTheDocument();
    fireEvent.click(within(item).getByRole("button", { name: "Ver resposta" }));
    expect(within(item).getByText("Renner", { selector: "strong" })).toBeInTheDocument();
    expect(item).not.toHaveTextContent("**");
    expect(within(item).getByText("não citou", { exact: true })).toBeInTheDocument();
  });
});

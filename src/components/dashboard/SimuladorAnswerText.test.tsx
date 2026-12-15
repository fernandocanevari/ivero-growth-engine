import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SimuladorAnswerText } from "./SimuladorAnswerText";

afterEach(cleanup);

describe("SimuladorAnswerText", () => {
  it("renders bold markers as strong text without literal asterisks", () => {
    const { container } = render(<SimuladorAnswerText text="**Renner**" />);
    expect(screen.getByText("Renner").tagName).toBe("STRONG");
    expect(screen.getByText("Renner")).toHaveClass("font-medium", "text-foreground");
    expect(container).not.toHaveTextContent("**");
  });

  it("renders a heading line as a small subheading without hash marks", () => {
    const { container } = render(<SimuladorAnswerText text="# Título" />);
    expect(screen.getByRole("heading", { name: "Título" })).toHaveClass("text-[13px]", "font-medium", "text-foreground");
    expect(container).not.toHaveTextContent("#");
  });

  it("renders numbered and bulleted lists with every item", () => {
    const { container } = render(<SimuladorAnswerText text={"1. Primeira\n2) Segunda\n3. Terceira\n\n- Uma\n* Duas\n• Três"} />);
    const ordered = container.querySelector("ol")!;
    const unordered = container.querySelector("ul")!;
    expect(ordered).toHaveClass("list-decimal", "pl-5");
    expect(ordered.querySelectorAll("li")).toHaveLength(3);
    expect(unordered).toHaveClass("list-disc", "pl-5");
    expect(unordered.querySelectorAll("li")).toHaveLength(3);
  });

  it("keeps a mixed answer in its original block order", () => {
    const { container } = render(<SimuladorAnswerText text={"# Onde comprar\n\nA **Renner** é uma opção.\n\n1. Renner\n2. C&A"} />);
    const blocks = Array.from(container.firstElementChild!.children);
    expect(blocks.map((block) => block.tagName)).toEqual(["H3", "P", "OL"]);
    expect(screen.getByRole("heading", { name: "Onde comprar" })).toBeInTheDocument();
    expect(screen.getByText("Renner", { selector: "strong" })).toBeInTheDocument();
    expect(container.querySelectorAll("ol li")).toHaveLength(2);
  });

  it("keeps unbalanced markers literal without swallowing the rest of the line", () => {
    const { container } = render(<SimuladorAnswerText text="R$ 5 * 3 e **valor sem fechar continuam visíveis" />);
    expect(container).toHaveTextContent("R$ 5 * 3 e **valor sem fechar continuam visíveis");
    expect(container.querySelector("strong, em")).toBeNull();
  });

  it("shows HTML and scripts as literal text without creating elements", () => {
    const { container } = render(<SimuladorAnswerText text={"<script>alert(1)</script>\n\n<b>x</b>"} />);
    expect(screen.getByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(screen.getByText("<b>x</b>")).toBeInTheDocument();
    expect(container.querySelector("script, b")).toBeNull();
  });

  it("shows only a link label as plain text", () => {
    const { container } = render(<SimuladorAnswerText text="[Renner](https://renner.com.br)" />);
    expect(screen.getByText("Renner")).toBeInTheDocument();
    expect(container.querySelector("a")).toBeNull();
    expect(container).not.toHaveTextContent("https://renner.com.br");
  });

  it("renders horizontal-rule lines as dividers", () => {
    const { container, rerender } = render(<SimuladorAnswerText text="---" />);
    expect(container.querySelector("hr")).toHaveClass("border-t", "border-border");
    expect(container).not.toHaveTextContent("---");
    rerender(<SimuladorAnswerText text="***" />);
    expect(container.querySelector("hr")).toBeInTheDocument();
    expect(container).not.toHaveTextContent("***");
  });

  it("renders nothing for empty or whitespace-only text", () => {
    const { container, rerender } = render(<SimuladorAnswerText text="" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<SimuladorAnswerText text={"  \n \t "} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("preserves single line breaks and renders underscore emphasis", () => {
    const { container } = render(<SimuladorAnswerText text={"__Renner__ e _C&A_\nSegunda linha"} />);
    expect(screen.getByText("Renner", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText("C&A", { selector: "em" })).toBeInTheDocument();
    expect(container.querySelector("br")).toBeInTheDocument();
    expect(container).toHaveTextContent("Segunda linha");
  });
});

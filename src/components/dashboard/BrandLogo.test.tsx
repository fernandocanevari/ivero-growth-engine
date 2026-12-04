import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { BrandLogo } from "./BrandLogo";

describe("BrandLogo", () => {
  it("mostra a imagem com URL e alt quando há logo", () => {
    render(<BrandLogo name="Bacio di Latte" logoUrl="https://x.test/l.png" testId="agency-brand-avatar" />);
    const img = screen.getByAltText("Logo Bacio di Latte") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("https://x.test/l.png");
    expect(screen.queryByText("BL")).toBeNull();
  });
  it("após erro na imagem mostra as iniciais e mantém o testid", () => {
    render(<BrandLogo name="Bacio di Latte" logoUrl="https://x.test/l.png" testId="agency-brand-avatar" />);
    fireEvent.error(screen.getByAltText("Logo Bacio di Latte"));
    expect(screen.queryByAltText("Logo Bacio di Latte")).toBeNull();
    expect(screen.getByTestId("agency-brand-avatar")).toHaveTextContent("BL");
  });
  it.each([[""], [undefined]])("sem logo (%s) mostra iniciais e nenhuma imagem", (url) => {
    const { container } = render(<BrandLogo name="Bacio di Latte" logoUrl={url} testId="agency-brand-avatar" />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByTestId("agency-brand-avatar")).toHaveTextContent("BL");
  });
});

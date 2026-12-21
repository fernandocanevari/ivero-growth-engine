import { render, screen, waitFor, act } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { TurnstileCheck } from "./TurnstileCheck";
import { TURNSTILE_SITE_KEY, CAPTCHA_MESSAGE } from "@/lib/turnstile";
describe("P172 widget lifecycle", () => {
  it("uses the public key, forwards tokens, reissues expired tokens and reports errors", async () => {
    let options: Record<string, any>={};
    const reset=vi.fn(), remove=vi.fn(), token=vi.fn();
    window.turnstile={render:vi.fn((_node,o)=>{options=o;return "widget";}),reset,remove};
    const view=render(<TurnstileCheck onToken={token}/>);
    await waitFor(()=>expect(window.turnstile.render).toHaveBeenCalledTimes(1));
    expect(options.sitekey).toBe(TURNSTILE_SITE_KEY);
    act(()=>options.callback("token")); expect(token).toHaveBeenLastCalledWith("token");
    act(()=>options["expired-callback"]()); expect(token).toHaveBeenLastCalledWith(""); expect(reset).toHaveBeenCalledWith("widget");
    act(()=>options["error-callback"]()); expect(screen.getByRole("alert")).toHaveTextContent(CAPTCHA_MESSAGE);
    view.unmount(); expect(remove).toHaveBeenCalledWith("widget"); delete window.turnstile;
  });
  it("takes no layout slot until interaction is requested, then collapses again", async () => {
    let options: Record<string, any> = {};
    window.turnstile = { render: vi.fn((_node, o) => { options = o; return "widget"; }), reset: vi.fn(), remove: vi.fn() };
    const view = render(<TurnstileCheck onToken={vi.fn()} />);
    await waitFor(() => expect(window.turnstile.render).toHaveBeenCalledTimes(1));
    expect(options.appearance).toBe("interaction-only");
    expect(options.execution).toBeUndefined(); // preserve automatic render-time execution
    const root = screen.getByTestId("turnstile-check");
    expect(root).toHaveStyle({ position: "absolute", height: "0px", overflow: "hidden", margin: "0px" });
    expect(screen.getByLabelText("Verificação de segurança")).toBeInTheDocument();
    expect(root.style.display).not.toBe("none");
    act(() => options["before-interactive-callback"]());
    expect(root).toHaveStyle({ position: "relative" });
    expect(root.style.height).toBe("");
    expect(screen.getByRole("status")).toHaveTextContent("Só mais uma conferência rápida, para confirmar que você é uma pessoa.");
    expect(screen.getByRole("status").textContent).not.toMatch(/bordo|multa|voo/i);
    act(() => options["after-interactive-callback"]());
    expect(root).toHaveStyle({ position: "absolute", height: "0px" });
    act(() => options["before-interactive-callback"]());
    act(() => options.callback("valid"));
    expect(root).toHaveStyle({ position: "absolute", height: "0px" });
    act(() => options["error-callback"]());
    expect(root).toHaveStyle({ position: "relative" });
    expect(screen.getByRole("alert")).toHaveTextContent(CAPTCHA_MESSAGE);
    view.unmount(); delete window.turnstile;
  });

  it("clears stale tokens on a new widget and ignores callbacks after unmount", async () => {
    let options: Record<string, any> = {};
    const token = vi.fn();
    window.turnstile = { render: vi.fn((_node, o) => { options = o; return "widget"; }), reset: vi.fn(), remove: vi.fn() };
    const view = render(<TurnstileCheck onToken={token} />);
    await waitFor(() => expect(window.turnstile.render).toHaveBeenCalledTimes(1));
    expect(token).toHaveBeenLastCalledWith("");
    act(() => options.callback("first"));
    view.rerender(<TurnstileCheck onToken={token} generation={1} />);
    await waitFor(() => expect(window.turnstile.render).toHaveBeenCalledTimes(2));
    expect(token).toHaveBeenLastCalledWith("");
    view.unmount(); token.mockClear();
    act(() => { options.callback("late"); options["before-interactive-callback"](); options["error-callback"](); });
    expect(token).not.toHaveBeenCalled(); delete window.turnstile;
  });

});

import { render, screen, waitFor, act } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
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


describe("P172-c slow verification notice", () => {
  const notice = "Não conseguimos carregar a verificação. Atualize a página ou desative o bloqueador de anúncios.";
  afterEach(() => { vi.useRealTimers(); delete window.turnstile; });
  async function setup() {
    vi.useFakeTimers();
    let options: Record<string, any> = {};
    window.turnstile = { render: vi.fn((_node, o) => { options = o; return "widget"; }), reset: vi.fn(), remove: vi.fn() };
    const view = render(<TurnstileCheck onToken={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    return { view, options };
  }
  it("shows a normal-space notice after 10 seconds and removes it on late success", async () => {
    const { view, options } = await setup();
    act(() => vi.advanceTimersByTime(9999)); expect(screen.queryByText(notice)).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1)); expect(screen.getByRole("status")).toHaveTextContent(notice);
    expect(screen.getByTestId("turnstile-check")).toHaveStyle({ position: "relative" });
    expect(screen.getByRole("status")).not.toHaveClass("sr-only");
    expect(notice).not.toMatch(/bordo|multa|voo/i);
    act(() => options.callback("late")); expect(screen.queryByText(notice)).not.toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0); view.unmount();
  });
  it.each(["interactive", "token", "error"])("never shows the notice during %s", async state => {
    const { view, options } = await setup();
    act(() => {
      if (state === "interactive") options["before-interactive-callback"]();
      if (state === "token") options.callback("token");
      if (state === "error") options["error-callback"]();
      vi.advanceTimersByTime(20000);
    });
    expect(screen.queryByText(notice)).not.toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0); view.unmount();
  });
  it("restarts the timer on expiry and regeneration and cleans it on unmount", async () => {
    const { view, options } = await setup();
    act(() => options.callback("token")); expect(vi.getTimerCount()).toBe(0);
    act(() => options["expired-callback"]()); act(() => vi.advanceTimersByTime(10000));
    expect(screen.getByText(notice)).toBeInTheDocument();
    view.rerender(<TurnstileCheck onToken={vi.fn()} generation={1} />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByText(notice)).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(9999)); expect(screen.queryByText(notice)).not.toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(1); view.unmount(); expect(vi.getTimerCount()).toBe(0);
  });
  it("explains a script that never resolves without changing the loader", async () => {
    vi.useFakeTimers(); delete window.turnstile;
    const view = render(<TurnstileCheck onToken={vi.fn()} />);
    act(() => vi.advanceTimersByTime(10000)); expect(screen.getByText(notice)).toBeInTheDocument();
    view.unmount(); expect(vi.getTimerCount()).toBe(0);
    document.querySelector('script[src*="challenges.cloudflare.com"]')?.remove();
  });
});

describe("P172-d quiet auth widget", () => {
  afterEach(() => { vi.useRealTimers(); delete window.turnstile; });
  it.each([true, false])("quietErrors=%s controls errors and slow notices without changing collection", async quietErrors => {
    vi.useFakeTimers();
    let options: Record<string, any> = {};
    const token = vi.fn(), interaction = vi.fn();
    window.turnstile = { render: vi.fn((_node, o) => { options = o; return "widget"; }), reset: vi.fn(), remove: vi.fn() };
    const view = render(<TurnstileCheck onToken={token} quietErrors={quietErrors} onInteractiveChange={interaction} />);
    await act(async () => { await Promise.resolve(); });
    const root = screen.getByTestId("turnstile-check");
    act(() => vi.advanceTimersByTime(10000));
    const notice = screen.queryByText("Não conseguimos carregar a verificação. Atualize a página ou desative o bloqueador de anúncios.");
    if (quietErrors) { expect(notice).not.toBeInTheDocument(); expect(root).toHaveStyle({ position: "absolute", height: "0px" }); }
    else { expect(notice).toBeInTheDocument(); expect(root).toHaveStyle({ position: "relative" }); }
    act(() => options["error-callback"]());
    if (quietErrors) { expect(screen.queryByRole("alert")).not.toBeInTheDocument(); expect(root).toHaveStyle({ position: "absolute", height: "0px" }); }
    else expect(screen.getByRole("alert")).toHaveTextContent(CAPTCHA_MESSAGE);
    act(() => options["before-interactive-callback"]());
    expect(root).toHaveStyle({ position: "relative" });
    expect(screen.getByText("Só mais uma conferência rápida, para confirmar que você é uma pessoa.")).toBeInTheDocument();
    expect(interaction).toHaveBeenLastCalledWith(true);
    act(() => options.callback("valid"));
    expect(token).toHaveBeenLastCalledWith("valid"); expect(interaction).toHaveBeenLastCalledWith(false);
    expect(root).toHaveStyle({ position: "absolute", height: "0px" });
    expect(root.style.display).not.toBe("none");
    view.unmount(); expect(vi.getTimerCount()).toBe(0);
  });
});

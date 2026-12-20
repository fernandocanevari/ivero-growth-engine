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
});

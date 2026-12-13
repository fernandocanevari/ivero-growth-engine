import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SIMULATION_REPEAT_MESSAGE, useSimulationGuard } from "./useSimulationGuard";

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const mount = () => renderHook(() => useSimulationGuard(() => Date.now()));
const advance = () => act(() => { vi.advanceTimersByTime(60_000); });

describe("useSimulationGuard", () => {
  it("starts only on completion, counts down each second and restores the label", () => {
    const { result } = mount();
    act(() => { expect(result.current.begin("Pergunta")).toBe(true); });
    expect(result.current.remaining).toBe(0);
    act(() => { result.current.finish(true); });
    expect(result.current.label).toBe("Disponível em 60s");
    expect(result.current.coolingDown).toBe(true);
    act(() => { expect(result.current.begin("Outra")).toBe(false); vi.advanceTimersByTime(1000); });
    expect(result.current.label).toBe("Disponível em 59s");
    act(() => { vi.advanceTimersByTime(59_000); });
    expect(result.current.remaining).toBe(0);
    expect(result.current.coolingDown).toBe(false);
    expect(result.current.label).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each(["rate limit", "network failure"])("does not count or cool down after %s", () => {
    const { result } = mount();
    for (let i = 0; i < 4; i++) act(() => {
      expect(result.current.begin("Pergunta")).toBe(true);
      result.current.finish(false);
    });
    expect(result.current.remaining).toBe(0);
    expect(result.current.message).toBe("");
    expect(vi.getTimerCount()).toBe(0);
  });
  it("blocks the fourth normalized question, and a different completed question resets the counter", () => {
    const { result } = mount();
    for (const question of ["  Minha   Pergunta ", "MINHA PERGUNTA", "minha\npergunta"]) {
      act(() => { expect(result.current.begin(question)).toBe(true); result.current.finish(true); });
      advance();
    }
    act(() => { expect(result.current.begin("minha pergunta")).toBe(false); });
    expect(result.current.message).toBe(SIMULATION_REPEAT_MESSAGE);
    act(() => { expect(result.current.begin("Outra pergunta")).toBe(true); result.current.finish(true); });
    expect(result.current.message).toBe("");
    act(() => { expect(result.current.begin("minha pergunta")).toBe(false); });
    advance();
    act(() => { expect(result.current.begin("minha pergunta")).toBe(true); result.current.finish(true); });
  });
  it("prevents simultaneous requests", () => {
    const { result } = mount();
    act(() => { expect(result.current.begin("Pergunta")).toBe(true); expect(result.current.begin("Outra")).toBe(false); });
  });
  it("cleans up its interval on unmount and a new mount resets state", () => {
    const { result, unmount } = mount();
    act(() => { result.current.begin("Pergunta"); result.current.finish(true); });
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(mount().result.current.remaining).toBe(0);
  });
  it("does not create an interval when a pending request completes after unmount", () => {
    const { result, unmount } = mount();
    act(() => { result.current.begin("Pergunta"); });
    const finish = result.current.finish;
    unmount();
    act(() => { finish(true); });
    expect(vi.getTimerCount()).toBe(0);
  });
});
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
const mock=vi.hoisted(()=>({getSession:vi.fn(),unsubscribe:vi.fn(),change:null as any}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{auth:{getSession:()=>mock.getSession(),onAuthStateChange:(cb:any)=>{mock.change=cb;return {data:{subscription:{unsubscribe:mock.unsubscribe}}};}}}}));
import { usePublicBotCheck } from "./usePublicBotCheck";
describe("P172 public identity",()=>{
  it("waits for identity, drops captcha for signed-in users and cleans up",async()=>{
    mock.getSession.mockResolvedValue({data:{session:{user:{id:"test"}}}});
    const view=renderHook(()=>usePublicBotCheck({turnstileToken:"initial",issuedAt:Date.now()}));
    expect(view.result.current.isLoggedIn).toBeNull();
    await waitFor(()=>expect(view.result.current.isLoggedIn).toBe(true));
    act(()=>mock.change("SIGNED_IN",{user:{id:"test"}})); expect(view.result.current.token).toBe("");
    view.unmount();expect(mock.unsubscribe).toHaveBeenCalled();
  });
  it("rejects old handoff tokens and resets consumed tokens for a manual retry",async()=>{
    mock.getSession.mockResolvedValue({data:{session:null}});
    const view=renderHook(()=>usePublicBotCheck({turnstileToken:"expired",issuedAt:Date.now()-300001}));
    await waitFor(()=>expect(view.result.current.isLoggedIn).toBe(false));expect(view.result.current.token).toBe("");
    act(()=>view.result.current.setToken("new"));act(()=>view.result.current.reset());expect(view.result.current.token).toBe("");expect(view.result.current.generation).toBe(1);
  });
});

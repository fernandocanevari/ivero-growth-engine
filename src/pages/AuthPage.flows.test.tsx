/**
 * Fluxo 1 — Signup → criação do trial
 * Fluxo 2 — Redirecionamento pós-login
 *
 * Somente testes: nenhuma lógica de produto é alterada aqui.
 * O que é coberto no signup é o contrato do frontend com o trigger
 * `handle_new_user_trial`: o plano escolhido tem que viajar em
 * `options.data.plano_escolhido` e NENHUMA chamada de checkout pode
 * acontecer no cadastro (o trial é gratuito por 7 dias).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";

const bot = vi.hoisted(() => ({ isLoggedIn: false, token: "test-captcha", setToken: vi.fn(), generation: 0, reset: vi.fn() }));
vi.mock("@/hooks/usePublicBotCheck", () => ({ usePublicBotCheck: () => bot }));
let widgetProps: { quietErrors?: boolean; onInteractiveChange?: (value: boolean) => void } = {};
vi.mock("@/components/TurnstileCheck", () => ({ TurnstileCheck: (props: typeof widgetProps) => { widgetProps = props; return <div>Verificação de segurança</div>; } }));
const navigateMock = vi.fn();
let searchParams = new URLSearchParams();
vi.mock("react-router-dom", () => ({
  useNavigate: () => navigateMock,
  useSearchParams: () => [searchParams, vi.fn()],
}));

vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), identifyUser: vi.fn() }));

const signUpMock = vi.fn();
const signInMock = vi.fn();
const resetPasswordMock = vi.fn();
const getSessionMock = vi.fn();
const signOutMock = vi.fn();
const invokeMock = vi.fn();
let authCallback: ((event: string, session: unknown) => void) | null = null;

import { createFromMock, type TableHandler } from "@/test/supabase-query-mock";

let handlers: Record<string, TableHandler> = {};
const fromMock = createFromMock(
  new Proxy(
    {},
    {
      get: (_t, table: string) => handlers[table],
      has: (_t, table: string) => table in handlers,
      ownKeys: () => Reflect.ownKeys(handlers),
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    },
  ) as Record<string, TableHandler>,
);

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      signUp: (...a: unknown[]) => signUpMock(...a),
      signInWithPassword: (...a: unknown[]) => signInMock(...a),
      getSession: () => getSessionMock(),
      signOut: () => signOutMock(),
      onAuthStateChange: (cb: (e: string, s: unknown) => void) => {
        authCallback = cb;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
      resetPasswordForEmail: (...a: unknown[]) => resetPasswordMock(...a),
    },
    from: (table: string) => fromMock(table),
    functions: { invoke: (...a: unknown[]) => invokeMock(...a) },
  },
}));

import AuthPage from "./AuthPage";
import { toast } from "@/hooks/use-toast";
import { CAPTCHA_MESSAGE } from "@/lib/turnstile";

afterEach(() => vi.useRealTimers());

const SESSION = { user: { id: "user-1", email: "novo@teste.com" } };

beforeEach(() => {
  vi.clearAllMocks();
  bot.isLoggedIn = false;
  bot.token = "test-captcha";
  authCallback = null;
  handlers = {};
  fromMock.reset();
  searchParams = new URLSearchParams();
  localStorage.clear();
  getSessionMock.mockResolvedValue({ data: { session: null } });
  signOutMock.mockResolvedValue({ error: null });
  signUpMock.mockResolvedValue({ data: { user: { id: "user-1" }, session: null }, error: null });
  signInMock.mockResolvedValue({ error: null });
  resetPasswordMock.mockResolvedValue({ error: null });
});

async function fillSignup() {
  const user = userEvent.setup();
  render(<AuthPage />);
  await user.type(screen.getByPlaceholderText("Seu nome completo"), "Maria Teste");
  await user.type(screen.getByPlaceholderText("(11) 91234-5678"), "11912345678");
  await user.type(screen.getByPlaceholderText("seu@email.com"), "novo@teste.com");
  await user.type(screen.getByPlaceholderText("••••••••"), "senha123");
  await user.click(screen.getByRole("button", { name: /criar conta/i }));
  return user;
}

describe("Fluxo 1 — signup cria o trial via metadata", () => {
  beforeEach(() => {
    searchParams = new URLSearchParams("mode=signup");
  });

  it.each([
    ["Presença", "presenca"],
    ["Influência", "influencia"],
    ["Autoridade", "autoridade"],
    ["influencia", "influencia"],
  ])("plano escolhido %s viaja como %s em plano_escolhido", async (stored, expected) => {
    localStorage.setItem("ivero_selected_plan", stored);
    await fillSignup();

    await waitFor(() => expect(signUpMock).toHaveBeenCalledTimes(1));
    const args = signUpMock.mock.calls[0][0] as {
      options: { data: Record<string, string> };
    };
    expect(args.options.data.plano_escolhido).toBe(expected);
  });

  it("cai em 'presenca' quando nenhum plano foi escolhido na landing", async () => {
    await fillSignup();
    await waitFor(() => expect(signUpMock).toHaveBeenCalled());
    const args = signUpMock.mock.calls[0][0] as { options: { data: Record<string, string> } };
    expect(args.options.data.plano_escolhido).toBe("presenca");
  });

  it("ignora valor inválido no localStorage e usa 'presenca'", async () => {
    localStorage.setItem("ivero_selected_plan", "plano_pirata");
    await fillSignup();
    await waitFor(() => expect(signUpMock).toHaveBeenCalled());
    const args = signUpMock.mock.calls[0][0] as { options: { data: Record<string, string> } };
    expect(args.options.data.plano_escolhido).toBe("presenca");
  });

  it("não dispara nenhuma chamada de checkout/pagamento no cadastro", async () => {
    localStorage.setItem("ivero_selected_plan", "autoridade");
    await fillSignup();
    await waitFor(() => expect(signUpMock).toHaveBeenCalled());
    expect(invokeMock).not.toHaveBeenCalled();
    // nenhum write direto em assinaturas: o trial é criado pelo trigger no banco
    expect(fromMock.calls.some((c) => c.table === "assinaturas")).toBe(false);
  });

  it("limpa o plano escolhido do localStorage após o cadastro", async () => {
    localStorage.setItem("ivero_selected_plan", "influencia");
    await fillSignup();
    await waitFor(() => expect(localStorage.getItem("ivero_selected_plan")).toBeNull());
  });

  it("rejeita celular inválido antes de chamar signUp", async () => {
    const user = userEvent.setup();
    render(<AuthPage />);
    await user.type(screen.getByPlaceholderText("Seu nome completo"), "Maria");
    await user.type(screen.getByPlaceholderText("(11) 91234-5678"), "119");
    await user.type(screen.getByPlaceholderText("seu@email.com"), "novo@teste.com");
    await user.type(screen.getByPlaceholderText("••••••••"), "senha123");
    await user.click(screen.getByRole("button", { name: /criar conta/i }));
    expect(signUpMock).not.toHaveBeenCalled();
  });

  it("após SIGNED_IN de signup vai para /onboarding/perguntas (nunca /bem-vindo)", async () => {
    await fillSignup();
    await waitFor(() => expect(signUpMock).toHaveBeenCalled());
    authCallback?.("SIGNED_IN", SESSION);
    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith("/onboarding/perguntas", { replace: true }),
    );
    expect(navigateMock).not.toHaveBeenCalledWith("/bem-vindo", expect.anything());
  });
});

describe("Fluxo 2 — redirecionamento pós-login", () => {
  const setup = async () => {
    render(<AuthPage />);
    // Aguarda o check de sessão obsoleta (staleSessionCheckDone) terminar
    await waitFor(() => expect(getSessionMock).toHaveBeenCalled());
    await Promise.resolve();
  };

  const emitLogin = () => authCallback?.("SIGNED_IN", SESSION);

  const brandRow = (row: unknown): TableHandler => () => ({ data: row, error: null });

  it("admin vai direto para /dashboard/admin", async () => {
    handlers = { user_roles: brandRow({ role: "admin" }) };
    await setup();
    emitLogin();
    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith("/dashboard/admin", { replace: true }),
    );
  });

  it("onboarding concluído (onboarding_completed_at) vai para /dashboard", async () => {
    handlers = {
      user_roles: brandRow(null),
      brand_settings: brandRow({
        id: "b1",
        brand_name: null,
        onboarding_completed_at: "2026-01-01T00:00:00Z",
      }),
    };
    await setup();
    emitLogin();
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/dashboard", { replace: true }));
  });

  it("fallback: brand_name preenchido também conta como concluído", async () => {
    handlers = {
      user_roles: brandRow(null),
      brand_settings: brandRow({ id: "b1", brand_name: "Ivero", onboarding_completed_at: null }),
    };
    await setup();
    emitLogin();
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/dashboard", { replace: true }));
  });

  it("3 perguntas respondidas → /onboarding/site", async () => {
    handlers = {
      user_roles: brandRow(null),
      brand_settings: brandRow({ id: "b1", brand_name: null, onboarding_completed_at: null }),
      onboarding_responses: brandRow({
        p1_maturidade_ia: "nao_sei_dizer",
        p2_criterio_mercado: "preco_custo",
        p3_maior_risco: "nao_mencionado",
      }),
    };
    await setup();
    emitLogin();
    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith("/onboarding/site", { replace: true }),
    );
  });

  it.each([
    ["resposta parcial (só p1)", { p1_maturidade_ia: "x", p2_criterio_mercado: "", p3_maior_risco: "" }],
    ["resposta parcial (p1+p2)", { p1_maturidade_ia: "x", p2_criterio_mercado: "y", p3_maior_risco: "" }],
    ["nenhuma resposta salva", null],
  ])("%s → /onboarding/perguntas", async (_name, resp) => {
    handlers = {
      user_roles: brandRow(null),
      brand_settings: brandRow({ id: "b1", brand_name: null, onboarding_completed_at: null }),
      onboarding_responses: brandRow(resp),
    };
    await setup();
    emitLogin();
    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith("/onboarding/perguntas", { replace: true }),
    );
  });

  it("sem brand_settings → /onboarding/perguntas", async () => {
    handlers = { user_roles: brandRow(null), brand_settings: brandRow(null) };
    await setup();
    emitLogin();
    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith("/onboarding/perguntas", { replace: true }),
    );
  });

  it("?redirect=/dashboard/acoes é honrado sem consultar o estado de onboarding", async () => {
    searchParams = new URLSearchParams("redirect=/dashboard/acoes");
    handlers = { user_roles: brandRow(null) };
    await setup();
    emitLogin();
    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith("/dashboard/acoes", { replace: true }),
    );
    expect(fromMock.calls.some((c) => c.table === "brand_settings")).toBe(false);
  });

  it("?redirect apontando para rota de onboarding é ignorado (estado do banco manda)", async () => {
    searchParams = new URLSearchParams("redirect=/onboarding/site");
    handlers = {
      user_roles: brandRow(null),
      brand_settings: brandRow({ id: "b1", brand_name: "Ivero", onboarding_completed_at: null }),
    };
    await setup();
    emitLogin();
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/dashboard", { replace: true }));
  });

  it("não redireciona enquanto o check de sessão obsoleta não terminou", async () => {
    let release: (v: unknown) => void = () => {};
    getSessionMock.mockReturnValue(new Promise((r) => { release = r; }));
    handlers = {
      user_roles: () => ({ data: null, error: null }),
      brand_settings: () => ({ data: { id: "b1", brand_name: "Ivero" }, error: null }),
    };
    render(<AuthPage />);
    emitLogin();
    await Promise.resolve();
    expect(navigateMock).not.toHaveBeenCalled();
    release({ data: { session: null } });
  });
});

describe("Fluxo proposta — plano/ciclo herdados da URL", () => {
  it("plano/ciclo/slug da URL têm precedência sobre o localStorage", async () => {
    localStorage.setItem("ivero_selected_plan", "Presença");
    searchParams = new URLSearchParams(
      "mode=signup&plano=influencia&ciclo=anual&slug=abc-123&name=Ana&email=ana@x.com&phone=11912345678",
    );
    const user = userEvent.setup();
    render(<AuthPage />);
    await user.type(screen.getByPlaceholderText("••••••••"), "senha123");
    await user.click(screen.getByRole("button", { name: /criar conta/i }));

    await waitFor(() => expect(signUpMock).toHaveBeenCalledTimes(1));
    const meta = (signUpMock.mock.calls[0][0] as { options: { data: Record<string, string> } }).options.data;
    expect(meta.plano_escolhido).toBe("influencia");
    expect(meta.ciclo_escolhido).toBe("anual");
    expect(meta.proposta_slug).toBe("abc-123");
  });
});


describe("P172 signup token", () => {
  beforeEach(() => { searchParams = new URLSearchParams("mode=signup"); });
  it("passes the token to Supabase Auth", async () => {
    await fillSignup();
    await waitFor(() => expect(signUpMock).toHaveBeenCalledTimes(1));
    expect(signUpMock.mock.calls[0][0].options.captchaToken).toBe("test-captcha");
  });
  it("does not sign up without verification", async () => {
    bot.token = "";
    await fillSignup();
    expect(signUpMock).not.toHaveBeenCalled();
  });
});

describe("P172-b login and recovery token", () => {
  const fillLogin = async () => {
    const user = userEvent.setup();
    render(<AuthPage />);
    await user.type(screen.getByPlaceholderText("seu@email.com"), "novo@teste.com");
    await user.type(screen.getByPlaceholderText("••••••••"), "senha123");
    if (!bot.token && !bot.isLoggedIn) {
      vi.useFakeTimers();
      fireEvent.submit(screen.getByRole("button", { name: /^Entrar$/ }).closest("form")!);
      expect(signInMock).not.toHaveBeenCalled();
      await act(async () => vi.advanceTimersByTime(4000));
      vi.useRealTimers();
    } else await user.click(screen.getByRole("button", { name: /^Entrar$/ }));
    return user;
  };
  const fillRecovery = async () => {
    const user = userEvent.setup();
    render(<AuthPage />);
    await user.click(screen.getByRole("button", { name: /^Esqueceu a senha\?$/ }));
    await user.type(screen.getByPlaceholderText("seu@email.com"), "novo@teste.com");
    if (!bot.token && !bot.isLoggedIn) {
      vi.useFakeTimers();
      fireEvent.submit(screen.getByRole("button", { name: /^Enviar link de recuperação$/ }).closest("form")!);
      expect(resetPasswordMock).not.toHaveBeenCalled();
      await act(async () => vi.advanceTimersByTime(4000));
      vi.useRealTimers();
    } else await user.click(screen.getByRole("button", { name: /^Enviar link de recuperação$/ }));
  };
  it("sends the token with password login and renders the check", async () => {
    await fillLogin();
    expect(screen.getByText("Verificação de segurança", { exact: true })).toBeInTheDocument();
    expect(signInMock).toHaveBeenCalledExactlyOnceWith({ email: "novo@teste.com", password: "senha123", options: { captchaToken: "test-captcha" } });
  });
  it("sends the token with recovery without changing its redirect", async () => {
    await fillRecovery();
    expect(screen.getByText("Verificação de segurança", { exact: true })).toBeInTheDocument();
    expect(resetPasswordMock).toHaveBeenCalledExactlyOnceWith("novo@teste.com", { captchaToken: "test-captcha", redirectTo: `${window.location.origin}/reset-password` });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Email enviado!" }));
    expect(bot.reset).toHaveBeenCalledTimes(1);
  });
  it.each(["missing", "expired"])("allows login with a %s token", async () => {
    bot.token = ""; // expiry callback clears the token, covered by the widget lifecycle test
    await fillLogin();
    expect(signInMock).toHaveBeenCalledExactlyOnceWith({ email: "novo@teste.com", password: "senha123" });
    expect(toast).not.toHaveBeenCalled();
  });
  it.each(["missing", "expired"])("allows recovery with a %s token", async () => {
    bot.token = "";
    await fillRecovery();
    expect(resetPasswordMock).toHaveBeenCalledExactlyOnceWith("novo@teste.com", { redirectTo: `${window.location.origin}/reset-password` });
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ description: CAPTCHA_MESSAGE }));
    expect(bot.reset).toHaveBeenCalledTimes(1);
  });
  it.each(["login", "recovery"])("translates server captcha_failed for %s without a token", async mode => {
    bot.token = "";
    const error = { name: "AuthApiError", status: 400, code: "captcha_failed", message: "provider detail" };
    signInMock.mockResolvedValue({ error }); resetPasswordMock.mockResolvedValue({ error });
    if (mode === "login") await fillLogin(); else await fillRecovery();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Não conseguimos confirmar a verificação de segurança. Atualize a página e tente de novo; se usar bloqueador de anúncios, desative-o para este site." }));
    expect(bot.reset).toHaveBeenCalledTimes(1);
  });
  it.each(["login", "recovery"])("preserves other server errors for %s", async mode => {
    const error = { code: "invalid_credentials", message: "Credenciais inválidas" };
    signInMock.mockResolvedValue({ error }); resetPasswordMock.mockResolvedValue({ error });
    if (mode === "login") await fillLogin(); else await fillRecovery();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: error.message }));
  });
  it("gets a fresh token after a rejected password login", async () => {
    signInMock.mockResolvedValue({ error: { message: "Credenciais inválidas" } });
    await fillLogin();
    expect(bot.reset).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Erro ao entrar" }));
  });
  it("preserves logged-in login arguments and never renders the check", async () => {
    bot.isLoggedIn = true; bot.token = "";
    await fillLogin();
    expect(signInMock).toHaveBeenCalledExactlyOnceWith({ email: "novo@teste.com", password: "senha123" });
    expect(screen.queryByText("Verificação de segurança", { exact: true })).not.toBeInTheDocument();
  });
  it("preserves logged-in recovery arguments and never renders the check", async () => {
    bot.isLoggedIn = true; bot.token = "";
    await fillRecovery();
    expect(resetPasswordMock).toHaveBeenCalledExactlyOnceWith("novo@teste.com", { redirectTo: `${window.location.origin}/reset-password` });
    expect(bot.reset).not.toHaveBeenCalled();
    expect(screen.queryByText("Verificação de segurança", { exact: true })).not.toBeInTheDocument();
  });
});

describe("P172-d brief auth token wait", () => {
  async function setup(mode: string, token = "") {
    bot.token = token;
    const view = render(<AuthPage />);
    await act(async () => { await Promise.resolve(); });
    if (mode === "recovery") fireEvent.click(screen.getByRole("button", { name: /^Esqueceu a senha\?$/ }));
    fireEvent.change(screen.getByPlaceholderText("seu@email.com"), { target: { value: "novo@teste.com" } });
    if (mode === "login") fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "senha123" } });
    const button = screen.getByRole("button", { name: mode === "login" ? /^Entrar$/ : /^Enviar link de recuperação$/ });
    vi.useFakeTimers();
    return { view, button, form: button.closest("form")!, call: mode === "login" ? signInMock : resetPasswordMock };
  }
  function assertArgs(mode: string, token?: string) {
    if (mode === "login") expect(signInMock).toHaveBeenCalledExactlyOnceWith({ email: "novo@teste.com", password: "senha123", ...(token ? { options: { captchaToken: token } } : {}) });
    else expect(resetPasswordMock).toHaveBeenCalledExactlyOnceWith("novo@teste.com", { redirectTo: `${window.location.origin}/reset-password`, ...(token ? { captchaToken: token } : {}) });
  }
  it.each(["login", "recovery"])("%s waits for a token arriving at one second and rejects duplicate submits", async mode => {
    const { view, button, form, call } = await setup(mode);
    fireEvent.submit(form);
    expect(button).toBeDisabled(); expect(button).toHaveTextContent("Verificando…");
    fireEvent.click(button); fireEvent.submit(form);
    expect(call).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(1000));
    bot.token = "arrived";
    view.rerender(<AuthPage />);
    await act(async () => { await Promise.resolve(); });
    assertArgs(mode, "arrived"); expect(button).toBeEnabled();
    expect(button).toHaveTextContent(mode === "login" ? "Entrar" : "Enviar link de recuperação");
    expect(vi.getTimerCount()).toBe(0);
    view.unmount();
  });
  it.each(["login", "recovery"])("%s falls back only after four seconds", async mode => {
    const { view, button, form, call } = await setup(mode);
    fireEvent.submit(form); fireEvent.submit(form);
    await act(async () => vi.advanceTimersByTime(3999)); expect(call).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(1));
    assertArgs(mode); expect(button).toBeEnabled();
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ description: CAPTCHA_MESSAGE }));
    expect(vi.getTimerCount()).toBe(0); view.unmount();
  });
  it.each(["login", "recovery"])("%s sends an existing token immediately", async mode => {
    const { view, button, form } = await setup(mode, "present");
    await act(async () => fireEvent.submit(form));
    assertArgs(mode, "present"); expect(button).toBeEnabled();
    expect(vi.getTimerCount()).toBe(0); view.unmount();
  });
  it.each(["login", "recovery"])("%s stays disabled until the auth response completes", async mode => {
    const { view, button, form, call } = await setup(mode, "present");
    let release!: (result: { error: null }) => void;
    call.mockReturnValue(new Promise(resolve => { release = resolve; }));
    fireEvent.submit(form);
    expect(button).toBeDisabled(); expect(button).not.toHaveTextContent("Verificando…");
    fireEvent.submit(form); expect(call).toHaveBeenCalledTimes(1);
    await act(async () => release({ error: null }));
    expect(button).toBeEnabled(); expect(vi.getTimerCount()).toBe(0); view.unmount();
  });
  it.each(["login", "recovery"])("%s cancels its wait on unmount", async mode => {
    const { view, form, call } = await setup(mode);
    fireEvent.submit(form); expect(vi.getTimerCount()).toBe(1);
    view.unmount();
    await act(async () => vi.advanceTimersByTime(5000));
    expect(call).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });
  it.each(["login", "recovery"])("%s waits for visible interaction and requires a new submit", async mode => {
    const { view, button, form, call } = await setup(mode);
    expect(widgetProps.quietErrors).toBe(true);
    act(() => widgetProps.onInteractiveChange?.(true));
    await act(async () => fireEvent.submit(form));
    expect(call).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0); expect(button).toBeEnabled();
    act(() => widgetProps.onInteractiveChange?.(false));
    bot.token = "solved"; view.rerender(<AuthPage />);
    expect(call).not.toHaveBeenCalled();
    await act(async () => fireEvent.submit(form)); assertArgs(mode, "solved"); view.unmount();
  });
  it.each(["login", "recovery"])("%s cancels the automatic call if interaction starts during the wait", async mode => {
    const { view, button, form, call } = await setup(mode);
    fireEvent.submit(form);
    await act(async () => widgetProps.onInteractiveChange?.(true));
    await act(async () => vi.advanceTimersByTime(4000));
    expect(call).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0); expect(button).toBeEnabled(); view.unmount();
  });
  it("signup keeps normal widget errors and still rejects a missing token immediately", async () => {
    searchParams = new URLSearchParams("mode=signup"); bot.token = "";
    await fillSignup();
    expect(widgetProps.quietErrors).toBe(false); expect(widgetProps.onInteractiveChange).toBeUndefined();
    expect(signUpMock).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: CAPTCHA_MESSAGE }));
  });
});

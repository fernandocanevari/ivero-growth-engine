import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const invoke = vi.fn();
const toastSpy = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => toastSpy(...a) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));

import { AgencyTrialBrandControls } from "./AgencyTrialBrandControls";
import { MIN_ONE_BRAND_TEXT } from "./AgencyBrandManage";

const FALLBACK = "Não foi possível atualizar agora. Tente de novo em instantes.";
const IN = { id: "b1", name: "Bauducco", plano: null, plano_pretendido: "presenca" };
const OUT = { id: "b2", name: "Nestlé", plano: null, plano_pretendido: null };
const okAfter = (total: number) => ({ data: { ok: true, mode: "trial_edit", after: { total } }, error: null });

const setup = (brand: typeof IN, extra: Partial<{ inQuoteCount: number; locked: boolean; firstChargeDate: string }> = {}) => {
  const onDone = vi.fn();
  render(<AgencyTrialBrandControls brand={brand} inQuoteCount={extra.inQuoteCount ?? 2} locked={extra.locked ?? false} firstChargeDate={extra.firstChargeDate ?? "09/12"} onDone={onDone} />);
  return { onDone, user: userEvent.setup() };
};

beforeEach(() => { invoke.mockReset(); toastSpy.mockReset(); });

describe("AgencyTrialBrandControls (P101)", () => {
  it("(a) troca de plano chama change_brand_plan e avisa o novo total", async () => {
    invoke.mockResolvedValue(okAfter(897));
    const { onDone, user } = setup(IN);
    await user.click(screen.getByRole("combobox", { name: "Plano de Bauducco" }));
    await user.click(await screen.findByRole("option", { name: /Influência/ }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "change_brand_plan", brand_id: "b1", plano: "influencia" } });
    expect(toastSpy).toHaveBeenCalledWith({ title: "Plano atualizado", description: "A primeira cobrança em 09/12 será de R$ 897." });
  });

  it("(b) marca fora: Incluir só após escolher plano, chama add_brand", async () => {
    invoke.mockResolvedValue(okAfter(994));
    const { onDone, user } = setup(OUT);
    expect(screen.getByRole("combobox", { name: "Plano de Nestlé" })).toHaveTextContent("Escolher plano");
    expect(screen.getByRole("button", { name: "Incluir" })).toBeDisabled();
    await user.click(screen.getByRole("combobox", { name: "Plano de Nestlé" }));
    await user.click(await screen.findByRole("option", { name: /Presença/ }));
    expect(invoke).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Incluir" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "add_brand", brand_id: "b2", plano: "presenca" } });
    expect(toastSpy).toHaveBeenCalledWith({ title: "Marca incluída", description: "Nestlé entrou na assinatura. A primeira cobrança em 09/12 será de R$ 994." });
  });

  it("(c) Remover confirma no diálogo; Cancelar não chama", async () => {
    invoke.mockResolvedValue(okAfter(497));
    const { onDone, user } = setup(IN);
    await user.click(screen.getByRole("button", { name: "Remover" }));
    let dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByText("Remover a Bauducco?")).toBeInTheDocument();
    expect(within(dlg).getByText("A marca sai da assinatura e o valor da primeira cobrança é atualizado. Nada foi cobrado até agora.")).toBeInTheDocument();
    await user.click(within(dlg).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(invoke).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Remover" }));
    dlg = await screen.findByRole("dialog");
    await user.click(within(dlg).getByRole("button", { name: "Remover" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ removedBrandId: "b1" }));
    expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "remove_brand", brand_id: "b1" } });
    expect(toastSpy).toHaveBeenCalledWith({ title: "Marca removida", description: "A primeira cobrança em 09/12 será de R$ 497." });
  });

  it("(d) última marca na cotação: Remover desabilitado com aviso", () => {
    setup(IN, { inQuoteCount: 1 });
    expect(screen.getByRole("button", { name: "Remover" })).toBeDisabled();
    expect(screen.getByText(MIN_ONE_BRAND_TEXT)).toBeInTheDocument();
  });

  it("(e) trial_edicao_encerrada: toast com a mensagem, sem onDone, select volta ao salvo", async () => {
    invoke.mockResolvedValue({ data: { ok: false, reason: "trial_edicao_encerrada", message: "Edição encerrada." }, error: null });
    const { onDone, user } = setup(IN);
    await user.click(screen.getByRole("combobox", { name: "Plano de Bauducco" }));
    await user.click(await screen.findByRole("option", { name: /Autoridade/ }));
    await waitFor(() => expect(toastSpy).toHaveBeenCalledWith({ title: "Não foi possível atualizar", description: "Edição encerrada.", variant: "destructive" }));
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByRole("combobox", { name: "Plano de Bauducco" })).toHaveTextContent("Presença");
  });

  it("(f) 400 com mensagem, 502 e erro de rede viram toast; uma chamada por vez", async () => {
    let release: (v: unknown) => void = () => {};
    invoke.mockImplementationOnce(() => new Promise((r) => { release = r; }));
    const { user } = setup(OUT);
    await user.click(screen.getByRole("combobox", { name: "Plano de Nestlé" }));
    await user.click(await screen.findByRole("option", { name: /Presença/ }));
    await user.click(screen.getByRole("button", { name: "Incluir" }));
    expect(screen.getByRole("combobox", { name: "Plano de Nestlé" })).toBeDisabled();
    expect(screen.getAllByRole("button").every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    const ctx400 = { json: async () => ({ error: "Marca não pertence à agência." }) };
    release({ data: null, error: { context: ctx400 } });
    await waitFor(() => expect(toastSpy).toHaveBeenLastCalledWith({ title: "Não foi possível atualizar", description: "Marca não pertence à agência.", variant: "destructive" }));
    expect(invoke).toHaveBeenCalledTimes(1);

    invoke.mockResolvedValueOnce({ data: null, error: { context: { json: async () => { throw new Error("x"); } } } });
    await user.click(screen.getByRole("button", { name: "Incluir" }));
    await waitFor(() => expect(toastSpy).toHaveBeenLastCalledWith({ title: "Não foi possível atualizar", description: FALLBACK, variant: "destructive" }));

    invoke.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await user.click(screen.getByRole("button", { name: "Incluir" }));
    await waitFor(() => expect(toastSpy).toHaveBeenCalledTimes(3));
    expect(toastSpy).toHaveBeenLastCalledWith({ title: "Não foi possível atualizar", description: FALLBACK, variant: "destructive" });
  });

  it("(g) travado: tudo desabilitado e nenhuma chamada", async () => {
    setup(IN, { locked: true });
    expect(screen.getByRole("combobox", { name: "Plano de Bauducco" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remover" })).toBeDisabled();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("(h) sem data da primeira cobrança: textos sem data", async () => {
    invoke.mockResolvedValue(okAfter(994));
    const { user } = setup(OUT, { firstChargeDate: "" });
    await user.click(screen.getByRole("combobox", { name: "Plano de Nestlé" }));
    await user.click(await screen.findByRole("option", { name: /Presença/ }));
    await user.click(screen.getByRole("button", { name: "Incluir" }));
    await waitFor(() => expect(toastSpy).toHaveBeenCalledWith({ title: "Marca incluída", description: "Nestlé entrou na assinatura. A primeira cobrança será de R$ 994." }));
    invoke.mockResolvedValue(okAfter(497));
    toastSpy.mockReset();
    render(<AgencyTrialBrandControls brand={{ ...IN, id: "b9", name: "Outra" }} inQuoteCount={2} locked={false} firstChargeDate="" onDone={() => {}} />);
    await user.click(screen.getByRole("combobox", { name: "Plano de Outra" }));
    await user.click(await screen.findByRole("option", { name: /Autoridade/ }));
    await waitFor(() => expect(toastSpy).toHaveBeenCalledWith({ title: "Plano atualizado", description: "A primeira cobrança será de R$ 497." }));
  });
});

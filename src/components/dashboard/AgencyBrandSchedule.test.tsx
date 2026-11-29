import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const invoke = vi.fn();
const toastMock = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => toastMock(...a) }));
vi.mock("@/lib/access-cache", () => ({ invalidateAccessCache: () => {} }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));

import { AgencyBrandSchedule } from "./AgencyBrandSchedule";

const txt = (s: string | null | undefined) => (s ?? "").replace(/\u00a0/g, " ");
function setup(p: Partial<Parameters<typeof AgencyBrandSchedule>[0]> = {}) {
  const qc = new QueryClient();
  const spy = vi.spyOn(qc, "invalidateQueries");
  const onDone = vi.fn();
  const r = render(
    <QueryClientProvider client={qc}>
      <AgencyBrandSchedule brandId="b1" brandName="Acme" plano="autoridade" onDone={onDone} {...p} />
    </QueryClientProvider>,
  );
  return { ...r, spy, onDone, user: userEvent.setup() };
}

beforeEach(() => { invoke.mockReset(); toastMock.mockReset(); });

describe("AgencyBrandSchedule (P79)", () => {
  it("sem agendamento não renderiza nada", () => {
    const { container } = setup();
    expect(container.innerHTML).toBe("");
  });

  it("marca saindo: pílula âmbar, textos e Manter marca", () => {
    setup({ saidaAgendadaEm: "2026-12-20" });
    const pill = screen.getByText("Saindo em 20/12");
    expect(pill.className).toContain("bg-[#FAEEDA]");
    expect(pill.className).toContain("text-[#633806]");
    expect(screen.getByText("Continua com acesso até 20/12. A mensalidade já cai a partir da próxima cobrança.")).toBeInTheDocument();
    expect(screen.getByText("Se a próxima mensalidade for paga antes de 20/12, a marca sai no dia do pagamento.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Manter marca" })).toBeInTheDocument();
  });

  it("plano menor: pílula azul, nomes dos planos e Manter plano atual", () => {
    setup({ planoAgendado: "presenca", planoAgendadoEm: "2026-12-20" });
    const pill = screen.getByText("Plano menor em 20/12");
    expect(pill.className).toContain("bg-[#E6F1FB]");
    expect(pill.className).toContain("text-[#0C447C]");
    expect(screen.getByText("Segue no plano Autoridade até 20/12 e depois passa para Presença.")).toBeInTheDocument();
    expect(screen.getByText("Se a próxima mensalidade for paga antes de 20/12, o plano menor começa no dia do pagamento.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Manter plano atual" })).toBeInTheDocument();
  });

  it("Manter: keep_brand uma vez, toast, onDone e invalidação", async () => {
    invoke.mockResolvedValue({ data: { ok: true, mode: "kept", brandId: "b1", after: { total: 1341.9 } }, error: null });
    const { user, onDone, spy } = setup({ saidaAgendadaEm: "2026-12-20" });
    await user.click(screen.getByRole("button", { name: "Manter marca" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("agency-manage-brand", { body: { action: "keep_brand", brand_id: "b1" } });
    expect(toastMock.mock.calls[0][0].title).toBe("Tudo certo");
    expect(txt(toastMock.mock.calls[0][0].description)).toBe("Acme fica com você. A mensalidade volta a R$ 1.341,90, sem cobrança extra, porque este ciclo já está pago.");
    expect(spy).toHaveBeenCalledWith({ queryKey: ["agency-brands"] });
  });

  it("falha: toast destrutivo com a mensagem do servidor, sem onDone", async () => {
    invoke.mockResolvedValue({ data: { ok: false, reason: "mudanca_agendada", message: "Já existe uma mudança agendada." }, error: null });
    const { user, onDone } = setup({ planoAgendado: "presenca", planoAgendadoEm: "2026-12-20" });
    await user.click(screen.getByRole("button", { name: "Manter plano atual" }));
    await waitFor(() => expect(toastMock).toHaveBeenCalled());
    expect(toastMock.mock.calls[0][0]).toMatchObject({ description: "Já existe uma mudança agendada.", variant: "destructive" });
    expect(onDone).not.toHaveBeenCalled();
  });
});

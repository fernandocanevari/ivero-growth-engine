import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/access-cache", () => ({ invalidateAccessCache: () => {} }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() } } }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => ({}) }));

import { AgencyCancelDialog } from "./AgencyCancelDialog";
import { formatDateBR } from "@/lib/date-display";

const DAY = 24 * 60 * 60 * 1000;
const FUTURE = new Date(Date.now() + 2 * DAY).toISOString();
const PAST = new Date(Date.now() - 2 * DAY).toISOString();

const body = (props: Record<string, unknown>) => {
  render(
    <AgencyCancelDialog
      open
      onOpenChange={() => {}}
      effectiveStatus="inadimplente"
      dataVencimento="2099-01-15"
      nextDueDate={null}
      trialEndsAt={null}
      {...(props as { ciclosPagos: number })}
    />,
  );
  return (screen.getByTestId("agency-cancel-body").textContent ?? "").replace(/\u00a0/g, " ");
};

describe("AgencyCancelDialog P154: primeira mensalidade não paga", () => {
  it("a. inadimplente, 0 ciclos, carência daqui a 2 dias → acesso até o fim da carência, sem 'já pago'", () => {
    const t = body({ ciclosPagos: 0, carenciaAte: FUTURE });
    expect(t).toContain("nenhuma nova mensalidade será cobrada");
    expect(t).toContain("continua até");
    expect(t).toContain(formatDateBR(FUTURE));
    expect(t).toMatch(/\d{2}\/\d{2}\/\d{4}/);
    expect(t).not.toContain("já pago");
  });

  it("b. inadimplente, 0 ciclos, carência encerrada há 2 dias → sem data de acesso", () => {
    const t = body({ ciclosPagos: 0, carenciaAte: PAST });
    expect(t).toContain("nenhuma nova mensalidade será cobrada");
    expect(t).not.toContain("continua até");
    expect(t).not.toContain("já pago");
  });

  it("c. inadimplente que já pagou 1 ciclo → texto pago atual até 15/01/2099", () => {
    const t = body({ ciclosPagos: 1, carenciaAte: FUTURE });
    expect(t).toContain("o fim do período já pago");
    expect(t).toContain("15/01/2099");
  });

  it("d. ciclosPagos ausente (undefined) com carência futura → texto pago atual", () => {
    const t = body({ carenciaAte: FUTURE });
    expect(t).toContain("o fim do período já pago");
  });
});

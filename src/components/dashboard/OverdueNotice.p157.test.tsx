import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { OverdueNoticeView } from "@/components/dashboard/OverdueNotice";

const overdue = { id: "pay_1", value: 497, dueDate: "2026-12-08", invoiceUrl: "https://invoice.invalid/pay_1" };
const CARENCIA = "2026-12-12T02:59:59.999Z";

describe("OverdueNoticeView P157", () => {
  it("firstPayment + inGrace shows the first-payment text", () => {
    render(<OverdueNoticeView overdue={overdue} carenciaAte={CARENCIA} inGrace firstPayment />);
    const t = screen.getByTestId("overdue-grace").textContent ?? "";
    expect(t).toContain("Não conseguimos cobrar sua primeira mensalidade de");
    expect(t).toContain("Suas marcas serão liberadas assim que o pagamento for confirmado.");
    expect(t).not.toContain("Seu acesso continua normal");
    expect(screen.getByRole("link", { name: /Pagar agora/ })).toBeTruthy();
  });
  it("firstPayment + inGrace=false keeps the paused text", () => {
    render(<OverdueNoticeView overdue={overdue} carenciaAte={CARENCIA} inGrace={false} firstPayment />);
    expect(screen.getByTestId("overdue-blocked").textContent).toContain("Seu acesso está pausado desde");
  });
  it("firstPayment omitted keeps the old grace text", () => {
    render(<OverdueNoticeView overdue={overdue} carenciaAte={CARENCIA} inGrace />);
    const t = screen.getByTestId("overdue-grace").textContent ?? "";
    expect(t).toContain("Seu acesso continua normal até");
    expect(t).not.toContain("primeira mensalidade");
  });
});

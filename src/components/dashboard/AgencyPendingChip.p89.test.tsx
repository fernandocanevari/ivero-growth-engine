import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { AgencyPendingChip } from "./AgencyPendingPayment";
import { STATUS_PILL } from "./agency-billing-theme";

describe("AgencyPendingChip P89", () => {
  it("uses amber pill and keeps text", () => {
    render(<AgencyPendingChip />);
    const el = screen.getByTestId("agency-pending-label");
    for (const c of STATUS_PILL.amber.split(/\s+/).filter(Boolean)) expect(el).toHaveClass(c);
    expect(el).toHaveTextContent("Aguardando pagamento");
  });
});

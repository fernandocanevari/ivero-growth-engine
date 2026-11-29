import { describe, it, expect } from "vitest";
import { formatDdMm } from "./agency-billing-theme";

describe("formatDdMm (P79)", () => {
  it("formata YYYY-MM-DD em dd/mm e dd/mm/aaaa", () => {
    expect(formatDdMm("2026-12-20")).toBe("20/12");
    expect(formatDdMm("2026-12-20", true)).toBe("20/12/2026");
    expect(formatDdMm("2026-11-29T23:30:00+00:00", true)).toBe("29/11/2026");
  });
  it("entrada inválida → vazio", () => {
    for (const v of ["", "20/12/2026", "2026-13-01", "2026-12-00", "abc", null, undefined]) expect(formatDdMm(v as string)).toBe("");
  });
  it("sem deslocamento de fuso: só divide a string", () => {
    const tz = process.env.TZ;
    for (const z of ["America/Sao_Paulo", "Pacific/Kiritimati", "Pacific/Pago_Pago", "UTC"]) {
      process.env.TZ = z;
      expect(formatDdMm("2026-12-20")).toBe("20/12");
      expect(formatDdMm("2026-01-01", true)).toBe("01/01/2026");
    }
    process.env.TZ = tz;
  });
});

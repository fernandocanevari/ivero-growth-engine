import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { accessBrands, billingBrands, type Link } from "./agency-schedule.ts";

Deno.test("P78 A1: without schedules billing and access match contracted active links", () => {
  const links: Link[] = [{ brand_id: "A", plano: "presenca", status: "ativo" }, { brand_id: "B", plano: "autoridade", status: "ativo" }];
  const expected = [{ brand_id: "A", plano: "presenca" }, { brand_id: "B", plano: "autoridade" }];
  assertEquals(billingBrands(links), expected);
  assertEquals(accessBrands(links), expected);
});
Deno.test("P78 A2: departing brand omitted from billing but retains paid access", () => {
  const links: Link[] = [{ brand_id: "A", plano: "autoridade", status: "ativo", saida_agendada_em: "2026-12-10" }];
  assertEquals(billingBrands(links), []);
  assertEquals(accessBrands(links), [{ brand_id: "A", plano: "autoridade" }]);
});
Deno.test("P78 A3: scheduled lower plan bills Presença while retaining Autoridade access", () => {
  const links: Link[] = [{ brand_id: "A", plano: "autoridade", status: "ativo", plano_agendado: "presenca", plano_agendado_em: "2026-12-10" }];
  assertEquals(billingBrands(links), [{ brand_id: "A", plano: "presenca" }]);
  assertEquals(accessBrands(links), [{ brand_id: "A", plano: "autoridade" }]);
});
Deno.test("P78 A4: removed and uncontracted brands excluded from both views", () => {
  const links: Link[] = [{ brand_id: "A", plano: "autoridade", status: "removido" }, { brand_id: "B", plano: null, status: "ativo", plano_agendado: "presenca" }];
  assertEquals(billingBrands(links), []);
  assertEquals(accessBrands(links), []);
});
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { brandsLabel } from "./agency-labels.ts";

Deno.test("P111 brandsLabel: singular só para 1", () => {
  assertEquals(brandsLabel(1), "1 marca");
  assertEquals(brandsLabel(2), "2 marcas");
  assertEquals(brandsLabel(3), "3 marcas");
  assertEquals(brandsLabel(0), "0 marcas");
});

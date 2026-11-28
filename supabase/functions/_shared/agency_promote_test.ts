import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { promoteAgencyIntent } from "./agency-promote.ts";

// deno-lint-ignore no-explicit-any
function fakeDb(links: any[], ciclo: string) {
  // deno-lint-ignore no-explicit-any
  const updates: { table: string; patch: any }[] = [];
  const reads: string[] = [];
  // deno-lint-ignore no-explicit-any
  const from = (table: string): any => {
    // deno-lint-ignore no-explicit-any
    const q: any = {
      select: () => { reads.push(table); return q; },
      eq: () => q,
      maybeSingle: async () => ({ data: table === "assinaturas" ? { ciclo_contratado: ciclo } : null }),
      // deno-lint-ignore no-explicit-any
      update: (patch: any) => { updates.push({ table, patch }); return { eq: async () => ({ error: null }) }; },
      // deno-lint-ignore no-explicit-any
      then: (r: any) => r({ data: links }),
    };
    return q;
  };
  return { db: { from }, updates, reads };
}

Deno.test("P70 agency-promote: linha marcada anual é precificada e gravada como mensal", async () => {
  const origLog = console.log; console.log = () => {};
  try {
    const f = fakeDb([
      { id: "l1", brand_id: "b1", plano: "presenca", plano_pretendido: null },
      { id: "l2", brand_id: "b2", plano: null, plano_pretendido: "presenca" },
    ], "anual");
    await promoteAgencyIntent(f.db, "u1", "sub1");
    const sub = f.updates.find((u) => u.table === "assinaturas");
    assertEquals(sub?.patch, { valor_consolidado: 994, desconto_volume_pct: 0 });
    assertEquals(f.reads.includes("assinaturas"), false);
  } finally { console.log = origLog; }
});

Deno.test("P70 agency-promote: 3 marcas mensais mantêm 10% de desconto", async () => {
  const origLog = console.log; console.log = () => {};
  try {
    const f = fakeDb([
      { id: "l1", brand_id: "b1", plano: "presenca", plano_pretendido: null },
      { id: "l2", brand_id: "b2", plano: "presenca", plano_pretendido: null },
      { id: "l3", brand_id: "b3", plano: "presenca", plano_pretendido: null },
    ], "mensal");
    await promoteAgencyIntent(f.db, "u1", "sub1");
    assertEquals(f.updates.find((u) => u.table === "assinaturas")?.patch, { valor_consolidado: 1341.9, desconto_volume_pct: 10 });
  } finally { console.log = origLog; }
});

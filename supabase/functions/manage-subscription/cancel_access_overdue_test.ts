import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { decideCancelAccess } from "./cancel-access.ts";

// P154: primeira mensalidade falhou (inadimplente, nunca pagou).
const NOW = new Date("2026-12-11T12:00:00.000Z");
const DUE = "2026-12-09T15:00:00.000Z";
const GRACE_FUTURE = "2026-12-13T02:59:00.000Z";
const GRACE_PAST = "2026-12-10T02:59:00.000Z";

Deno.test("P154 a: inadimplente sem pagamento, carência futura → acesso até carencia_ate", () => {
  const d = decideCancelAccess(
    { status: "inadimplente", trial_ends_at: null, data_vencimento: DUE, ciclos_pagos: 0, counted_payment_ids: [], carencia_ate: GRACE_FUTURE },
    NOW,
  );
  assertEquals(d, { isTrial: false, accessUntil: GRACE_FUTURE, dataVencimento: GRACE_FUTURE, endsNow: false, neverPaidOverdue: true });
});

Deno.test("P154 b: inadimplente sem pagamento, carência já passou → acesso termina agora", () => {
  const d = decideCancelAccess(
    { status: "inadimplente", trial_ends_at: null, data_vencimento: DUE, ciclos_pagos: 0, counted_payment_ids: [], carencia_ate: GRACE_PAST },
    NOW,
  );
  assertEquals(d, { isTrial: false, accessUntil: NOW.toISOString(), dataVencimento: NOW.toISOString(), endsNow: true, neverPaidOverdue: true });
});

Deno.test("P154 c: inadimplente sem pagamento, sem carência → acesso termina agora", () => {
  const d = decideCancelAccess(
    { status: "inadimplente", trial_ends_at: null, data_vencimento: DUE, ciclos_pagos: 0, carencia_ate: null },
    NOW,
  );
  assertEquals(d, { isTrial: false, accessUntil: NOW.toISOString(), dataVencimento: NOW.toISOString(), endsNow: true, neverPaidOverdue: true });
});

Deno.test("P154 d: status legado atrasado se comporta como (a)", () => {
  const d = decideCancelAccess(
    { status: "atrasado", trial_ends_at: null, data_vencimento: DUE, ciclos_pagos: 0, counted_payment_ids: [], carencia_ate: GRACE_FUTURE },
    NOW,
  );
  assertEquals(d, { isTrial: false, accessUntil: GRACE_FUTURE, dataVencimento: GRACE_FUTURE, endsNow: false, neverPaidOverdue: true });
});

Deno.test("P154 e: inadimplente que já pagou 1 ciclo → ramo pago inalterado", () => {
  const d = decideCancelAccess(
    { status: "inadimplente", trial_ends_at: null, data_vencimento: DUE, ciclos_pagos: 1, counted_payment_ids: [], carencia_ate: GRACE_FUTURE },
    NOW,
  );
  assertEquals(d, { isTrial: false, accessUntil: DUE, endsNow: false });
});

Deno.test("P154 f: inadimplente com ciclos_pagos 0 mas pagamento contado → ramo pago inalterado", () => {
  const d = decideCancelAccess(
    { status: "inadimplente", trial_ends_at: null, data_vencimento: DUE, ciclos_pagos: 0, counted_payment_ids: ["pay_1"], carencia_ate: GRACE_FUTURE },
    NOW,
  );
  assertEquals(d, { isTrial: false, accessUntil: DUE, endsNow: false });
});

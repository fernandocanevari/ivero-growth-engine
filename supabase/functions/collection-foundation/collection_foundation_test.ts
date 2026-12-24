import { assert, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";

const migrationsDirectory = new URL("../../migrations/", import.meta.url);
let foundation = "";
let hardening = "";
for await (const entry of Deno.readDir(migrationsDirectory)) {
  if (!entry.isFile || !entry.name.endsWith(".sql")) continue;
  const text = await Deno.readTextFile(new URL(entry.name, migrationsDirectory));
  if (text.includes("CREATE TABLE public.collection_limits")) foundation = text;
  if (text.includes("ALTER FUNCTION public.enforce_collection_question_limit() SECURITY INVOKER")) hardening = text;
}
const sql = `${foundation}\n${hardening}`;
const collectionTables = [
  "collection_limits",
  "collection_questions",
  "collection_readings",
  "collection_answers",
  "collection_citations",
];

Deno.test("P188 migration creates all collection tables with RLS and read-only client grants", () => {
  assert(foundation.length > 0, "collection foundation migration not found");
  for (const table of collectionTables) {
    assertStringIncludes(foundation, `CREATE TABLE public.${table}`);
    assertStringIncludes(foundation, `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
    assertStringIncludes(foundation, `REVOKE ALL ON public.${table} FROM PUBLIC, anon, authenticated;`);
    assertStringIncludes(foundation, `GRANT SELECT ON public.${table} TO authenticated;`);
    assertStringIncludes(foundation, `GRANT ALL ON public.${table} TO service_role;`);
    assert(!foundation.includes(`GRANT INSERT ON public.${table}`));
    assert(!foundation.includes(`GRANT UPDATE ON public.${table}`));
    assert(!foundation.includes(`GRANT DELETE ON public.${table}`));
  }
  assertStringIncludes(foundation, 'CREATE POLICY "collection_limits_authenticated_select"');
  for (const table of collectionTables.slice(1)) {
    assertStringIncludes(foundation, `CREATE POLICY "${table}_owner_select"`);
    assertStringIncludes(foundation, `CREATE POLICY "${table}_brand_access_select"`);
    assertStringIncludes(foundation, `CREATE POLICY "${table}_admin_select"`);
  }
});

Deno.test("P188 collection functions are service-role only and use the existing plan resolver", () => {
  for (const signature of [
    "public.reserve_collection_reading(uuid, text, numeric)",
    "public.finish_collection_reading(uuid, text, numeric, text)",
  ]) {
    assertStringIncludes(sql, `REVOKE ALL ON FUNCTION ${signature} FROM PUBLIC, anon, authenticated;`);
    assertStringIncludes(sql, `GRANT EXECUTE ON FUNCTION ${signature} TO service_role;`);
  }
  assertStringIncludes(foundation, "v_plano := public.resolve_simulation_plan(v_owner_id, p_brand_id);");
  assertStringIncludes(foundation, "PERFORM pg_advisory_xact_lock(hashtextextended('collection_brand:'");
  assertStringIncludes(foundation, "PERFORM pg_advisory_xact_lock(hashtextextended('collection_account:'");
  assertStringIncludes(foundation, "SECURITY DEFINER\nSET search_path = public");
  assertStringIncludes(hardening, "ALTER FUNCTION public.enforce_collection_question_limit() SECURITY INVOKER;");
  assertStringIncludes(hardening, "REVOKE ALL ON FUNCTION public.enforce_collection_question_limit() FROM PUBLIC, anon, authenticated;");
});

Deno.test("P188 question locks protect text and deletion while allowing service-role maintenance", () => {
  assertStringIncludes(foundation, "BEFORE UPDATE ON public.collection_questions");
  assertStringIncludes(foundation, "BEFORE DELETE ON public.collection_questions");
  assertStringIncludes(foundation, "OLD.locked_until IS NOT NULL AND OLD.locked_until > now()");
  assertStringIncludes(foundation, "NEW.texto IS DISTINCT FROM OLD.texto");
  assertStringIncludes(foundation, "RAISE EXCEPTION 'collection_question_locked'");
  assertStringIncludes(foundation, "coalesce(auth.role(), '') = 'service_role'");
});

Deno.test("P188 active-question trigger enforces the configured maximum", () => {
  assertStringIncludes(foundation, "SELECT questions_per_brand INTO v_limit");
  assertStringIncludes(foundation, "FROM public.collection_limits WHERE plano = v_plano");
  assertStringIncludes(foundation, "IF v_count >= v_limit THEN");
  assertStringIncludes(foundation, "RAISE EXCEPTION 'collection_questions_limit'");
  assertStringIncludes(foundation, "BEFORE INSERT OR UPDATE OF ativo, brand_id, user_id ON public.collection_questions");
});

Deno.test("P188 reservation fails closed for limits, timing, caps, and incomplete questions", () => {
  for (const reason of ["limits_not_set", "too_soon", "daily_cap", "monthly_cap", "questions_not_ready"]) {
    assertStringIncludes(foundation, `'reason', '${reason}'`);
  }
  assertStringIncludes(foundation, "v_limits.daily_cost_cap_usd IS NULL");
  assertStringIncludes(foundation, "v_limits.monthly_cost_cap_usd IS NULL");
  assertStringIncludes(foundation, "r.status IN ('reserved', 'running')");
  assertStringIncludes(foundation, "r.status IN ('completed', 'partial')");
  assertStringIncludes(foundation, "make_interval(days => v_limits.min_days_between_readings)");
  assertStringIncludes(foundation, "AT TIME ZONE 'America/Sao_Paulo'");
  assertStringIncludes(foundation, "r.reserved_at >= now() - interval '30 days'");
  assertStringIncludes(foundation, "q.confirmed_at IS NOT NULL");
  assertStringIncludes(foundation, "v_question_count <> v_limits.questions_per_brand");
  assertStringIncludes(foundation, "'reserved', p_trigger, v_limits.allowed_engines");
});

Deno.test("P188 plan seeds have five questions, three repetitions, twenty-day spacing, and plan engines", () => {
  assertStringIncludes(foundation, "('presenca', 5, 3, 20, 100, ARRAY['chatgpt', 'google_ai'], NULL, NULL)");
  assertStringIncludes(foundation, "('influencia', 5, 3, 20, 100, ARRAY['chatgpt', 'google_ai', 'claude'], NULL, NULL)");
  assertStringIncludes(foundation, "('autoridade', 5, 3, 20, 100, ARRAY['chatgpt', 'google_ai', 'claude'], NULL, NULL)");
});

Deno.test("P188 answer and citation constraints preserve future collection reads", () => {
  assertStringIncludes(foundation, "CONSTRAINT collection_answers_unique_result UNIQUE (reading_id, question_id, engine, repetition)");
  assertStringIncludes(foundation, "CONSTRAINT collection_answers_repetition_check CHECK (repetition >= 1)");
  assertStringIncludes(foundation, "google_overview");
  assertStringIncludes(foundation, "google_ai_mode");
  assertStringIncludes(foundation, "REFERENCES public.collection_questions(id) ON DELETE RESTRICT");
  assertStringIncludes(foundation, "REFERENCES public.collection_answers(id) ON DELETE CASCADE");
  assert(!/marca_citada|sentimento|concorrente/i.test(foundation));
});

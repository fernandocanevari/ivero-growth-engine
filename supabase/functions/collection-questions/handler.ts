import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'https://esm.sh/zod@3.23.8';
import { readSite, type SiteReadResult } from '../_shared/site-reader.ts';
import { buildSuggestionPrompt, normalizeForMatch, parseSuggestions, questionCost, questionDomain, QUESTION_MODEL, QUESTION_SITE_MIN_WORDS, validateCollectionQuestion } from '../_shared/collection-questions.ts';
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status'), brand_id: z.string().uuid() }).strict(),
  z.object({ action: z.literal('suggest'), brand_id: z.string().uuid() }).strict(),
  z.object({ action: z.literal('confirm'), brand_id: z.string().uuid(), questions: z.array(z.string()).length(5) }).strict(),
]);
const messages: Record<string, string> = {
  login_required: 'Entre na sua conta para continuar.', access_denied: 'Você não tem acesso a esta marca.',
  invalid_body: 'Confira os dados enviados e tente de novo.', method_not_allowed: 'Envie sua solicitação pelo aplicativo.',
  plan_not_allowed: 'Seu plano atual não inclui a coleta de perguntas.', locked: 'Estas perguntas ainda estão no período de confirmação.',
  reading_in_progress: 'Há uma coleta em andamento. Aguarde a conclusão para mudar as perguntas.',
  suggestion_in_progress: 'Já estamos preparando suas perguntas. Aguarde alguns minutos.', rate_limited: 'Você já pediu três sugestões nas últimas 24 horas. Tente novamente mais tarde.',
  site_reader_busy: 'Estamos com muita gente lendo sites agora. Tente de novo em alguns minutos.',
  provider_unavailable: 'Não conseguimos gerar as perguntas agora. Tente de novo mais tarde.',
  generation_failed: 'Não conseguimos preparar cinco perguntas válidas desta vez. Tente novamente mais tarde.',
  site_read_failed: 'Não conseguimos ler o site agora. Tente novamente mais tarde.',
  invalid_questions: 'Confira as perguntas indicadas e tente novamente.',
  collection_questions_failed: 'Não conseguimos concluir sua solicitação agora. Tente novamente mais tarde.',
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const refusal = (reason: string, extra: Record<string, unknown> = {}, status = 200) => json({ ...extra, ok: false, reason, message: messages[reason] ?? messages.collection_questions_failed }, status);
function checked(result: any): any { if (result.error) throw new Error('database_failed'); return result.data; }
export interface Dependencies {
  env?: (key: string) => string | undefined;
  clientFactory?: (...args: any[]) => any;
  read?: typeof readSite;
  fetch?: typeof fetch;
  now?: () => Date;
}
async function currentState(db: any, brand: any, now: Date) {
  let owner = brand.user_id;
  if (!owner) owner = checked(await db.from('agency_brands').select('agency_user_id').eq('brand_id', brand.id).eq('status', 'ativo').order('added_at', { ascending: false }).limit(1).maybeSingle())?.agency_user_id;
  const plan = owner ? checked(await db.rpc('resolve_simulation_plan', { p_user_id: owner, p_brand_id: brand.id })) : null;
  const limits = plan ? checked(await db.from('collection_limits').select('*').eq('plano', plan).maybeSingle()) : null;
  const questions = checked(await db.from('collection_questions').select('id,texto,origem,locked_until,confirmed_at').eq('brand_id', brand.id).eq('ativo', true).not('confirmed_at', 'is', null).order('created_at'));
  // The confirmation SQL also checks unconfirmed active rows; mirror that refusal before any external work.
  const activeLocks = checked(await db.from('collection_questions').select('locked_until').eq('brand_id', brand.id).order('locked_until', { ascending: false, nullsFirst: false }).eq('ativo', true).limit(1));
  const lockedUntil = activeLocks[0]?.locked_until ?? null;
  const anyReading = checked(await db.from('collection_readings').select('id').eq('brand_id', brand.id).limit(1));
  const reading = checked(await db.from('collection_readings').select('*').eq('brand_id', brand.id).order('reserved_at', { ascending: false }).limit(1).maybeSingle());
  const activeReading = checked(await db.from('collection_readings').select('id').eq('brand_id', brand.id).in('status', ['reserved', 'running']).limit(1));
  const futureLock = !!lockedUntil && new Date(lockedUntil) > now;
  return { owner, plan, limits, questions, lockedUntil, locked: futureLock && anyReading.length > 0,
    adjustable: questions.length > 0 && futureLock && anyReading.length === 0, reading, readingInProgress: activeReading.length > 0 };
}
async function latestReady(db: any, brandId: string) {
  return checked(await db.from('collection_question_suggestions').select('questions,source,site_read_at,created_at').eq('brand_id', brandId).eq('status', 'ready').order('created_at', { ascending: false }).limit(1).maybeSingle());
}
export function createQuestionsHandler(deps: Dependencies = {}) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (req.method !== 'POST') return refusal('method_not_allowed', {}, 405);
    const env = deps.env ?? ((key: string) => Deno.env.get(key));
    const token = req.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return refusal('login_required', {}, 401);
    const url = env('SUPABASE_URL'), anon = env('SUPABASE_ANON_KEY'), service = env('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !anon || !service) return refusal('collection_questions_failed', {}, 503);
    const factory = deps.clientFactory ?? createClient;
    try {
      const caller = factory(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } } });
      const claims = await caller.auth.getClaims(token);
      const user = claims.data?.claims?.sub;
      if (claims.error || !user) return refusal('login_required', {}, 401);
      const parsed = schema.safeParse(await req.json().catch(() => null));
      if (!parsed.success) return refusal('invalid_body', {}, 400);
      const input = parsed.data;
      const brandResult = await caller.from('brand_settings').select('*').eq('id', input.brand_id).maybeSingle();
      const role = await caller.rpc('has_role', { _user_id: user, _role: 'admin' });
      const access = await caller.rpc('has_brand_access', { _brand_id: input.brand_id });
      const ownerAccess = !brandResult.error && brandResult.data?.user_id === user;
      if (!ownerAccess && !(!role.error && role.data === true) && !(!access.error && access.data === true)) return refusal('access_denied', {}, 403);
      // Service client exists only after the caller's JWT and brand authorization are verified.
      const db = factory(url, service);
      const brand = checked(await db.from('brand_settings').select('*').eq('id', input.brand_id).maybeSingle());
      if (!brand) return refusal('access_denied', {}, 403);
      const now = deps.now?.() ?? new Date();
      const state = await currentState(db, brand, now);
      if (input.action === 'status') {
        const rules = checked(await db.from('collection_suggestion_rules').select('*').eq('singleton', true).single());
        const counted = checked(await db.from('collection_question_suggestions').select('id').eq('brand_id', brand.id).gt('created_at', new Date(now.getTime() - 86400000).toISOString()).in('status', ['reserved', 'ready', 'failed']));
        let reading = state.reading;
        if (reading?.status === 'running') {
          const answers = checked(await db.from('collection_answers').select('question_id,engine,repetition').eq('reading_id', reading.id));
          const done = state.questions.filter((q: any) => reading.engines.every((engine: string) => Array.from({ length: reading.repetitions }, (_, i) => i + 1).every(repetition => answers.some((a: any) => a.question_id === q.id && a.engine === engine && a.repetition === repetition)))).length;
          reading = { ...reading, questions_done: done, questions_total: reading.questions_count };
        }
        return json({ ok: true, questions: state.questions.map(({ id, texto, origem }: any) => ({ id, texto, origem })), locked_until: state.locked ? state.lockedUntil : null,
          adjustable: state.adjustable, can_change: !!state.limits && !state.locked && !state.readingInProgress,
          review_due: state.questions.length > 0 && (!state.lockedUntil || new Date(state.lockedUntil) <= now), suggestions_left_today: Math.max(0, rules.max_per_24h - counted.length), latest_suggestion: await latestReady(db, brand.id),
          latest_reading: reading ? { status: reading.status, started_at: reading.started_at, finished_at: reading.finished_at, ...(reading.status === 'running' ? { questions_done: reading.questions_done, questions_total: reading.questions_total } : {}) } : null,
          next_reading_not_before: reading && state.limits ? new Date(new Date(reading.reserved_at).getTime() + state.limits.min_days_between_readings * 86400000).toISOString() : null, plan_allowed: !!state.limits });
      }
      if (!state.limits) return refusal('plan_not_allowed');
      if (state.locked) return refusal('locked', { locked_until: state.lockedUntil });
      if (state.readingInProgress) return refusal('reading_in_progress');
      if (input.action === 'confirm') {
        const failures = input.questions.flatMap((q, index) => { const valid = validateCollectionQuestion(q, brand); return valid.ok ? [] : [{ index, reason: valid.reason }]; });
        if (failures.length) return refusal('invalid_questions', { failures }, 400);
        const normalized = input.questions.map(normalizeForMatch);
        if (new Set(normalized).size !== 5) return refusal('invalid_questions', { failures: normalized.flatMap((q, index) => normalized.indexOf(q) === index ? [] : [{ index, reason: 'duplicate' }]) }, 400);
        const latest = await latestReady(db, brand.id);
        const suggested = new Set((latest?.questions ?? []).map(normalizeForMatch));
        const result = checked(await db.rpc('confirm_collection_questions', { p_brand_id: brand.id, p_user_id: user, p_texts: input.questions.map(q => q.trim()), p_origins: normalized.map(q => suggested.has(q) ? 'ivero' : 'cliente') }));
        return result.ok ? json({ ...result, message: 'Perguntas confirmadas. Vamos acompanhar estas perguntas pelos próximos 100 dias.' }) : refusal(result.reason, result);
      }
      const reservation = checked(await db.rpc('reserve_collection_suggestion', { p_brand_id: brand.id, p_user_id: user }));
      if (!reservation.ok) return refusal(reservation.reason, reservation);
      let called = false, cost = 0, finalStatus = 'released', questions: string[] | null = null, source: string | null = null;
      let site: SiteReadResult | null = null;
      let outcome: Response = refusal('generation_failed');
      try {
        const key = env('ANTHROPIC_API_KEY') ?? env('Key_antropic_claude');
        if (!key) { outcome = refusal('provider_unavailable'); }
        else {
          if (brand.website?.trim()) site = await (deps.read ?? readSite)(brand.website, { database: db, firecrawlKey: env('FIRECRAWL_API_KEY'), fetch: deps.fetch, logger: { error: () => {} } });
          if (site?.status === 'busy') outcome = refusal('site_reader_busy');
          else {
            source = site?.status === 'ok' && site.total_words >= QUESTION_SITE_MIN_WORDS ? 'site' : 'cadastro';
            const prompt = buildSuggestionPrompt({ brand, siteText: source === 'site' ? site!.pages.map(page => page.markdown).join('\n') : '' });
            for (let attempt = 0; attempt < 2; attempt++) {
              called = true; finalStatus = 'failed';
              const response = await (deps.fetch ?? fetch)('https://api.anthropic.com/v1/messages', {
                method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
                body: JSON.stringify({ model: QUESTION_MODEL, max_tokens: 1200, messages: [{ role: 'user', content: prompt + (attempt ? '\nA saída anterior não era válida. Retorne somente as cinco perguntas neutras no array JSON solicitado.' : '') }] }),
                signal: AbortSignal.timeout(75000),
              });
              const payload = await response.json().catch(() => ({}));
              cost += questionCost(payload.usage);
              if (!response.ok) break;
              questions = parseSuggestions((payload.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join(''), brand);
              if (questions) { finalStatus = 'ready'; break; }
            }
            outcome = questions ? json({ ok: true, questions, source, site_read_at: site?.read_at ?? null, ...(source === 'cadastro' ? { note: 'Não consegui ler o seu site agora; estas perguntas vêm do seu cadastro. Confira com atenção.' } : {}) }) : refusal('generation_failed');
          }
        }
      } catch { finalStatus = called ? 'failed' : 'released'; outcome = refusal(called ? 'generation_failed' : 'site_read_failed'); }
      finally {
        checked(await db.rpc('finish_collection_suggestion', { p_id: reservation.id, p_status: finalStatus, p_questions: questions, p_source: source, p_site_origin: site ? questionDomain(brand.website).host ? new URL(/^https?:\/\//i.test(brand.website) ? brand.website : `https://${brand.website}`).origin : null : null,
          p_site_read_at: site?.read_at ?? null, p_model: called ? QUESTION_MODEL : null, p_cost_usd: cost }));
      }
      return outcome;
    } catch { return refusal('collection_questions_failed', {}, 500); }
  };
}

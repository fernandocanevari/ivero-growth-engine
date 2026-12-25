import { runCollectionCall } from './collection-engine.ts';
import { COLLECTION_CHUNK_LEASE_SECONDS, COLLECTION_STALE_MS, estimateCollectionCost } from './collection-config.ts';
import type { EngineResult, VitrineEngine } from './vitrine-engines.ts';

function checked(result: any): any {
  if (result.error) throw new Error('Não foi possível salvar a coleta.');
  return result.data;
}
async function allRows(db: any, table: string, columns: string, configure: (query: any) => any = q => q): Promise<any[]> {
  const rows: any[] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = checked(await configure(db.from(table).select(columns)).range(offset, offset + 999));
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}
export function collectionStatus(answers: {status: string}[]): 'completed' | 'partial' | 'failed' {
  const ok = answers.filter(a => a.status === 'ok').length;
  return ok === 0 ? 'failed' : ok === answers.length ? 'completed' : 'partial';
}
function questionDone(questionId: string, reading: any, answers: any[]): boolean {
  return reading.engines.every((engine: string) => Array.from({length: reading.repetitions}, (_, i) => i + 1)
    .every(repetition => answers.some(a => a.question_id === questionId && a.engine === engine && a.repetition === repetition)));
}
export async function collectionProgress(db: any, readingId: string): Promise<any> {
  const reading = checked(await db.from('collection_readings').select('*').eq('id', readingId).single());
  const questions = checked(await db.from('collection_questions').select('id').eq('brand_id', reading.brand_id).eq('ativo', true).not('confirmed_at', 'is', null));
  const answers = await allRows(db, 'collection_answers', 'question_id,engine,repetition,status,custo_usd', q => q.eq('reading_id', readingId));
  return { reading_id: readingId, status: reading.status, questions_done: questions.filter((q: any) => questionDone(q.id, reading, answers)).length, questions_total: reading.questions_count };
}
async function finish(db: any, readingId: string, answers: any[], stale = false): Promise<void> {
  const status = stale ? (answers.some(a => a.status === 'ok') ? 'partial' : 'failed') : collectionStatus(answers);
  checked(await db.rpc('finish_collection_reading', {
    p_reading_id: readingId, p_status: status,
    p_cost_usd: Number(answers.reduce((sum, a) => sum + Number(a.custo_usd ?? 0), 0).toFixed(8)),
    p_error: status === 'completed' ? null : stale ? 'A coleta ficou sem novas respostas por 45 minutos.' : 'Uma ou mais IAs não trouxeram uma resposta desta vez.',
  }));
}
export async function processCollectionChunk(db: any, readingId: string, call: typeof runCollectionCall = runCollectionCall): Promise<any> {
  const reading = checked(await db.from('collection_readings').select('*').eq('id', readingId).single());
  if (reading.status !== 'running') return await collectionProgress(db, readingId);
  const questionId = checked(await db.rpc('claim_collection_chunk', {p_reading_id: readingId, p_lease_seconds: COLLECTION_CHUNK_LEASE_SECONDS}));
  if (!questionId) {
    const progress = await collectionProgress(db, readingId);
    if (progress.questions_done === progress.questions_total && (!reading.claimed_until || new Date(reading.claimed_until).getTime() <= Date.now())) {
      const answers = await allRows(db, 'collection_answers', 'status,custo_usd', q => q.eq('reading_id', readingId));
      await finish(db, readingId, answers);
      return await collectionProgress(db, readingId);
    }
    return progress;
  }
  // Capture our lease deadline: an older invocation must never clear a newer lease.
  const lease = checked(await db.from('collection_readings').select('claimed_until').eq('id', readingId).single()).claimed_until;
  try {
    const question = checked(await db.from('collection_questions').select('texto').eq('id', questionId).single());
    const existing = checked(await db.from('collection_answers').select('engine,repetition').eq('reading_id', readingId).eq('question_id', questionId));
    const cells = reading.engines.flatMap((engine: VitrineEngine) => Array.from({length: reading.repetitions}, (_, i) => ({engine, repetition: i + 1})))
      .filter((cell: any) => !existing.some((a: any) => a.engine === cell.engine && a.repetition === cell.repetition));
    const outcomes = await Promise.allSettled(cells.map(async ({engine, repetition}: any) => {
      let result: EngineResult;
      try { result = await call(engine, question.texto); }
      catch { result = {engine, status:'erro', resposta_texto:'', citations:[], custo_usd:0, duracao_ms:0, erro_msg:'Não foi possível consultar a IA desta vez.'}; }
      const inserted = checked(await db.from('collection_answers').upsert({
        reading_id: readingId, brand_id: reading.brand_id, user_id: reading.user_id, question_id: questionId,
        engine, repetition, status: result.status, resposta_texto: result.resposta_texto,
        model_version: result.model_version ?? null, duracao_ms: result.duracao_ms, custo_usd: result.custo_usd,
        erro_msg: result.erro_msg, executado_em: new Date().toISOString(),
      }, {onConflict:'reading_id,question_id,engine,repetition', ignoreDuplicates:true}).select('id'));
      if (inserted.length && result.citations.length) checked(await db.from('collection_citations').insert(result.citations.map((citation: any) => ({
        answer_id: inserted[0].id, reading_id: readingId, brand_id: reading.brand_id, user_id: reading.user_id, engine,
        dominio: citation.dominio ?? null, url: citation.url ?? null, url_mascarada: citation.url_mascarada ?? false,
        titulo: citation.titulo ?? citation.produto_nome ?? null, posicao: citation.posicao ?? null,
      }))));
    }));
    if (outcomes.some(outcome => outcome.status === 'rejected')) throw new Error('Não foi possível salvar a coleta.');
    const progress = await collectionProgress(db, readingId);
    if (progress.questions_done === progress.questions_total) {
      await finish(db, readingId, await allRows(db, 'collection_answers', 'status,custo_usd', q => q.eq('reading_id', readingId)));
    }
  } finally {
    checked(await db.from('collection_readings').update({claimed_until:null}).eq('id', readingId).eq('claimed_until', lease));
  }
  return await collectionProgress(db, readingId);
}
export async function startCollection(db: any, brandId: string, trigger: 'manual' | 'scheduled', call: typeof runCollectionCall = runCollectionCall): Promise<any> {
  const brand = checked(await db.from('brand_settings').select('user_id').eq('id', brandId).maybeSingle());
  let owner = brand?.user_id;
  if (brand && !owner) owner = checked(await db.from('agency_brands').select('agency_user_id').eq('brand_id',brandId).eq('status','ativo').order('added_at',{ascending:false}).limit(1).maybeSingle())?.agency_user_id;
  if (!owner) return {allowed:false, reason:'plan_not_allowed'};
  const plan = checked(await db.rpc('resolve_simulation_plan',{p_user_id:owner,p_brand_id:brandId}));
  const limits = plan && checked(await db.from('collection_limits').select('*').eq('plano',plan).maybeSingle());
  if (!limits) return {allowed:false,reason:'plan_not_allowed'};
  if (limits.daily_cost_cap_usd == null || limits.monthly_cost_cap_usd == null) return {allowed:false,reason:'limits_not_set'};
  const reservation = checked(await db.rpc('reserve_collection_reading',{
    p_brand_id:brandId,p_trigger:trigger,
    p_estimated_cost_usd:estimateCollectionCost(limits.allowed_engines,limits.questions_per_brand,limits.repetitions),
  }));
  if (!reservation.allowed) return reservation;
  checked(await db.from('collection_readings').update({status:'running',started_at:new Date().toISOString()}).eq('id',reservation.id).eq('status','reserved'));
  return await processCollectionChunk(db,reservation.id,call);
}
export async function schedulerTick(db: any, dependencies: { now?: number; call?: typeof runCollectionCall } = {}): Promise<any> {
  const enabled = checked(await db.from('collection_limits').select('plano').not('daily_cost_cap_usd','is',null).not('monthly_cost_cap_usd','is',null).limit(1));
  if (!enabled.length) return {reason:'limits_not_set'};
  const running = checked(await db.from('collection_readings').select('*').in('status',['running','reserved']).order('reserved_at',{ascending:true}).limit(1));
  if (running.length) {
    const reading = running[0];
    const answers = await allRows(db,'collection_answers','status,custo_usd,executado_em',q=>q.eq('reading_id',reading.id).order('executado_em',{ascending:false}));
    const last = Math.max(new Date(reading.started_at ?? reading.reserved_at).getTime(), ...answers.map(a=>new Date(a.executado_em).getTime()));
    const now = dependencies.now ?? Date.now();
    if (now-last >= COLLECTION_STALE_MS && (!reading.claimed_until || new Date(reading.claimed_until).getTime() <= now)) {
      await finish(db,reading.id,answers,true);
      return {reading_id:reading.id,status:answers.some(a=>a.status==='ok')?'partial':'failed'};
    }
    if (reading.status === 'reserved') checked(await db.from('collection_readings').update({status:'running',started_at:new Date(now).toISOString()}).eq('id',reading.id).eq('status','reserved'));
    return await processCollectionChunk(db,reading.id,dependencies.call);
  }
  const questions = await allRows(db,'collection_questions','brand_id',q=>q.eq('ativo',true).not('confirmed_at','is',null).order('brand_id'));
  const count = new Map<string,number>();
  for (const q of questions) count.set(q.brand_id,(count.get(q.brand_id) ?? 0)+1);
  const history = await allRows(db,'collection_readings','brand_id,reserved_at',q=>q.order('reserved_at',{ascending:false}));
  const latest = new Map<string,number>();
  for (const r of history) if (!latest.has(r.brand_id)) latest.set(r.brand_id,new Date(r.reserved_at).getTime());
  const candidates = [...count.keys()].filter(id=>count.get(id)===5).sort((a,b)=>(latest.get(a)??0)-(latest.get(b)??0)).slice(0,20);
  for (const id of candidates) {
    const result = await startCollection(db,id,'scheduled',dependencies.call);
    if (result.reading_id) return result;
  }
  return {reason:'no_candidate_allowed'};
}

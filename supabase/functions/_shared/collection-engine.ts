import { runChatGpt, runGoogleAi, runClaude, type EngineResult, type VitrineEngine } from './vitrine-engines.ts';
import { COLLECTION_CALL_TIMEOUT_MS } from './collection-config.ts';

export function buildCollectionPrompt(question: string): string {
  return [
    'Você é um assistente ajudando uma pessoa comum no Brasil.',
    'Responda em português do Brasil. Use a busca na web.',
    'Responda diretamente, em cerca de 200 palavras. Ao recomendar, nomeie marcas, empresas ou sites concretos e cite as fontes.',
    `Pergunta: ${question}`,
  ].join('\n');
}

type CallDependencies = {
  timeoutMs?: number;
  invoke?: (engine: VitrineEngine, question: string, signal: AbortSignal) => Promise<EngineResult>;
};
async function invoke(engine: VitrineEngine, question: string, signal: AbortSignal): Promise<EngineResult> {
  const ctx = { pergunta: question, pais: 'BR', idioma: 'pt-BR' };
  const options = { promptOverride: buildCollectionPrompt(question), signal };
  if (engine === 'chatgpt') return await runChatGpt(ctx, undefined, options);
  if (engine === 'google_ai') return await runGoogleAi(ctx, options);
  if (engine === 'claude') return await runClaude(ctx, options);
  throw new Error('Motor não disponível para esta coleta.');
}

export async function runCollectionCall(engine: VitrineEngine, question: string, signal?: AbortSignal, dependencies: CallDependencies = {}): Promise<EngineResult> {
  const started = Date.now();
  let cost = 0;
  let result: EngineResult = { engine, status: 'erro', resposta_texto: '', citations: [], custo_usd: 0, duracao_ms: 0, erro_msg: 'A IA não trouxe uma resposta desta vez.' };
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal?.aborted) break;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, dependencies.timeoutMs ?? COLLECTION_CALL_TIMEOUT_MS);
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    try {
      result = await (dependencies.invoke ?? invoke)(engine, question, controller.signal);
    } catch {
      result = { ...result, status: 'erro', resposta_texto: '', citations: [], custo_usd: 0, erro_msg: 'Não foi possível consultar a IA desta vez.' };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
    cost += result.custo_usd;
    if (timedOut) result = { ...result, status: 'erro', resposta_texto: '', citations: [], erro_msg: 'A IA demorou para responder. Tente novamente.' };
    if (result.status === 'ok' && !result.resposta_texto.trim()) result = { ...result, status: 'erro', erro_msg: 'A IA não trouxe uma resposta desta vez.' };
    const retryable = timedOut || /^HTTP (429|5\d\d):/.test(result.erro_msg ?? '');
    if (result.status === 'ok' || !retryable || signal?.aborted) break;
  }
  return { ...result, custo_usd: cost, duracao_ms: Date.now() - started };
}

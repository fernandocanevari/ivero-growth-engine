// P69 — regras do agency-manage-brand, separadas do Deno.serve para teste.
// Inclusão de marca / aumento de plano só vale DEPOIS do pagamento da cobrança
// proporcional (asaas-webhook/agency-upgrade-payment.ts promove). Exceção: nos
// últimos 0-2 dias do ciclo (ou proporcional < R$5, ou mensalidade vencendo
// hoje) a marca entra na hora, sem cobrança (B1-IMMEDIATE).
import { type PlanoKey } from "../_shared/pricing.ts";
import { quoteAgency, highestPlan } from "../_shared/agency-pricing.ts";
import { billingBrands, accessBrands } from "../_shared/agency-schedule.ts";
import { decideProration, listProrationPayments, prorationDay, type ProrationPayment } from "../_shared/proration.ts";
import { UPGRADE_DUE_DAYS, UPGRADE_RESERVA_MS } from "../_shared/upgrade-window.ts";
import { brandsLabel } from "../_shared/agency-labels.ts";
import {
  BLOCK_MESSAGES, MSG_ASSINATURA_NAO_ATUALIZADA, MSG_CANCELAMENTO_NAO_FEITO, MSG_COBRANCA_NAO_GERADA, MSG_PEDIDO_EM_ANDAMENTO, MSG_PEDIDO_NAO_REGISTRADO,
} from "./messages.ts";

/** Menos de 3 dias até a próxima mensalidade: entra na hora, sem proporcional. Só agência. */
export const AGENCY_MIN_DAYS_LEFT = 3;
/** Agência cobra mensal (anual = 12 mensais): ciclo de 30 dias. */
export const AGENCY_CYCLE_DAYS = 30;
/** Teto de sanidade (~4 ciclos mensais); valores reais ficam em ~70 dias no máximo, pois a agência só pode pagar adiantada a próxima mensalidade. */
export const AGENCY_MAX_PRORATION_DAYS = 120;
/** Agência é só mensal: o preço nunca segue assinaturas.ciclo_contratado. */
export const AGENCY_CICLO = "mensal" as const;

const PLAN_RANK: Record<string, number> = { presenca: 1, influencia: 2, autoridade: 3 };
export const PLANOS = ["presenca", "influencia", "autoridade"];

export const CLEAR_AGENCY_PENDING = {
  upgrade_pendente_plano: null,
  upgrade_pendente_diferenca: null,
  upgrade_pendente_payment_id: null,
  upgrade_pendente_invoice_url: null,
  upgrade_pendente_em: null,
};

export interface LinkRow {
  id: string;
  brand_id: string;
  plano: string | null;
  plano_pretendido?: string | null;
  status: string;
  saida_agendada_em?: string | null;
  plano_agendado?: string | null;
  plano_agendado_em?: string | null;
  upgrade_pendente_plano?: string | null;
  upgrade_pendente_payment_id?: string | null;
  upgrade_pendente_em?: string | null;
}
export interface SubRow {
  id: string; status: string; ciclo_contratado: string | null;
  asaas_subscription_id: string | null; asaas_customer_id: string | null;
  trial_ends_at?: string | null;
}
type Res = { error?: string | null; rows?: number; conflict?: boolean };
export interface AgencyStore {
  accountType(userId: string): Promise<string | null>;
  subscription(userId: string): Promise<SubRow | null>;
  links(userId: string): Promise<LinkRow[]>;
  clearStale(userId: string, cutoffIso: string): Promise<Res>;
  /** UPDATE condicional (payment_id nulo e reserva vencida/ausente). */
  reserve(linkId: string, plano: string, reservedAt: string, cutoffIso: string): Promise<Res>;
  release(linkId: string, reservedAt: string): Promise<Res>;
  savePending(linkId: string, reservedAt: string, fields: Record<string, unknown>): Promise<Res>;
  clearPending(linkId: string, lastPaymentId: string | null): Promise<Res>;
  updateLink(linkId: string, patch: Record<string, unknown>): Promise<Res>;
  updateSubscription(subId: string, patch: Record<string, unknown>): Promise<Res>;
}
export type AsaasCall = (path: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: Record<string, any> | null; text: string }>;
export interface Deps { store: AgencyStore; call: AsaasCall | null; now: () => Date; keyMissing?: string }
export interface Input { userId: string; action: string; brandId: string; plano?: string }
export type Out = { status: number; body: Record<string, unknown> };

const out = (status: number, body: Record<string, unknown>): Out => ({ status, body });
const blocked = (reason: string): Out => out(200, { ok: false, reason, message: BLOCK_MESSAGES[reason] });
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export type IncreaseDecision =
  | { kind: "blocked"; reason: string }
  | { kind: "immediate"; daysLeft: number; referenceDue: string | null; reason: string }
  | { kind: "charge"; value: number; daysLeft: number; dueDate: string; referenceDue: string };

/** Decisão do aumento (marca nova ou plano maior). decideProration é usado sem alteração. */
export function decideAgencyIncrease(args: {
  delta: number; nextDueDate: string | null; pending: ProrationPayment[]; overdue: ProrationPayment[]; today: Date;
}): IncreaseDecision {
  if (args.overdue.some((p) => String(p.status ?? "OVERDUE").toUpperCase() === "OVERDUE")) return { kind: "blocked", reason: "mensalidade_vencida" };
  const d = decideProration({ delta: args.delta, nextDueDate: args.nextDueDate, pendingPayments: args.pending, today: args.today, cycleDays: AGENCY_CYCLE_DAYS, maxDays: AGENCY_MAX_PRORATION_DAYS });
  if (d.reason === "no_next_due") return { kind: "blocked", reason: "no_next_due" };
  if (d.reason === "current_cycle_open" || d.reason === "below_minimum" || d.reason === "no_increase" || d.daysLeft < AGENCY_MIN_DAYS_LEFT) {
    return { kind: "immediate", daysLeft: d.daysLeft, referenceDue: d.referenceDue ?? null, reason: d.daysLeft < AGENCY_MIN_DAYS_LEFT ? "short_window" : d.reason };
  }
  const today = prorationDay(args.today)!;
  const ref = d.referenceDue as string;
  const a = addDays(today, UPGRADE_DUE_DAYS);
  const b = addDays(ref, -1);
  return { kind: "charge", value: d.proRataValue, daysLeft: d.daysLeft, dueDate: a < b ? a : b, referenceDue: ref };
}

const hasPending = (l: LinkRow, cutoffIso: string) =>
  !!l.upgrade_pendente_payment_id || (!!l.upgrade_pendente_em && Date.parse(l.upgrade_pendente_em) >= Date.parse(cutoffIso));

/** P131 — pró-rata sobre a foto de hoje (marcas com acesso no ciclo atual, planos atuais). */
export function increaseDelta(links: LinkRow[], brandId: string, plano: PlanoKey) {
  const accessNow = accessBrands(links);
  const accessBefore = quoteAgency(accessNow, AGENCY_CICLO);
  const accessNext = accessNow.some((b) => b.brand_id === brandId)
    ? accessNow.map((b) => b.brand_id === brandId ? { brand_id: brandId, plano } : b)
    : [...accessNow, { brand_id: brandId, plano }];
  const accessAfter = quoteAgency(accessNext, AGENCY_CICLO);
  const delta = Math.round((accessAfter.total - accessBefore.total) * 100) / 100;
  return { accessBefore, accessAfter, delta };
}

type IncreasePreview =
  | { kind: "charge"; value: number; daysLeft: number; referenceDue: string }
  | { kind: "immediate"; daysLeft: number; referenceDue: string | null };

/** P147 — leitura apenas; usa a mesma foto e decisão da cobrança real. */
async function previewIncrease(input: Input, deps: Deps, ctx: { sub: SubRow | null; links: LinkRow[] }): Promise<IncreasePreview | null> {
  const { sub, links } = ctx;
  const { brandId } = input;
  const plano = input.plano as PlanoKey | undefined;
  if (!plano || !PLANOS.includes(plano) || !deps.call || sub?.status !== "ativo" || !sub.asaas_subscription_id) return null;
  const t = links.find((l) => l.brand_id === brandId);
  if (!t) return null;
  const cutoffIso = new Date(deps.now().getTime() - UPGRADE_RESERVA_MS).toISOString();
  if (hasPending(t, cutoffIso) || links.some((l) => l.id !== t.id && hasPending(l, cutoffIso))) return null;
  const inSubscription = t.status === "ativo" && !!t.plano;
  if (inSubscription && (t.saida_agendada_em || t.plano_agendado || (PLAN_RANK[plano] ?? 0) <= (PLAN_RANK[t.plano ?? ""] ?? 0))) return null;
  const call = deps.call;
  const subId = sub.asaas_subscription_id;
  const cur = await call(`/subscriptions/${subId}`);
  if (!cur.ok) return null;
  const pending = await listProrationPayments(call, `/subscriptions/${subId}/payments?status=PENDING`);
  const overdue = await listProrationPayments(call, `/subscriptions/${subId}/payments?status=OVERDUE`);
  const { delta } = increaseDelta(links, brandId, plano);
  const decision = decideAgencyIncrease({ delta, nextDueDate: cur.json?.nextDueDate ?? null, pending, overdue, today: deps.now() });
  if (decision.kind === "charge") return { kind: "charge", value: decision.value, daysLeft: decision.daysLeft, referenceDue: decision.referenceDue };
  if (decision.kind === "immediate") return { kind: "immediate", daysLeft: decision.daysLeft, referenceDue: decision.referenceDue };
  return null;
}

export async function runAgencyAction(input: Input, deps: Deps): Promise<Out> {
  const { store } = deps;
  const { userId, action, brandId } = input;
  const plano = input.plano as PlanoKey | undefined;
  if (!["add_brand", "remove_brand", "quote", "change_brand_plan", "keep_brand", "cancel_pending"].includes(action)) return out(400, { error: "action inválida" });
  if (action !== "quote" && !/^[0-9a-f-]{36}$/i.test(brandId)) return out(400, { error: "brand_id inválido" });
  if ((action === "add_brand" || action === "change_brand_plan") && (!plano || !PLANOS.includes(plano))) return out(400, { error: "plano inválido" });

  if ((await store.accountType(userId)) !== "agency") return out(403, { error: "Conta não é de agência." });
  const sub = await store.subscription(userId);
  const links = await store.links(userId);
  const target = links.find((l) => l.brand_id === brandId);
  if (action !== "quote" && !target) return out(404, { error: "Marca não pertence à agência." });

  // Sai antes do trialBound: runTrialEdit trataria esta ação desconhecida como remoção.
  if (action === "cancel_pending") {
    const t = target!;
    const pid = t.upgrade_pendente_payment_id ?? null;
    if (!pid) return out(200, { ok: true, mode: "nothing_pending", brandId });
    if (!deps.call) return out(500, { error: deps.keyMissing ?? "Chave do Asaas não configurada." });
    let del: Awaited<ReturnType<AsaasCall>>;
    try {
      del = await deps.call(`/payments/${encodeURIComponent(pid)}`, { method: "DELETE" });
    } catch (error) {
      console.error("ALERTA agência: pedido não cancelado", JSON.stringify({ userId, brandId, linkId: t.id, paymentId: pid, error: String(error) }));
      return out(502, { error: MSG_CANCELAMENTO_NAO_FEITO });
    }
    if (!del.ok && del.status !== 404) {
      console.error("ALERTA agência: pedido não cancelado", JSON.stringify({ userId, brandId, linkId: t.id, paymentId: pid, status: del.status }));
      return out(502, { error: MSG_CANCELAMENTO_NAO_FEITO });
    }
    const cleared = await store.clearPending(t.id, pid);
    if (cleared.error) {
      console.error("ALERTA agência: cobrança cancelada mas pendência não limpa", JSON.stringify({ userId, brandId, linkId: t.id, paymentId: pid, error: cleared.error }));
      return out(500, { error: MSG_PEDIDO_NAO_REGISTRADO });
    }
    console.log("agency-manage-brand cancel_pending", JSON.stringify({ userId, brandId, paymentId: pid }));
    return out(200, { ok: true, mode: "cancelled", brandId });
  }

  const ciclo = AGENCY_CICLO;
  if (sub?.ciclo_contratado === "anual") {
    console.warn("agency-manage-brand: assinatura de agência com ciclo anual (inesperado, mantido)", JSON.stringify({ userId, assinaturaId: sub.id }));
  }
  const current = billingBrands(links);
  let next = current.filter((b) => b.brand_id !== brandId);
  if (action === "add_brand" || action === "change_brand_plan" || (action === "quote" && plano && PLANOS.includes(plano) && brandId)) {
    if (plano) next = [...next, { brand_id: brandId, plano }];
  }
  if (action === "keep_brand") {
    next = billingBrands(links.map((l) => l.brand_id === brandId
      ? { ...l, saida_agendada_em: null, plano_agendado: null, plano_agendado_em: null } : l));
  }
  const before = quoteAgency(current, ciclo);
  const after = quoteAgency(next, ciclo);
  // P100 — trial com cartão vinculado: escolhas em plano_pretendido, sem cobrança.
  const trialBound = sub?.status === "trial" && !!sub.asaas_subscription_id;
  if (trialBound) return await runTrialEdit(input, deps, sub as SubRow, links, target);
  if (action === "quote") {
    if (plano && PLANOS.includes(plano)) {
      let charge: IncreasePreview | null = null;
      try { charge = await previewIncrease(input, deps, { sub, links }); } catch { charge = null; }
      return out(200, { before, current: quoteAgency(accessBrands(links), ciclo), after, charge });
    }
    return out(200, { before, current: quoteAgency(accessBrands(links), ciclo), after });
  }

  if (sub && sub.status === "inadimplente" && sub.asaas_subscription_id) return blocked(action === "add_brand" || action === "change_brand_plan" ? "mensalidade_vencida" : "mensalidade_vencida_ajuste");
  if (!sub || sub.status !== "ativo" || !sub.asaas_subscription_id) {
    return out(409, { error: "sem_assinatura_ativa", message: "Ative a assinatura da agência para incluir marcas." });
  }
  if (!target) return out(404, { error: "Marca não pertence à agência." });
  const t = target;
  const inSubscription = t.status === "ativo" && !!t.plano;
  if (action === "add_brand" && inSubscription) return out(400, { error: "Marca já está na assinatura. Use a troca de plano." });
  if (action === "change_brand_plan") {
    if (!inSubscription) return out(400, { error: "Marca fora da assinatura. Use Incluir." });
    if (t.saida_agendada_em) return blocked("marca_saindo");
    if (t.plano_agendado) {
      if (plano === t.plano_agendado) return out(200, { ok: true, mode: "lowered_scheduled", already: true, brandId, plano: t.plano, planoAgendado: t.plano_agendado, efetivoEm: t.plano_agendado_em, after });
      return blocked("mudanca_agendada");
    }
    if (t.plano === plano) return out(400, { error: "A marca já está nesse plano." });
  }
  if (action === "remove_brand" && t.saida_agendada_em) return out(200, { ok: true, mode: "scheduled", already: true, saidaEm: t.saida_agendada_em, before, after });
  if (action === "keep_brand" && (!inSubscription || (!t.saida_agendada_em && !t.plano_agendado))) return out(400, { error: "Não há nada agendado para esta marca." });
  if (action === "remove_brand" && next.length === 0) {
    return out(400, { error: "A agência precisa manter ao menos 1 marca. Para encerrar, cancele a assinatura." });
  }
  if (!deps.call) return out(500, { error: deps.keyMissing ?? "Chave do Asaas não configurada." });
  const call = deps.call;
  const subId = sub.asaas_subscription_id;
  const description = `Ivero — Agência (${brandsLabel(next.length)})`;
  const nowMs = deps.now().getTime();
  const cutoffIso = new Date(nowMs - UPGRADE_RESERVA_MS).toISOString();

  const put = async () => {
    try {
      const r = await call(`/subscriptions/${subId}`, { method: "PUT", body: JSON.stringify({ value: after.total, updatePendingPayments: true, description }) });
      if (!r.ok) console.error("agency-manage-brand PUT error", r.status, r.text.slice(0, 400));
      return r.ok;
    } catch (e) { console.error("agency-manage-brand PUT erro", (e as Error).message); return false; }
  };
  const writeSubscription = async () => store.updateSubscription(sub.id, {
    plano: highestPlan(accessBrands(links.map((l) => l.brand_id !== brandId ? l : action === "remove_brand"
      ? { ...l, status: "removido" } : { ...l, plano: plano ?? l.plano, status: "ativo" })).map((b) => b.plano)),
    valor_consolidado: after.total, desconto_volume_pct: after.discountPct,
  });
  const failed = (r: Res) => !!r.error || r.rows === 0;
  const writeScheduledSubscription = () => store.updateSubscription(sub.id, {
    valor_consolidado: after.total, desconto_volume_pct: after.discountPct,
  });
  // Read the same monthly payment lists as increases; delta=1 only inspects the cycle.
  const paidCycle = async (cur: Record<string, any> | null): Promise<{ referenceDue: string | null; blocked?: string }> => {
    if (!inSubscription) return { referenceDue: null };
    try {
      const pending = await listProrationPayments(call, `/subscriptions/${subId}/payments?status=PENDING`);
      const overdue = await listProrationPayments(call, `/subscriptions/${subId}/payments?status=OVERDUE`);
      const d = decideProration({ delta: 1, nextDueDate: cur?.nextDueDate ?? null, pendingPayments: pending, today: deps.now(), cycleDays: AGENCY_CYCLE_DAYS });
      return { referenceDue: d.currentCycleUnpaid || overdue.some((p) => String(p.status ?? "OVERDUE").toUpperCase() === "OVERDUE") ? null : d.referenceDue };
    } catch { return { referenceDue: null, blocked: "pending_lookup_failed" }; }
  };

  if (action === "keep_brand") {
    if (!(await put())) return out(502, { error: MSG_ASSINATURA_NAO_ATUALIZADA });
    const l = await store.updateLink(t.id, { saida_agendada_em: null, plano_agendado: null, plano_agendado_em: null });
    const s = failed(l) ? l : await writeScheduledSubscription();
    if (failed(l) || failed(s)) return out(500, { error: MSG_PEDIDO_NAO_REGISTRADO });
    console.log("agency-manage-brand keep_brand", JSON.stringify({ userId, brandId, referenceDue: t.saida_agendada_em ?? t.plano_agendado_em, old: before.total, new: after.total }));
    return out(200, { ok: true, mode: "kept", brandId, after });
  }

  // ---------- remove_brand ----------
  if (action === "remove_brand") {
    const cur = await call(`/subscriptions/${subId}`);
    if (!cur.ok) return out(502, { error: "Não foi possível ler a assinatura no provedor de pagamentos." });
    const pid = t.upgrade_pendente_payment_id ?? null;
    if (pid) {
      let gone = false;
      try { const del = await call(`/payments/${encodeURIComponent(pid)}`, { method: "DELETE" }); gone = del.ok || del.status === 404; }
      catch { gone = false; }
      if (!gone) return out(502, { error: MSG_ASSINATURA_NAO_ATUALIZADA });
    }
    if (pid || t.upgrade_pendente_em) {
      const c = await store.clearPending(t.id, pid);
      if (c.error) return out(500, { error: MSG_PEDIDO_NAO_REGISTRADO });
    }
    const cycle = await paidCycle(cur.json);
    if (cycle.blocked) return blocked(cycle.blocked);
    if (!(await put())) return out(502, { error: MSG_ASSINATURA_NAO_ATUALIZADA });
    const l = await store.updateLink(t.id, cycle.referenceDue
      ? { saida_agendada_em: cycle.referenceDue, plano_agendado: null, plano_agendado_em: null }
      : { status: "removido" });
    const s = failed(l) ? l : cycle.referenceDue ? await writeScheduledSubscription() : await writeSubscription();
    if (failed(l) || failed(s)) {
      console.error("ALERTA agência: marca não gravada após PUT", JSON.stringify({ userId, brandId, linkId: t.id, assinaturaId: sub.id, error: l.error ?? s.error ?? "0 linhas" }));
      return out(500, { error: "Não foi possível concluir a remoção. Já fomos avisados." });
    }
    console.log("agency-manage-brand remove_brand", userId, brandId, "old:", cur.json?.value, "new:", after.total);
    if (cycle.referenceDue) {
      console.log("agency-manage-brand scheduled", JSON.stringify({ userId, brandId, referenceDue: cycle.referenceDue, old: before.total, new: after.total }));
      return out(200, { ok: true, mode: "scheduled", saidaEm: cycle.referenceDue, before, after, proRata: null });
    }
    return out(200, { ok: true, before, after, proRata: null });
  }

  // Pedido em aberto desta marca bloqueia qualquer mudança nela.
  if (hasPending(t, cutoffIso)) return blocked("pedido_em_andamento");

  // Libera a marca já (sem cobrança): PUT primeiro, depois o banco.
  const applyNow = async (mode: "included_now" | "lowered", nextDueDate: string | null): Promise<Out> => {
    if (!(await put())) return out(502, { error: MSG_ASSINATURA_NAO_ATUALIZADA });
    const l = await store.updateLink(t.id, { plano, plano_pretendido: null, status: "ativo" });
    const s = failed(l) ? l : await writeSubscription();
    if (failed(l) || failed(s)) {
      console.error("ALERTA agência: marca não gravada após PUT", JSON.stringify({ userId, brandId, linkId: t.id, assinaturaId: sub.id, plano, total: after.total, error: l.error ?? s.error ?? "0 linhas" }));
      return out(500, { error: "Não foi possível concluir agora. Já fomos avisados." });
    }
    return out(200, { ok: true, mode, brandId, plano, nextDueDate, after });
  };

  // ---------- change_brand_plan para plano menor: sem crédito nem cobrança ----------
  if (action === "change_brand_plan" && (PLAN_RANK[plano ?? ""] ?? 0) < (PLAN_RANK[t.plano ?? ""] ?? 0)) {
    const cur = await call(`/subscriptions/${subId}`);
    if (!cur.ok) return blocked("pending_lookup_failed");
    const cycle = await paidCycle(cur.json);
    if (cycle.blocked) return blocked(cycle.blocked);
    if (cycle.referenceDue) {
      if (!(await put())) return out(502, { error: MSG_ASSINATURA_NAO_ATUALIZADA });
      const l = await store.updateLink(t.id, { plano_agendado: plano, plano_agendado_em: cycle.referenceDue });
      const s = failed(l) ? l : await writeScheduledSubscription();
      if (failed(l) || failed(s)) return out(500, { error: MSG_PEDIDO_NAO_REGISTRADO });
      console.log("agency-manage-brand lowered_scheduled", JSON.stringify({ userId, brandId, referenceDue: cycle.referenceDue, old: before.total, new: after.total }));
      return out(200, { ok: true, mode: "lowered_scheduled", brandId, plano: t.plano, planoAgendado: plano, efetivoEm: cycle.referenceDue, after });
    }
    return applyNow("lowered", null);
  }

  // ---------- aumento (add_brand ou plano maior) ----------
  const st = await store.clearStale(userId, cutoffIso);
  if (st.error) console.error("agency-manage-brand: limpeza de reservas vencidas falhou", userId, st.error);
  if (links.some((l) => l.id !== t.id && hasPending(l, cutoffIso))) return blocked("pedido_em_andamento");

  const cur = await call(`/subscriptions/${subId}`);
  if (!cur.ok) return blocked("pending_lookup_failed");
  const nextDue: string | null = cur.json?.nextDueDate ?? null;
  const customerId: string | null = cur.json?.customer ?? sub.asaas_customer_id ?? null;
  let pending: ProrationPayment[] = [];
  let overdue: ProrationPayment[] = [];
  try {
    pending = await listProrationPayments(call, `/subscriptions/${subId}/payments?status=PENDING`);
    overdue = await listProrationPayments(call, `/subscriptions/${subId}/payments?status=OVERDUE`);
  } catch { return blocked("pending_lookup_failed"); }
  // P131 — pró-rata sobre a foto de hoje (marcas com acesso no ciclo atual, planos atuais).
  const { accessBefore, accessAfter, delta } = increaseDelta(links, brandId, plano as PlanoKey);
  const decision = decideAgencyIncrease({ delta, nextDueDate: nextDue, pending, overdue, today: deps.now() });
  console.log("agency proration diagnostic:", JSON.stringify({ action, userId, brandId, before: before.total, after: after.total, accessBefore: accessBefore.total, accessAfter: accessAfter.total, delta, nextDue, cycleDays: AGENCY_CYCLE_DAYS, ciclo, decision }));
  if (decision.kind === "blocked") return blocked(decision.reason);
  if (!customerId) return blocked("missing_customer");
  if (decision.kind === "immediate") return applyNow("included_now", decision.referenceDue ?? nextDue);

  // Fluxo pago: reserva → cobrança → pendência. Nada mais muda até o pagamento.
  const reservedAt = new Date(nowMs).toISOString();
  const r = await store.reserve(t.id, plano!, reservedAt, cutoffIso);
  if (r.conflict || r.rows === 0) return blocked("pedido_em_andamento");
  if (r.error) return out(500, { error: MSG_PEDIDO_NAO_REGISTRADO });
  const release = async () => {
    const rel = await store.release(t.id, reservedAt);
    if (rel.error) console.error("agency-manage-brand: erro ao liberar reserva", t.id, rel.error);
  };
  const externalReference = `prorata:${sub.id}:agency:${brandId}:${Math.floor(nowMs / 1000)}`;
  const isRaise = action === "change_brand_plan";
  let charge: Awaited<ReturnType<AsaasCall>> | null = null;
  try {
    charge = await call(`/payments`, {
      method: "POST",
      body: JSON.stringify({
        customer: customerId,
        billingType: "CREDIT_CARD",
        value: decision.value,
        dueDate: decision.dueDate,
        description: isRaise
          ? `Ivero — plano maior para marca da agência (${decision.daysLeft} dia(s) restantes do ciclo)`
          : t.status === "removido"
          ? `Ivero — marca reativada na agência (${decision.daysLeft} dia(s) restantes do ciclo)`
          : `Ivero — marca adicionada à agência (${decision.daysLeft} dia(s) restantes do ciclo)`,
        externalReference,
      }),
    });
  } catch { charge = null; }
  const chargeId = charge?.ok ? String(charge.json?.id ?? "") : "";
  if (!charge || !charge.ok || !chargeId) {
    console.error("agency-manage-brand: cobrança não criada, nada alterado", t.id, charge?.status ?? "network", charge?.text?.slice(0, 400) ?? "");
    await release();
    return out(502, { error: MSG_COBRANCA_NAO_GERADA });
  }
  const invoiceUrl: string | null = charge.json?.invoiceUrl ?? charge.json?.bankSlipUrl ?? null;
  const saved = await store.savePending(t.id, reservedAt, {
    upgrade_pendente_plano: plano, upgrade_pendente_diferenca: decision.value,
    upgrade_pendente_payment_id: chargeId, upgrade_pendente_invoice_url: invoiceUrl, upgrade_pendente_em: reservedAt,
  });
  if (failed(saved)) {
    try {
      const del = await call(`/payments/${encodeURIComponent(chargeId)}`, { method: "DELETE" });
      if (!del.ok && del.status !== 404) console.error("ALERTA agência: cobrança órfã não removida", JSON.stringify({ userId, brandId, chargeId, status: del.status }));
    } catch (e) {
      console.error("ALERTA agência: cobrança órfã não removida", JSON.stringify({ userId, brandId, chargeId, error: (e as Error).message }));
    }
    await release();
    return out(500, { error: MSG_PEDIDO_NAO_REGISTRADO });
  }
  return out(200, { ok: true, mode: "pending_payment", brandId, planoPendente: plano, diferenca: decision.value, dueDate: decision.dueDate, invoiceUrl });
}

export { MSG_PEDIDO_EM_ANDAMENTO };

/** Marcas na cobrança do trial: plano ?? plano_pretendido (link sem nenhum fica fora). */
function trialList(links: LinkRow[]): { brand_id: string; plano: PlanoKey }[] {
  return links.filter((l) => l.status === "ativo" && (l.plano ?? l.plano_pretendido))
    .map((l) => ({ brand_id: l.brand_id, plano: (l.plano ?? l.plano_pretendido) as PlanoKey }));
}
export const TRIAL_EDIT_MIN_MS = 24 * 60 * 60 * 1000;

/** P100 — agência em trial COM assinatura no Asaas: incluir, remover e trocar plano sem cobrança. */
async function runTrialEdit(input: Input, deps: Deps, sub: SubRow, links: LinkRow[], target: LinkRow | undefined): Promise<Out> {
  const { userId, action, brandId } = input;
  const plano = input.plano as PlanoKey | undefined;
  const current = trialList(links);
  const inQuote = current.some((b) => b.brand_id === brandId);
  let next = current.filter((b) => b.brand_id !== brandId);
  if ((action === "add_brand" || action === "change_brand_plan" || action === "quote") && plano && PLANOS.includes(plano)) {
    next = [...next, { brand_id: brandId, plano }];
  } else if (action === "quote" || action === "keep_brand") {
    next = current;
  }
  const before = quoteAgency(current, AGENCY_CICLO);
  const after = quoteAgency(next, AGENCY_CICLO);
  if (action === "quote") return out(200, { before, after });

  const endMs = sub.trial_ends_at ? Date.parse(sub.trial_ends_at) : NaN;
  if (!Number.isFinite(endMs) || endMs - deps.now().getTime() < TRIAL_EDIT_MIN_MS) return blocked("trial_edicao_encerrada");
  if (action === "keep_brand") return out(400, { error: "Não há nada agendado para esta marca." });
  if (!target) return out(404, { error: "Marca não pertence à agência." });
  const t = target;
  const choiceNow = t.plano ?? t.plano_pretendido ?? null;

  let patch: Record<string, unknown>;
  if (action === "add_brand") {
    if (t.status !== "ativo") return out(404, { error: "Marca não pertence à agência." });
    if (inQuote) return out(400, { error: "Marca já está na assinatura. Use a troca de plano." });
    patch = { plano_pretendido: plano };
  } else if (action === "change_brand_plan") {
    if (!inQuote) return out(400, { error: "Marca fora da assinatura. Use Incluir." });
    if (choiceNow === plano) return out(400, { error: "A marca já está nesse plano." });
    patch = { plano_pretendido: plano };
  } else {
    if (t.status !== "ativo") return out(404, { error: "Marca não pertence à agência." });
    if (inQuote && next.length === 0) {
      return out(400, { error: "A agência precisa manter ao menos 1 marca. Para encerrar, cancele a assinatura." });
    }
    patch = inQuote ? { status: "removido", plano_pretendido: null } : { status: "removido" };
  }

  const changed = after.total !== before.total || next.length !== current.length;
  if (changed && !deps.call) return out(500, { error: deps.keyMissing ?? "Chave do Asaas não configurada." });
  const subId = sub.asaas_subscription_id;
  const trialPut = async (value: number, n: number) => {
    try {
      const r = await deps.call!(`/subscriptions/${subId}`, { method: "PUT", body: JSON.stringify({ value, updatePendingPayments: true, description: `Ivero — Agência (${brandsLabel(n)})` }) });
      if (!r.ok) console.error("agency-manage-brand trial PUT error", r.status, r.text.slice(0, 400));
      return r.ok;
    } catch (e) { console.error("agency-manage-brand trial PUT erro", (e as Error).message); return false; }
  };
  if (changed && !(await trialPut(after.total, next.length))) return out(502, { error: MSG_ASSINATURA_NAO_ATUALIZADA });

  const l = await deps.store.updateLink(t.id, patch);
  if (l.error || l.rows === 0) {
    const reverted = changed ? await trialPut(before.total, current.length) : null;
    console.error("ALERTA agência: marca não gravada após PUT (trial)", JSON.stringify({ userId, brandId, linkId: t.id, assinaturaId: sub.id, old: before.total, new: after.total, reverted, error: l.error ?? "0 linhas" }));
    return out(500, { error: "Não foi possível concluir agora. Já fomos avisados." });
  }
  console.log("agency-manage-brand trial_edit", JSON.stringify({ userId, brandId, action, old: before.total, new: after.total, put: changed }));
  return out(200, { ok: true, mode: "trial_edit", brandId, plano: action === "remove_brand" ? null : plano, before, after });
}

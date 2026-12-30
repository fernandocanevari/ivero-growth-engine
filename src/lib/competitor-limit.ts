import type { PlanoTier } from "@/lib/access-control";
import { tierLabel } from "@/lib/access-control";

export const COMPETITOR_LIMITS: Record<PlanoTier, number | null> = {
  presenca: 5,
  influencia: 10,
  autoridade: null,
};

export function competitorPlanFor(plano: string | null | undefined, planoPretendido: string | null | undefined, isTrial?: boolean): string | null {
  if (plano === "presenca" || plano === "influencia" || plano === "autoridade") return plano;
  if (isTrial === true && (planoPretendido === "presenca" || planoPretendido === "influencia" || planoPretendido === "autoridade")) return planoPretendido;
  return null;
}

export function competitorLimitFor(plano: string | null | undefined, isAdmin = false): number | null {
  if (isAdmin) return null;
  if (plano === "presenca" || plano === "influencia" || plano === "autoridade") return COMPETITOR_LIMITS[plano];
  return COMPETITOR_LIMITS.presenca;
}

export function competitorLimitState(count: number, limit: number | null): "free" | "at-limit" | "over-limit" {
  if (limit === null || count < limit) return "free";
  return count === limit ? "at-limit" : "over-limit";
}

export function competitorCounter(count: number, limit: number | null): string {
  if (limit !== null) return `${count} de ${limit} concorrentes`;
  return count === 1 ? "1 concorrente cadastrado" : `${count} concorrentes cadastrados`;
}

export function competitorAtLimitMessage(plano: string | null | undefined): string {
  const tier: PlanoTier = plano === "influencia" ? "influencia" : "presenca";
  const next: PlanoTier = tier === "presenca" ? "influencia" : "autoridade";
  const ending = COMPETITOR_LIMITS[next] === null ? "não tem limite." : `permite até ${COMPETITOR_LIMITS[next]}.`;
  return `Você chegou ao limite de ${COMPETITOR_LIMITS[tier]} concorrentes do plano ${tierLabel(tier)}. O plano ${tierLabel(next)} ${ending}`;
}

export function competitorOverLimitMessage(count: number, limit: number): string {
  return `Você tem ${count} concorrentes e o seu plano permite ${limit}. Os atuais continuam sendo acompanhados; para incluir outro, remova algum ou mude de plano.`;
}

export const ONBOARDING_COMPETITOR_LIMIT = 5;

export function competitorOnboardingMessage(): string {
  return `Para começar, até ${ONBOARDING_COMPETITOR_LIMIT} concorrentes. Depois você pode ajustar isso nas configurações.`;
}
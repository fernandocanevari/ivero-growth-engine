import type { PlanoKey } from "./pricing.ts";

export type Link = {
  brand_id: string;
  plano: string | null;
  status: string;
  saida_agendada_em?: string | null;
  plano_agendado?: string | null;
  plano_agendado_em?: string | null;
};

/** Next charge: omit departing brands and use scheduled plans. */
export function billingBrands(links: Link[]): { brand_id: string; plano: PlanoKey }[] {
  return links.filter((l) => l.status === "ativo" && l.plano && !l.saida_agendada_em)
    .map((l) => ({ brand_id: l.brand_id, plano: (l.plano_agendado ?? l.plano) as PlanoKey }));
}

/** Paid access: retain current plans regardless of schedules. */
export function accessBrands(links: Link[]): { brand_id: string; plano: PlanoKey }[] {
  return links.filter((l) => l.status === "ativo" && l.plano)
    .map((l) => ({ brand_id: l.brand_id, plano: l.plano as PlanoKey }));
}
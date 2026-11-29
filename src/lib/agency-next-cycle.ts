import { quoteAgency } from "@/lib/agency-pricing";
import type { PlanoSugerido } from "@/lib/pricing-rules";

/** P83: o que a agência paga no PRÓXIMO ciclo quando há saída/downgrade agendado (datas "YYYY-MM-DD", comparadas como string). */
export function nextCycleSummary(
  brands: { plano: string | null; saidaAgendadaEm?: string | null; planoAgendado?: string | null; planoAgendadoEm?: string | null }[],
): { date: string; valor: number; brandsCount: number } | null {
  if (!brands.some((b) => b.saidaAgendadaEm || b.planoAgendado)) return null;
  const next = brands.filter((b) => !b.saidaAgendadaEm);
  if (next.length === 0) return null;
  const dates = brands.flatMap((b) => [b.saidaAgendadaEm, b.planoAgendadoEm]).filter((d): d is string => !!d).sort();
  if (dates.length === 0) return null;
  const valor = quoteAgency(next.map((b) => (b.planoAgendado ?? b.plano) as PlanoSugerido), "mensal").total;
  return { date: dates[0], valor, brandsCount: next.length };
}

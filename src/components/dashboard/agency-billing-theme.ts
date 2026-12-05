/**
 * P74 — tons visuais da tela de faturamento da agência. Strings literais
 * completas para o Tailwind detectar. Só apresentação; nenhuma lógica.
 * O app não usa modo escuro nos componentes de dashboard: só tons claros.
 */
export const AGENCY_TONES = {
  purple: {
    chip: "bg-[#EEEDFE] text-[#534AB7]",
    line: "bg-[#CECBF6]",
    solid: "bg-[#534AB7] text-white hover:bg-[#3C3489]",
    accent: "border-t-4 border-t-[#534AB7]",
    strong: "text-[#3C3489]",
  },
  pink: {
    chip: "bg-[#FBEAF0] text-[#993556]",
    line: "bg-[#F4C0D1]",
    solid: "bg-[#D4537E] text-white hover:bg-[#993556]",
    accent: "border-t-4 border-t-[#D4537E]",
  },
  teal: {
    chip: "bg-[#E1F5EE] text-[#0F6E56]",
    line: "bg-[#9FE1CB]",
    solid: "bg-[#0F6E56] text-white hover:bg-[#0B5442]",
    accent: "border-t-4 border-t-[#0F6E56]",
  },
  blue: {
    chip: "bg-[#E6F1FB] text-[#185FA5]",
    line: "bg-[#B5D4F4]",
    solid: "bg-[#185FA5] text-white hover:bg-[#124A80]",
    accent: "border-t-4 border-t-[#185FA5]",
  },
} as const;

export type AgencyTone = keyof typeof AGENCY_TONES;

export const SUMMARY_ACCENT = "border-t-4 border-t-[#7F77DD]";

const PILL_BASE = "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium";
export const STATUS_PILL = {
  green: `${PILL_BASE} bg-[#EAF3DE] text-[#27500A]`,
  amber: `${PILL_BASE} bg-[#FAEEDA] text-[#633806]`,
  softRed: `${PILL_BASE} bg-[#F7C1C1] text-[#791F1F]`,
  neutral: `${PILL_BASE} bg-muted text-muted-foreground`,
} as const;

const PAID = ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"];
/** Tom da pílula de status de fatura do histórico. */
export function invoicePillClass(status: string): string {
  if (PAID.includes(status)) return STATUS_PILL.green;
  if (status === "PENDING") return STATUS_PILL.amber;
  if (status === "OVERDUE") return STATUS_PILL.softRed;
  return STATUS_PILL.neutral;
}

const PARTICLES = ["de", "da", "do", "das", "dos", "di", "e", "del", "la", "le"];
export function brandInitials(name: string | null | undefined): string {
  const all = (name ?? "").trim().split(/\s+/).filter(Boolean);
  // Partículas são puladas quando sobram 2+ outras palavras: "Bacio di Latte" -> "BL".
  const main = all.filter((w) => !PARTICLES.includes(w.toLowerCase()));
  const words = main.length >= 2 ? main : all;
  if (words.length === 0) return "?";
  const s = words.length >= 2 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
  return s.toUpperCase();
}

/** P75 — tom do bloco Score nos cards de marca. Só apresentação. */
export type ScoreTone = { bg: string; label: string; value: string };
export const NEUTRAL_TILE: ScoreTone = { bg: "bg-[#F1EFE8]", label: "text-[#5F5E5A]", value: "text-[#444441]" };
export function scoreTone(score: number | null | undefined): ScoreTone {
  if (typeof score !== "number" || !Number.isFinite(score)) return NEUTRAL_TILE;
  if (score >= 70) return { bg: "bg-[#EAF3DE]", label: "text-[#3B6D11]", value: "text-[#27500A]" };
  if (score >= 50) return { bg: "bg-[#FAEEDA]", label: "text-[#854F0B]", value: "text-[#633806]" };
  return { bg: "bg-[#FCEBEB]", label: "text-[#A32D2D]", value: "text-[#791F1F]" };
}

/** P76 — pílulas da tela individual (Próxima cobrança e Histórico). Só apresentação. */
export const BILLING_PILL = {
  green: `${PILL_BASE} bg-[#EAF3DE] text-[#27500A]`,
  amber: `${PILL_BASE} bg-[#FAEEDA] text-[#633806]`,
  red: `${PILL_BASE} bg-[#F7C1C1] text-[#791F1F]`,
  neutral: `${PILL_BASE} bg-[#F1EFE8] text-[#444441]`,
  teal: `${PILL_BASE} bg-[#E1F5EE] text-[#085041]`,
} as const;
export function billingStatusPillClass(status: string | null | undefined): string {
  if (status && PAID.includes(status)) return BILLING_PILL.green;
  if (status === "PENDING") return BILLING_PILL.amber;
  if (status === "OVERDUE") return BILLING_PILL.red;
  return BILLING_PILL.neutral;
}

/** P79 — agendamentos (saída / plano menor) e reativação. Só apresentação. */
export const SCHEDULE_PILL = {
  leaving: `${PILL_BASE} bg-[#FAEEDA] text-[#633806]`,
  lower: `${PILL_BASE} bg-[#E6F1FB] text-[#0C447C]`,
} as const;
export const KEEP_BUTTON = "border-[#534AB7] bg-[#534AB7] text-white hover:bg-[#3C3489] hover:text-white";
export const OPEN_BRAND_BUTTON = "border-[#AFA9EC] bg-[#EEEDFE] font-semibold text-[#3C3489] hover:bg-[#CECBF6] hover:text-[#3C3489]";
export const REACTIVATE_BUTTON = "bg-[#534AB7] text-white hover:bg-[#3C3489]";
export const REMOVED_AVATAR = "bg-[#F1EFE8] text-[#444441]";
/** "2026-12-20" → "20/12" (ou "20/12/2026" com withYear). Só divide a string: sem fuso. "" se inválida. */
export function formatDdMm(date: string | null | undefined, withYear = false): string {
  const m = typeof date === "string" ? /^(\d{4})-(\d{2})-(\d{2})/.exec(date) : null;
  if (!m) return "";
  const [, y, mo, d] = m;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return "";
  return withYear ? `${d}/${mo}/${y}` : `${d}/${mo}`;
}

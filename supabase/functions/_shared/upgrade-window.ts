// Janela do pedido de upgrade pago (individual e agência). Movido de
// manage-subscription/index.ts sem mudar valores.
/** Reserva sem cobrança gravada vale por 60s (duplo clique / pedidos simultâneos). */
export const UPGRADE_RESERVA_MS = 60_000;
/** Prazo da cobrança da diferença: hoje + 3 dias (calendário de Brasília). */
export const UPGRADE_DUE_DAYS = 3;

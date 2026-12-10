// P69 — textos ao cliente do agency-manage-brand (testes travam o texto exato).
export const MSG_MENSALIDADE_VENCIDA = "Há uma mensalidade vencida. Assim que ela for paga, você poderá incluir a marca.";
export const MSG_MENSALIDADE_VENCIDA_AJUSTE = "Há uma mensalidade vencida. Assim que ela for paga, você poderá fazer ajustes nas marcas.";
export const MSG_NAO_CALCULADO = "Não conseguimos calcular a cobrança agora. Tente de novo em instantes.";
export const MSG_PEDIDO_EM_ANDAMENTO = "Já existe uma marca aguardando pagamento. Pague a cobrança em aberto ou aguarde ela vencer para incluir outra.";
export const MSG_COBRANCA_NAO_GERADA = "Não foi possível gerar a cobrança agora. Nada foi alterado. Tente de novo em instantes.";
export const MSG_PEDIDO_NAO_REGISTRADO = "Não foi possível registrar o pedido. Nada foi alterado. Tente de novo em instantes.";
export const MSG_ASSINATURA_NAO_ATUALIZADA = "Não foi possível atualizar a assinatura agora. Nada foi alterado. Tente de novo em instantes.";
export const MSG_CANCELAMENTO_NAO_FEITO = "Não conseguimos cancelar o pedido agora. Se você já pagou, aguarde a confirmação, que aparece aqui em instantes. Nada foi alterado.";

export const BLOCK_MESSAGES: Record<string, string> = {
  marca_saindo: "Esta marca já está marcada para sair no fim do ciclo. Se quiser ficar com ela, use “Manter marca”.",
  mudanca_agendada: "Esta marca já tem uma mudança de plano marcada para o fim do ciclo. Use “Manter marca” para desfazê-la e depois escolha o novo plano.",
  mensalidade_vencida: MSG_MENSALIDADE_VENCIDA,
  mensalidade_vencida_ajuste: MSG_MENSALIDADE_VENCIDA_AJUSTE,
  no_next_due: MSG_NAO_CALCULADO,
  pending_lookup_failed: MSG_NAO_CALCULADO,
  missing_customer: MSG_NAO_CALCULADO,
  pedido_em_andamento: MSG_PEDIDO_EM_ANDAMENTO,
  trial_edicao_encerrada: "Seu teste termina em menos de 24 horas, então as mudanças ficam travadas até a primeira cobrança. Depois dela, é só voltar aqui e ajustar.",
};

---
name: Diagnostic model test cleanup
description: Temporary admin-only harness for the P177-b Diagnóstico model decision.
type: feature
---

# Teste temporário do Diagnóstico

- Finalidade: comparar `gpt-4o-mini` e `gpt-6-luna` no pedido exato do Diagnóstico, sem alterar o fluxo de clientes.
- **Temporary, delete after the P177-b decision**: remover a edge function `diagnostic-model-test`, a página `AdminTesteDiagnosticoPage`, a rota e o item do menu admin, seus testes e a tabela privada `diagnostic_model_test_runs` quando o proprietário autorizar a limpeza.
- Proteção: sessão validada no servidor, `has_role(..., 'admin')`, marca fixa em allow-list, página e menu somente para administradores, resultados privados com leitura admin e escrita apenas pela service role.
- Limite: até US$ 0,10 por dia de São Paulo, verificado no servidor antes de cada chamada com o custo máximo possível; chamadas restantes são marcadas `skipped_cap`.
- Nenhuma chamada real é feita pelos testes automatizados; somente o botão confirmado pelo proprietário inicia a comparação.

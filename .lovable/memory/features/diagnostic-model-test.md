---
name: Diagnostic model test cleanup
description: Temporary admin-only harness for the P177-b Diagnóstico model decision.
type: feature
---

# Teste temporário do Diagnóstico

- Finalidade: comparar `gpt-4o-mini` e `gpt-6-luna` avaliando o mesmo texto lido dos sites fixos Uniodonto e Sadia, sem alterar o fluxo de clientes.
- **Temporary, delete after the P177-b decision**: remover a edge function `diagnostic-model-test`, a página `AdminTesteDiagnosticoPage`, a rota e o item do menu admin, seus testes e a tabela privada `diagnostic_model_test_runs` quando o proprietário autorizar a limpeza.
- Proteção: sessão validada no servidor, `has_role(..., 'admin')`, duas chaves de site fixas em allow-list, página e menu somente para administradores, resultados privados com leitura admin e escrita apenas pela service role.
- Limite: até US$ 0,10 por dia de São Paulo, verificado no servidor antes de cada chamada com a estimativa de entrada ceil(caracteres das duas mensagens / 3) e saída máxima de cada modelo; chamadas restantes são marcadas `skipped_cap`.
- Nenhuma chamada real é feita pelos testes automatizados; somente o botão confirmado pelo proprietário inicia a comparação.

- P186-b1: substitui o teste por nome; lê uma vez por site via `site-reader` (home-first-v1, memória de 24 h), sem avaliação quando a leitura não é ok. O prompt candidato existe somente neste teste. Onboarding e Diagnóstico de clientes ficam intactos.
- Confirmação explícita: até 12 chamadas OpenAI sequenciais e até 6 páginas Firecrawl; falha de um site não impede o outro.

---
name: Collection foundation
description: Regras da coleta recorrente de respostas neutras das IAs por marca.
type: feature
---

A coleta (item 64) usa cinco perguntas neutras de nicho por marca, confirmadas uma vez e bloqueadas para edição por 100 dias, com três repetições por pergunta e uma leitura por marca a cada 20 dias. As perguntas e os prompts da coleta nunca devem conter o nome da marca.

Os motores seguem o plano: Presença usa ChatGPT e Google AI; Influência e Autoridade usam ChatGPT, Google AI e Claude. A busca web fica ligada para todos os motores quando a execução for implementada.

A fundação P188 é somente de banco: não chama provedores, não cria telas e não reutiliza as tabelas da Vitrine. Os limites de custo diário e mensal começam sem valor e bloqueiam reservas até o fundador configurá-los.

Risco aceito no P189-b: se o banco falhar ao salvar uma resposta depois de a IA já responder, a próxima tentativa chama e paga novamente essa célula. Por enquanto, esse risco é aceito e limitado pelos tetos de custo.

P190 — Perguntas da coleta: cinco perguntas neutras, sem marca ou domínio, confirmadas juntas e bloqueadas por 100 dias. Depois do prazo, a coleta continua com as mesmas perguntas até uma nova confirmação; a troca desativa as cinco anteriores sem apagá-las e inicia outro prazo de 100 dias. Sugestões têm reserva atômica por marca: três tentativas nas últimas 24 horas, uma geração por vez, reserva de dez minutos; ready e failed contam, released não conta. A fonte cadastro só vale para site insufficient, inaccessible, invalid_url, ausência de site ou menos de 100 palavras, sempre com aviso para conferir. Site busy libera a reserva sem chamar o modelo. Chave indisponível também libera a reserva sem consumir tentativa.

A janela de ajuste vale só para o primeiro conjunto, enquanto a marca nunca teve nenhuma leitura; qualquer leitura fecha essa janela definitivamente.
Cada ajuste reinicia os 100 dias; uma primeira leitura tardia pode deixar espaço para menos de cinco leituras nos primeiros 100 dias.

A tela de perguntas usa somente as ações status, suggest e confirm; as mensagens de plano e andamento têm as duas substituições aprovadas só na tela.
Sugestões só são pedidas por clique; continuar com as mesmas apenas oculta o aviso por sete dias neste navegador, sem gravar no servidor.
A tela das cinco perguntas usa PanelCard, com o card principal roxo e o card secundário Andamento em rosa.
P191-a — `brand_in_text` registra o nome normalizado como palavra/frase inteira; `domain_in_text` registra o host no texto; `domain_in_sources` registra o host entre as fontes, incluindo subdomínios.
`cited_in_text` é nome ou host no texto; `used_as_source` é somente o host nas fontes; a análise só roda para respostas de leituras finished (completed, partial ou failed).
`collection_analysis_version()` permite reprocessar respostas sem apagar o histórico quando a versão muda.
Ainda não há aliases: apelidos podem subcontar; qualquer nome isolado, com uma ou várias palavras, pode supercontar no P191-a. cited/cited_pending não exibem menções ambíguas sem confirmação.

P191-b — A interpretação só conserva nomes e trechos verificados no texto; não confia na resposta do modelo.
Custos de interpretação e orçamento reservado por interpretações em andamento entram nos mesmos tetos diário e mensal.
Respostas com duas tentativas falhas deixam de ser tentadas; collection_answer_results é a fonte única para os menus.
A agenda existente de análise mantém cinco minutos e só acorda o intérprete quando há trabalho elegível, sem nova agenda.

P191-c — O gate de interpretação executado pelo pg_cron resolve o plano com collection_owner_plan, somente service_role, pois resolve_simulation_plan exige identidade do chamador; a função original, as cotas e os quatro agendamentos permanecem inalterados.
P191-d — A interpretação aceita JSON puro, em bloco markdown ou com texto curto ao redor, sem alterar a verificação; max_tokens vira truncated e falhas de texto registram somente metadados e trechos limitados.
P191-e — A decodificação tolera campos extras e corta citações longas, sem promover campos fora do lugar; a verificação literal permanece inalterada e invalid_shape registra até cinco issues.
P191-f — A interpretação registra descartes com motivos limitados no log e exclui sub-nomes que contenham a marca como palavras inteiras (marca normalizada com 4+ caracteres), preservando concorrentes registrados e todas as verificações literais; resultados já gravados não são retroativos.
P191-g — A interpretação confirmada grava brand_position (1 + empresas verificadas mencionadas antes da marca; NULL sem confirmação ou offset) e a view collection_answer_results o expõe como última coluna; posições das demais empresas, histórico e versões permanecem inalterados.
P191-h — O prompt da interpretação orienta excluir órgãos públicos, conselhos, reguladores, buscadores e sites de avaliação/reclamação da lista companies, preservando lojas, marketplaces e marcas; a verificação não filtra esses tipos e linhas já gravadas permanecem na versão 1.
P191-i — A decodificação aceita `companies` ausente quando outro campo conhecido está presente, tratando como lista vazia sem descartes; `companies` nulo ou de outro tipo e objetos sem campos conhecidos continuam `invalid_shape`. A verificação, o prompt, as versões e as linhas bloqueadas permanecem inalterados.
P192 — As cinco sugestões devem pedir recomendações que levem as IAs a citar empresas; pelo menos três focam a primeira atividade do setor. O texto do site é limpo antes do prompt, cujo limite passou a 9.000 caracteres; validação, parsing e custos permanecem inalterados.
P194 — Monitoramento mostra somente resultados da última verificação completed/partial via collection_answer_results, com filtro por IA, respostas pendentes fora do percentual e posição média só quando citada; tendência apenas informativa, sem link ou nova execução.

P199 — Evolução compara somente verificações concluídas, com percentuais sobre respostas resolvidas e diferenças em pontos percentuais arredondados; perguntas diferentes impedem comparação direta, sem novas execuções ou gravações.
P204 — Dominância por Modelo lê só a última verificação completed/partial: percentual da marca igual ao Monitoramento, empresas citadas agrupadas por nome (variações e sufixos), reguladores e buscadores fora, concorrentes cadastrados atuais sempre visíveis; sem gravações nem novas execuções.
P205 — PositionBanner substitui o pequeno chip de posição dos cards de Dominância por um banner colorido, com tom por tipo de posição; troféu somente para liderança clara.
P206 — Dominância mostra ranking real com posições empatadas, seis linhas por IA e marca em caixa no seu lugar (acrescentada se fora do topo), restante por botão; cadastrados sem privilégio e com linha de referência por IA; resumo com quatro linhas e marca, sem expansão, somente leitura.
P207 — Cadastro de concorrentes: Presença até 5, Influência até 10, Autoridade e admins sem limite; onboarding até 5; nomes já acima do limite permanecem acompanhados e podem ser removidos, sem novas inclusões.
P208 — Limite de concorrentes usa o plano confirmado; só no trial, sem plano confirmado válido, usa o escolhido (5/10/sem limite); sem escolha mantém 5, e plano pretendido fora do trial não altera o limite; onboarding continua até 5.
P209 — the engine-card sentence on Dominância is now short subtext inside PositionBanner (`sentence` prop), no numbers repeated from the ranking; the separate paragraph is gone.
P210 — BNDES (and its full official name) joins NON_COMPETITOR_NAMES in the Dominância model; a client who registers it still sees it.
P211 — Dominância engine cards: round + / check / padlock button per ranking row (add, remove with Desfazer, plan limit via competitorPlanFor + competitorLimitFor), useCompetitorActions hook (single-row writes, never useReplaceCompetitors), one-line legend.
P212 — Dominância engine cards: the Desfazer button is gone from the add/remove notice (the + and check buttons are the toggle); the notice text stays.
P213 — Dominância engine-card rows on phones (below sm): two lines (position, name and button; bar and percentage), so the bar keeps its length; summary card and sm+ layout unchanged.
P214 — Dominância: the + / check / padlock buttons now only mark; a new full-width card "Seus concorrentes" (position and percentage per engine, status tags, notice, "Confirmar mudança") writes the changes in one batch (useCompetitorActions.apply); the per-engine registered line and the add/remove notices are gone; legend and padlock notice stay in the engine cards.
P215 — Dominância: removed the preview notice and the help line from the 'Seus concorrentes' card and the pending hint ('Revisar e confirmar') from the engine cards; the tags, counter, Confirmar button, result and limit notices, legend and beforeunload stay.
P216 — Dominância: a short toast on each round-button click ('X marcado.' / 'X desmarcado.', plus 'Falta confirmar.' while marks are pending); removed the result notice after Confirmar (the limit notice stays); status tags centered in their pill.
P217 — Dominância: the engine-card legend also appears as soon as a saved competitor is marked for removal (it still stays until Confirmar when the last "+" is marked); the status tags in 'Seus concorrentes' are outlined (green 'vai entrar', red 'vai sair'); the position banner is outlined (border-border, colored text, no fill) so it no longer reads like the brand row.

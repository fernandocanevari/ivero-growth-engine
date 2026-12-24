---
name: AI Models Roadmap
description: MVP roda com ChatGPT, Gemini e Gemini +Google. Claude, Perplexity, GPT-5, Copilot e OpenAI Azure no roadmap; Google AI Mode e AI Overview reais virão depois com novos identificadores.
type: feature
---

## Ativos no MVP (3 modelos reais, chamados em paralelo pela edge `simulate-ai`)
- **ChatGPT** — a Vitrine com busca usa OpenAI `gpt-6-luna` via secret `key_Open_IA`; Diagnóstico (`simulate-ai`, somente `diagnostico`) usa `gpt-6-luna` com o texto lido do site; Simulador (`simulate-ai`, modo `simulator`) usa `gpt-6-luna` desde P187. `gpt-4o-mini` permanece apenas na ferramenta interna de calibração e no teste de diagnóstico do admin, que serão removidos em uma limpeza separada. A OpenAI descontinua `gpt-4o-mini` em 14/01/2027.
- **Gemini** — Google `gemini-2.5-flash-lite` via secret `Key_gemini`
- **Gemini +Google** — nome visível do Google `gemini-2.5-flash-lite` com `googleSearch`, mesma chave `Key_gemini`; "Google Modo IA" e `google_ai` são somente identificadores internos

## Roadmap (badges cinza "Em breve")
- **Claude** (Anthropic) — código já existe em `simulate-ai/index.ts` (bloco desativado). Secret `Key_antropic_claude` configurada mas SEM créditos na conta Anthropic. Para reativar: recarregar créditos em console.anthropic.com/settings/billing e descomentar o bloco `if (claudeKey) { configs.push(...) }` removido em 29/mai/2026.
- **Perplexity** — precisa `PERPLEXITY_API_KEY` + endpoint `api.perplexity.ai` modelo `sonar`
- **GPT-5** — aguardar disponibilidade ampla
- **Copilot / OpenAI Azure** — sem ETA

## Copy padronizada
O nome visível aprovado é "Gemini +Google". "Google Modo IA" é somente um identificador interno, assim como `google_ai`. Nunca usar "Modo IA", "AI Mode" ou "grounding" em texto visível a usuários, visitantes ou agentes de IA. Os motores reais Google AI Mode e AI Overview serão adicionados posteriormente com novos identificadores.

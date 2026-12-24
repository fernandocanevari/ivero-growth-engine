- [x] P176: verificar Luna por dois caminhos reais com sessão admin, preservando Simulador.
- [x] P176: runner, registros privados, painel admin e Vitest (173 arquivos / 1.179 testes, somente assinatura-routing excluído).
- [x] P176: Deno completo 893 testes; 33 testes com tipos (incluem 17 neutros existentes); tipos do projeto sem erros.
- [ ] P176: agenda diária aguarda credencial exclusiva de servidor; chave publicável não autoriza chamadas pagas.
- [x] P176-b: banco de 20 perguntas, domínios citados, retomada em lotes, botão Rodar agora e comparação de lojas.
- [ ] P176-b: primeira rodada paga aguarda o clique do Fernando em "Rodar agora".
- [x] Preservar histórico do trial e impedir checkouts duplicados.
- [x] P78: protect schedule fields, implement agency paid-cycle scheduling/keep/turnover, test and report preserved individual flows.
- [x] Corrigir vínculo exato do webhook e fallback único da reconciliação.
- [x] Executar testes, publicar três funções e registrar janela de publicação/hashes.
- [x] Resetar somente agencia01/Bimbo e conferir os valores gravados.
- [ ] Verificação real de checkout/pagamento: depende do teste do fundador no painel Asaas e dos novos logs; não alterar a cobrança pendente existente.
- [x] Corrigir e testar decisão de pró-rata nas duas funções, publicar somente agency-manage-brand e manage-subscription.
- [x] Ajustar aviso único de retomada paga e status de cobrança futura; executar testes do site sem assinatura-routing.
- [x] Corrigir somente vínculo Asaas por cliente/sessão em webhook, reconciliação ativa e resolveSubId; preservar 409 e executar seis suítes.
- [x] P172: anonymous diagnostic protection, signup token, atomic daily cap and full tests (Vitest 177 files / 1,195 tests; typed Deno 61; full Deno 931; compilation OK).
- [ ] P172 publication gate: Fernando must set TURNSTILE_SECRET_KEY; Auth CAPTCHA remains disabled.

- [x] P172-b: interaction-only widget, login/recovery tokens and mocked layout checks; Vitest 177 files / 1,207 tests and compilation OK; no server changes.
- [x] P172-c: login/recovery proceed without token, captcha_failed shown kindly, and 10-second verification notice; frontend only.

- [x] P172-d: brief login/recovery token wait, quiet widget errors; 177 files / 1,234 tests passed, preservation and compilation OK.
- [x] P177-t: temporary admin-only Diagnostico model harness, private daily cap, admin table/sidebar and mocked regression tests; no real OpenAI invocation.
- [ ] P177-t: Fernando runs the confirmed comparison; delete the temporary harness after the P177-b decision.

- [x] P186-b1: temporary admin comparison now evaluates fixed-site text; additive migration, typed/mocked tests, regression and preservation checks. Paid comparison not run; cleanup still waits for the owner’s P177-b decision.

- [x] P186-b2: production diagnostic site text, isolated 40s/45s deadlines/Luna, empty cloud, metadata/signup adoption; 1,010 Deno + 1 ignored live test, 1,261 Vitest, protected diff and mocked browser checks; only simulate-ai deployed, no real provider call.

- [x] P186-c: evidence-based diagnostic wording, neutral engine chips and mixed-method chart markers; 183 files / 1,286 Vitest tests, isolated Preview/chart browser checks and protected-code preservation passed; no diagnostic/provider run.

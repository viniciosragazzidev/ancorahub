# Agendador Coolify — todas as tarefas agendadas do CRM

## Objetivo

Única fonte de agendamento dos jobs internos do CRM. Produção roda no Coolify
(VPS); a Vercel não é mais usada e o antigo `vercel.json` foi removido. Cada job
abaixo é uma Scheduled Task do serviço CRM no Coolify. Job novo entra nesta
tabela.

## Pré-requisitos

- `CRON_SECRET` com o mesmo valor no serviço CRM e em cada tarefa.
- Comando base de cada tarefa (troque o caminho):

```sh
curl --fail --silent --show-error --max-time 280 \
  -H "Authorization: Bearer $CRON_SECRET" \
  http://127.0.0.1:3000<caminho>
```

### Banco de dados das tarefas (24/10/2026)

As tarefas e os webhooks usam um grupo próprio de conexões com o banco, separado das
conexões que atendem as telas (`src/shared/db/background-pool.ts`). Assim, uma tarefa
demorada não trava a navegação de ninguém.

- `DB_POOL_MAX` (padrão 4): conexões das telas.
- `DB_BACKGROUND_POOL_MAX` (padrão 3): conexões das tarefas, dos webhooks e das ações em massa.
- A soma das duas, mais qualquer outro app ou script, precisa caber no `pool size` do
  pooler de sessão do Supabase (30 desde 06/10).
- Tarefas que não podem rodar duas ao mesmo tempo usam uma reserva curta
  (`src/shared/db/job-lease.ts`, linhas `lease:*` em `system_settings`) em vez de uma
  transação aberta durante toda a execução.
- `--max-time 280` só encerra o `curl`; a rodada no servidor termina pelo próprio orçamento de tempo.

### Última rodada de cada tarefa (27/10/2026)

Toda rota desta tabela grava, no fim de cada rodada autorizada, uma linha `heartbeat:<tarefa>` em
`system_settings` com `<fim ISO>|<ok|erro>|<duração ms>` (`src/features/live-status/heartbeat.ts`). Um upsert
por rodada, sem tabela nova e sem migration; os leitores de configuração pulam o prefixo `heartbeat:` como já
pulam `lease:`. Os status vivos usam essa linha para dizer "última rodada há 40 s" e, quando passa de 3 ciclos
sem rodar, avisar que o robô parou. Mudou o caminho ou a frequência aqui, mude também
`src/features/live-status/job-schedule.ts` (o teste compara as duas tabelas).

### Serviço só de tarefas (24/11/2026, a fazer no painel)

Em 24/11 as tarefas rodavam no mesmo processo Node que monta as telas, e quase sem parar:
SLA levava 436 s por rodada (a cada 5 min), tempo limite da qualificação 379 s (a cada 2 min),
etapas paradas 329 s, distribuição 122 s (a cada 2 min). Isso disputa CPU com cada tela aberta.
Separar não muda código: é a mesma imagem em outro serviço.

1. No projeto do CRM, criar um segundo serviço a partir do mesmo repositório e da mesma branch
   (`feat/diretor-visual-lite`), com as mesmas variáveis de ambiente. Nome sugerido: `crm-tarefas`.
2. Nesse serviço: sem domínio público e sem health check externo. `DB_POOL_MAX=2`, porque ele
   não monta telas; as tarefas usam `DB_BACKGROUND_POOL_MAX` (padrão 3).
3. Recriar nele cada tarefa da tabela abaixo, com o mesmo comando (`http://127.0.0.1:3000<caminho>`).
4. Conferir em `system_settings` (`heartbeat:*`) que as rodadas seguem gravando, e só então apagar
   as tarefas do serviço das telas.
5. Vagas no pooler de sessão (30): telas 6 + 3, tarefas 2 + 3. No deploy dos dois ao mesmo tempo,
   até 28. Se aparecer `EMAXCONNSESSION`, aumente o `pool size` no Supabase antes de qualquer outra coisa.

Rollback: recriar as tarefas no serviço das telas e parar o `crm-tarefas`.

## Tarefas

| Caminho | Frequência | O que faz | Detalhes |
|---|---|---|---|
| `/api/internal/jobs/whatsapp` | `* * * * *` | Outbox do WhatsApp (Meta e número da empresa): envia a fila, retentativas e avisos segurados por horário, espaçamento ou limite | Sem ele, avisos fora do horário comercial ou segurados pelo espaçamento não saem |
| `/api/internal/jobs/distribution` | `*/2 * * * *` | Distribuição contínua de leads e convite de presença no plantão (1 h antes e de novo 30 min antes, só para quem ainda não confirmou; 29/11/2026) | `coolify-lead-distribution-scheduler.md` |
| `/api/internal/jobs/distribution-priority` | `* * * * *` | Via rápida: leva a um corretor os leads quentes e mornos qualificados nas últimas 6 h, no máximo 10 por rodada | Separada em 06/11: a rodada de `/distribution` passava de 2 min com a fila acumulada e um lead quente esperava até 15 min. Enquanto esta tarefa responde, `/distribution` pula a passada de quentes; se ela parar por 3 min, `/distribution` volta a fazer. Sem migration |
| `/api/internal/jobs/qualification-timeout` | `*/2 * * * *` | Tempo limite da qualificação. Na mesma execução, depois do tempo limite: follow-up leve (1 por lead) para quem parou de responder no meio da qualificação, na metade do tempo limite, só das 8h às 21h; liga/desliga e canal em /qualificacao › Turbo. Sem tarefa nova. Plano: `docs/implementations/active/2026-11-10-followup-silencio-qualificacao.md` | `coolify-qualification-timeout-scheduler.md` |
| `/api/internal/jobs/waha-sync` | `* * * * *` | Reconciliação de mensagens WAHA das conexões dos corretores | `coolify-waha-message-sync-scheduler.md` |
| `/api/internal/jobs/lead-effects` | `* * * * *` | Efeitos pós-entrada do lead (outbox durável) | |
| `/api/internal/jobs/purge` | `* * * * *` | Expurgo agendado de dados. Na mesma tarefa, sem tarefa nova (26/11/2026): retenção de mídia das conversas (LGPD), quando não há expurgo em andamento e no máximo a cada 6 h | A retenção apaga do R2 só os arquivos (áudio, imagem, vídeo, documento) de leads perdidos ou arquivados que passaram do prazo escolhido pelo diretor em Configurações › Privacidade (90 dias, 180 dias, 1 ano, 2 anos ou Sempre, o padrão). A mensagem fica com "Mídia removida pela política de retenção". Nunca toca lead convertido, com cliente ou com venda. Até 20 s por rodada; o que sobrar volta 1 min depois. Controle em `system_settings` (`media_retention:<tenantId>` e `lease:media-retention-next`), sem migration. A resposta do job traz `mediaRetention` com o resumo |
| `/api/internal/sla` | `*/5 * * * *` | SLA de primeiro contato: avisa gestores e diretores. Também lembra o corretor de registrar a venda de lead Convertido (1, 3 e 5 dias depois, das 9h às 19h) | |
| `/api/internal/reminders` | `*/5 * * * *` | Lembretes de notificações e aviso "Cliente voltou a chamar" (lead distribuído há 24 h ou mais que manda mensagem no número oficial da empresa, uma vez por lead); segundo aviso da foto do plantão presencial esperando liberação há 5 min | |
| `/api/internal/jobs/meta-conversions` | `*/5 * * * *` | API de Conversões para CRM: envia as etapas dos leads de Lead Ads (Lead recebido, Qualificado, Quente, Venda) para a fonte de dados escolhida na tela da Meta | Só envia para empresas com o envio ligado (diretor, em Integrações › Meta). Limite da Meta deixa a fila pendente e para a rodada. Aplicar `drizzle/0208_meta_conversion_events.sql` antes. Plano: `docs/implementations/active/2026-10-20-meta-conversoes-crm.md` |
| `/api/internal/jobs/meta-sync` | `0 * * * *` | Sincronização com a Meta | O código também limita a sincronização automática a uma vez por hora e aplica espera progressiva quando a Meta retorna limite de chamadas. Desde 02/12/2026 também grava o investimento por anúncio e por dia (35 dias, 90 na primeira vez) em `meta_ad_spend_daily`, usado em Marketing › Desempenho; precisa da migration 0250. |
| `/api/internal/jobs/qualification-cadence` | `*/2 * * * *` | Lembretes da qualificação (qualificação turbo): para o lead que recebeu a 1ª mensagem e não respondeu, manda T1 (20 min, utilidade), T2 (3h, marketing), T3 (dia seguinte 10h) e T4 (despedida, 3 dias), só entre 8h e 20h, parando na primeira resposta, "Agora não", corretor ou limite da Meta (131049) | Só envia templates aprovados (`anc_t1_lembrete`, `anc_t2_beneficio`, `anc_t3_ligacao`, `anc_t4_despedida`); toque sem template aprovado é pulado. Com o `anc_t2_beneficio` aprovado, substitui a requalificação automática de +3h. Liga/desliga em /qualificacao › Turbo. Plano: `docs/implementations/active/2026-10-21-qualificacao-turbo.md`. **Recuperação de leads (21/11/2026)**, na mesma tarefa, sem tarefa nova: grava cada lembrete em `lead_recovery_touches` (aplicar `drizzle/0234_lead_recovery_touches.sql`; sem ela, segue como antes) e roda a cadência única (S2 a S6 para quem parou no meio, ponte do morno, fila de ligação, nutrição mensal). Ela nasce DESLIGADA e só envia com a recuperação ligada e a conferência jurídica registrada em /qualificacao/turbo › Configurar recuperação; 10% dos leads ficam no grupo de controle. A resposta do job traz `recovery` com o resumo da rodada. Plano: `docs/implementations/active/2026-11-21-recuperacao-de-leads.md`. **Reativação de frios (10/12/2026, DEC-197)**, na mesma tarefa: lê as respostas e envia os modelos `anc_r_*` (até 20 por rodada e o limite diário da empresa). Nasce DESLIGADA; liga em /qualificacao/recuperacao?aba=reativacao. A resposta do job traz `reactivation` |
| `/api/internal/jobs/conversation-intelligence` | `* * * * *` | Etapa automática pela conversa: analisa com a IA os leads 1 minuto depois da última mensagem de WhatsApp (WAHA, Meta, OpenWA, enviadas pelo CRM) e move a etapa para frente (uma etapa a partir de 75% de confiança, pular etapas a partir de 90%); Perdido e voltar etapa ficam como sugestão. A análise também dispara sozinha 1 minuto depois de cada mensagem; o job é a rede de segurança (deploy, reinício) | Mudou de `*/10` para `* * * * *` em 28/10: trocar a frequência da tarefa no Coolify. No máximo 40 leads por rodada, 3 ao mesmo tempo, até 50 s; uma rodada por vez (lease); só conversas dos últimos 3 dias e paradas há 1 min. Pula empresas com o modo "Desligado" (Configurações › IA) e responde `skipped` com `feature_conversation_intelligence_enabled` desligada. Sem migration |
| `/api/internal/jobs/situation-learning` | `*/30 * * * *` | Aprendizado de situações: agrupa com a IA as perguntas que nenhuma situação cobriu e gera as sugestões de Atendimento → Situações; anexa a resposta do corretor; apaga perguntas com mais de 90 dias | No máximo 12 chamadas de IA por empresa por dia. Modelo: Super-admin → IA → "Modelo das sugestões de situações" (vazio = modelos padrão) |
| `/api/internal/jobs/waha-cadence` | `*/5 * * * *` | Cadências WAHA corporativas | Desligadas no código (`getWahaCadenceConfig`); a tarefa é opcional e hoje não envia nada |
| `/api/internal/jobs/engagement` | `*/2 * * * *` | Jornada do corretor: lê os fatos novos (mensagem enviada ao cliente, aceite, retorno, nota) e grava os pontos no extrato | Desligado pela flag `feature_broker_engagement_enabled` (responde `skipped`). Idempotente: pode repetir sem duplicar ponto. Antes do primeiro deploy, rodar `scripts/apply-0188-engagement-relationship.mjs --apply` (índices CONCURRENTLY). Plano: `docs/implementations/active/2026-10-10-central-relacionamento-corretor.md` |
| `/api/internal/jobs/supervisor-digest` | `0 22 * * *` | Resumo das 19h (São Paulo) para cada supervisor com equipe: o dia da equipe na conversa Âncora | Só envia com `feature_supervisor_team_scope_enabled` e depois das 19h de SP; idempotente por supervisor e dia (rodar duas vezes não duplica). 22:00 UTC = 19:00 em SP |
| `/api/internal/jobs/operator-catalog` | `*/5 * * * *` | Catálogo das operadoras: lê os materiais importados (Ferramentas › Materiais das operadoras) e os capturados dos grupos de WhatsApp, identifica operadora, planos e áreas, e grava só o que mudou; preço e plano novo esperam o diretor | Até 4 arquivos ou 4 minutos por rodada, mais antigos primeiro (inclui o material capturado antes do catálogo). Limite de IA por minuto devolve o arquivo para a fila sem gastar tentativa; falha tenta 3 vezes. Aplicar `drizzle/0213_operator_catalog.sql` ANTES do deploy. Busca por significado precisa da chave OpenAI. Plano: `docs/implementations/active/2026-10-22-catalogo-operadoras.md` |
| `/api/internal/jobs/customer-waiting` | `*/5 * * * *` | Vigia "Ninguém fica sem resposta" (27/11/2026): acha os leads ativos cuja última mensagem do cliente está sem resposta de uma pessoa (número oficial ou WAHA) e mede a espera em minutos úteis (dias úteis, 8h às 18h). A cada ciclo, um aviso por degrau (sino + push, tipo "Cliente esperando resposta"): 15 min ao corretor, 45 min ao corretor, supervisor e gestor da unidade, 2 h à direção (lead urgente) e 4 h redistribui pela fila sem o corretor antigo (não redistribui lead de diretor, em venda automatizada, documentação, em análise, vendido ou perdido; só avisa) e avisa corretor antigo, gestor e direção, com nota na linha do tempo. Fora do horário, a IA responde uma vez por ciclo pelo canal da conversa (Meta só dentro da janela de 24 h). No horário, avisa gestor da unidade e direção do lead sem corretor na fila há 15 min, uma vez por lead por dia. Com o vigia ligado, o "Cliente voltou a chamar" do job de lembretes não sai para a empresa | Configuração por empresa em `response_guard_<tenantId>` (ausente = ligado, tempos 15/45/120/240); `enabled: false` pula a empresa. A chave antiga `feature_customer_waiting_guard_<tenantId>` não manda mais neste job. Na primeira rodada grava `response_guard_<tenantId>_since`: ciclos antigos contam a partir dali, sem disparar o acumulado. Uma rodada por vez (lease). Sem migration (system_settings, audit_logs `lead.customer_waiting.stage`, notifications com idempotencyKey). Plano: `docs/implementations/active/2026-11-04-cliente-aguardando-corretor.md`. Na mesma chamada roda a regra R0 do pós-venda (cliente que voltou a escrever): desligada por empresa até o diretor ligar em Equipe > Pós-venda (`post_sale_r0_<tenantId>`), com lease próprio `post-sale-r0`; o retorno traz `postSaleR0` com iniciadas, ignoradas por motivo e escaladas. Também roda a régua automática do pós-venda (R1 a R5 e C2, Fase 4; desde 10/12/2026 R1 é a confirmação de contato por etapa e C2 a de fechamento, com proteção de frequência; lembrete de 48 h e tarefa ao corretor saem no job de lembretes do pós-venda, configuráveis em `post_sale.follow_through.<tenantId>`, ausente = ligados) só a cada 15 min (minutos 0 a 4 de cada quarto de hora), lease `post-sale-auto`, desligada até o diretor ligar cada regra em Equipe > Pós-venda > Régua automática (tabela `post_sale_rules`, SQL `drizzle/0224_post_sale_rules.sql`); o retorno traz `postSaleAuto` (iniciadas por regra, limite atingido, `skipped: "slot"` fora do quarto de hora). Nenhuma tarefa nova no Coolify. Plano: `docs/implementations/active/2026-11-06-pos-venda-regua-automatica.md` |
| `/api/internal/jobs/auto-sale` | `* * * * *` | Venda Automatizada (piloto, DEC-182): responde à rajada do cliente depois de 75 s sem mensagem nova (até 3 negociações por rodada), cota com o catálogo real e gera PDF e imagens, despacha o outbox aprovado (Meta só dentro da janela de 24 h, WAHA só texto, dias úteis das 8h às 21h, limites por hora e dia), dispara os follow-ups (45 min, 20 h, D+2, D+5) e devolve à distribuição a negociação parada sem decisão do gestor | Uma rodada por vez (lease `auto-sale`) e heartbeat. Desligada por empresa (`feature_auto_sale_<tenantId>`) e com kill switch global (`feature_auto_sale_global_enabled`); desligada, responde `turns: []`. Aplicar `drizzle/0228_auto_sale.sql` ANTES do deploy; sem a tabela responde `skipped: "table_missing"`. Precisa de `CRON_SECRET`, chave de IA paga (perfil `chat-smart`) e chave Groq ou OpenAI para áudio. Plano: `docs/implementations/active/2026-11-12-venda-automatizada.md` |

| `/api/internal/jobs/stale-stages` | `0 12 * * *` | Regra de chat parado: lead em Cotação ou Negociação com o cliente 5 dias úteis sem responder vai para **Aguardando retorno**; mais 10 dias úteis sem resposta vai para **Perdido** (sem contato), com aviso ao corretor 2 dias antes; venda em potencial nunca perde sozinha (avisa a gestão). Volta sozinho quando o cliente responde (logo após a mensagem; o job é a rede de segurança) | 12:00 UTC = 9h em SP, todo dia (fim de semana não conta dia útil, então não muda nada). Cada empresa começa em **simulação** (`stale_stage_rule_<tenantId>` = `simulate`): só guarda a lista do que faria, que o diretor vê em Leads e aplica com um toque (vira `on`). `feature_stale_stage_rule_enabled` = `false` para tudo. Aplicar `drizzle/0219_etapas_e_funil.sql` antes. Plano: `docs/implementations/active/2026-11-05-etapas-e-funil.md` |
| `/api/internal/jobs/negotiation-snapshot` | `55 2 * * *` | Foto diária do Fechamento: para cada empresa ativa, calcula Negociações como o diretor vê (empresa toda) e grava os números da tela e quem está em Fechamento (nome, corretor, etapa, dias na etapa) na linha do dia de São Paulo. Alimenta a faixa "Fechamento nos últimos dias" e o "entrou e saiu desde ontem" do diretor | 02:55 UTC = 23:55 em SP, todo dia. Idempotente por empresa e dia: rodar de novo sobrescreve a linha (a última rodada do dia vence). Aplicar `drizzle/0222_negotiation_daily_snapshots.sql` antes; sem a tabela responde `skipped: "table_missing"` e a tela só esconde a faixa. Plano: `docs/implementations/active/2026-11-09-fechamento-ate-negativa.md` |
| `/api/internal/jobs/daily-report` | `0 21 * * *` | Relatório das 18h por WhatsApp: leads que entraram no dia em cada fila e quantos quentes, mornos e frios, para os números cadastrados em Avisos da equipe (os mesmos do aviso de fechamento, mais os que o diretor adicionar) | 21:00 UTC = 18h em SP. Idempotente por empresa e dia. Liga/desliga e números em Integrações › WhatsApp › Avisos da equipe › "Relatório das 18h" |
| `/api/internal/jobs/plantao-report` | `0 22 * * *` | Resultado diário do plantão para o grupo WAHA configurado pela Direção | 22:00 UTC = 19h em SP. O cron é idempotente por empresa e dia; envios manuais usam chave própria e não consomem a reserva diária. Setting `plantao_report_<tenantId>` ausente significa desligado. Requer o grupo exato `Fechamento Plantão Geral` no número configurado. |
| `/api/internal/jobs/whatsapp-autorreparo` | `0 * * * *` | Auto-reparo das conexões WhatsApp dos corretores (vigia de saúde e aviso de véspera do plantão) | Atrás de `feature_whatsapp_autoreparo_enabled` (padrão desligado); o start tem flag própria. Aviso sai a partir de `feature_whatsapp_autoreparo_aviso_hora` (18h, a confirmar), um por corretor por plantão. |
| `/api/internal/jobs/whatsapp-canais-vigia` | `*/15 * * * *` | Vigia dos números da Meta (oficial e aplicativo/coexistência): sem evento por 3 h entre 8h e 22h (8 h fora disso), avisa só o diretor de telefone 21959307782 (desde 07/12) no app, push e WhatsApp da empresa; uma mensagem por queda, sem mensagem quando volta (desde 07/12): só avisa de novo se o número voltar e cair outra vez | Um aviso por queda (memória em `channel_watch_<channelId>`). Liga/desliga pelo aviso "Número do WhatsApp sem sinal" no catálogo de notificações. Precisa de `CRON_SECRET`. |
| `/api/internal/jobs/advance-email` | `*/5 * * * *` | Adiantamento por e-mail (04/12/2026): lê a Entrada de adiantamentos@ (Gmail), cria as solicitações de adiantamento com os três PDFs (proposta, comprovante, boleto) e manda à fila do Financeiro; o que faltar entra com "Precisa revisar"; sem corretor, fica em "E-mails sem corretor" | Até 3 mensagens e 150 s por rodada (`maxPerRun`), só e-mails a partir de `since` (padrão 08/12/2026), uma rodada por vez (lease `advance-email`) e heartbeat. Idempotente pelo id da mensagem (`advance_email_imports`). Desligada por padrão: `feature_advance_email_import` no super-admin. Aplicar `drizzle/0256_advance_email_imports.sql` antes; sem ela responde `skipped: "table_missing"`. Precisa de `GMAIL_SERVICE_ACCOUNT_JSON` (sem ela, `skipped: "no_credentials"`) e `CRON_SECRET`. Passo a passo e Google Workspace: `adiantamento-por-email.md` |
| `/api/internal/jobs/request-reread` | `*/10 * * * *` | Releitura das propostas antigas (08/12/2026; desde 09/12 também as sem comprovante): lê de novo, com a leitura atual, as solicitações lidas pela leitura antiga (`extracted.readVersion` menor que a atual) e completa só os campos vazios do que está na tela, sem trocar o que alguém conferiu | Até 5 propostas e 120 s para começar novas por rodada (a rodada fecha antes dos 280 s do Coolify) (cada uma é uma chamada de IA), uma rodada por vez (lease `request-reread`) e heartbeat. A resposta traz `left`: com 0, cada rodada não faz nada e a tarefa pode ser apagada. Precisa de `CRON_SECRET` |
| `/api/internal/jobs/prospecting` | `* * * * *` | Prospecção (10/12/2026): avança as buscas de Marketing › Prospecção. Em cada rodada, até 5 prospecções, 2 buscas no mapa por prospecção (10 créditos cada) e 7 sites lidos (1 crédito cada); confere o CNPJ no site e na BrasilAPI e dá a nota de plano PME. Também devolve para Para aprovar as empresas guardadas com "Lembrar depois" quando a data chega | Para no limite de cada prospecção e no limite do mês (`PROSPECTING_MONTHLY_CREDITS`, padrão 1000). Uma rodada por vez (lease `prospecting-search`) e heartbeat. Não envia mensagem: aprovar só coloca a empresa na fila da Sasá. Aplicar `drizzle/0261_prospecting.sql` ANTES do deploy; sem a tabela responde `skipped: "table_missing"` e a tela avisa. Precisa de `FIRECRAWL_API_KEY` e `CRON_SECRET` |
| `/api/internal/jobs/sasa-cleanup` | `30 6 * * *` | Limpeza da Sasá agêntica (D5): apaga o texto que o corretor disse ou escreveu à Sasá e a resposta guardada nos pedidos com mais de 90 dias; a linha fica como trilha (quem, quando, ferramenta, resultado). O áudio nunca é guardado | 06:30 UTC = 03:30 em SP, todo dia. Idempotente; até 25.000 linhas por rodada. Aplicar `drizzle/0233_sasa_commands.sql` antes; sem a tabela responde `skipped: "table_missing"`. Precisa de `CRON_SECRET`. Plano: `docs/implementations/active/2026-11-19-sasa-agentica.md` |

Os caminhos antigos em `/api/internal/cron/*` continuam respondendo para
tarefas já publicadas; tarefas novas usam os caminhos acima.

## Validação

Cada execução saudável responde HTTP 200 com `success: true` e contadores. Após
criar ou alterar tarefas, confira duas execuções seguidas de cada uma nos logs
do Coolify. Mantenha uma única tarefa por caminho: duas fontes de agendamento
para o mesmo job geram trabalho em dobro.

## Rollback

Desative a tarefa no Coolify. Os jobs são idempotentes: reativar retoma a fila
sem perder itens.

### G6 e cron de engajamento

O mesmo `/api/internal/jobs/engagement` executa, sob locks transacionais independentes, o resumo semanal G6 segunda-feira as 08h de Sao Paulo e os snapshots diarios as 02h. Nao criar uma tarefa nova no Coolify. A migration `drizzle/0202_broker_metric_daily.sql` precisa ser aplicada separadamente antes da timeline e dos snapshots aparecerem; enquanto a tabela estiver ausente, o restante do cron continua.

## Rotas internas rodadas à mão (não agendadas)

| Caminho | Quando | Detalhe |
|---|---|---|
| `/api/internal/jobs/reavaliar-convertidos` | Uma vez, à mão (03/12/2026) | Relê os convertidos sem venda registrada e devolve à etapa anterior o que a IA converteu sem prova. Prévia por padrão; `?aplicar=1` aplica. Passo a passo: `docs/runbooks/reavaliar-convertidos.md`. Precisa de `CRON_SECRET` |

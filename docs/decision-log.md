## DEC-195 - Chat interno entre membros da equipe administrativa

**Solicitado e autorizado por Vinicios em 2026-11-30.** O /chat-interno é uma conversa privada de trabalho entre vínculos ativos do mesmo tenant cujo papel não seja broker. Corretores ficam fora do diretório, dos destinatários, dos grupos e das APIs. Qualquer membro elegível pode abrir uma conversa direta com outro membro; somente director pode criar grupo, e os participantes precisam ser membros administrativos ativos do mesmo tenant.

Mensagens, anexos e áudios são persistidos no banco e no bucket privado Cloudflare R2. O servidor deriva tenant, remetente e permissões da sessão; downloads exigem vínculo ativo com a conversa. Push não inclui o corpo da mensagem; a notificação interna e o toast levam ao chat. Envios, criação de conversa/grupo e acesso a arquivo deixam auditoria sem copiar o conteúdo da mensagem. A chave global feature_internal_team_chat_enabled, editável e auditada pelo Super-admin, pode interromper novas leituras e escritas do módulo sem apagar o histórico nem os objetos já gravados. A entrega segue o design Lite atual e não altera o atendimento WhatsApp de /mensagens ou /conversas.

Plano: docs/implementations/active/2026-11-30-chat-interno.md.
# Registro de Decisões de Produto e Arquitetura

## DEC-197 - Reativação de frios entra na exceção da DEC-190

**Aprovada por Vinicios em 2026-12-10** ("Approve", ao ver os 4 textos na tela e no plano). Os modelos de Marketing da reativação de frios `anc_r_frio_v1`, `anc_r_parado_v1`, `anc_r_perdido_v1` e `anc_r_posvenda_v1` entram na lista da exceção da DEC-190 (`src/features/lead-recovery/marketing-exception.ts`). Só saem pela Meta oficial, com a reativação ligada em Qualificação > Recuperação > Reativação, a conferência jurídica da recuperação registrada, o modelo aprovado na WABA ativa, de segunda a sábado a partir das 10h no horário da recuperação. Limites: no mínimo 30 dias entre toques no mesmo lead, no máximo 3 toques sem resposta, limite diário da empresa, grupo de controle fixo por lead, nunca para opt-out, número errado, quem já está na nutrição ou recebeu outra mensagem automática nos últimos 30 dias. Respostas: "SAIR" e "Já resolvi" encerram, "Agora não" pausa (60 a 180 dias), o resto vira tarefa urgente para o corretor do lead. Plano: `docs/implementations/active/2026-12-10-pos-venda-todos-os-leads.md` §10.

## DEC-190 - Exceção da DEC-155 para a recuperação de leads

**Confirmada por Vinicios em 2026-11-21** ("abre exceção na DEC-155 para a recuperação"). A DEC-155 continua valendo: atendimento, primeiro contato, lembrete T1 e requalificação usam só template Utility. A exceção vale **só** para os passos de recuperação que são Marketing por natureza: T2, T3 e T4 do turbo (`anc_t2_beneficio`, `anc_t3_ligacao`, `anc_t4_despedida`), S4, S5 e S6 da cadência única (`anc_s4_cotacao`, `anc_s5_ligacao`, `anc_s6_despedida`) e a nutrição (`anc_n_reajuste`). Esses passos podem usar o template Marketing aprovado na WABA ativa, e só quando a recuperação está ligada e a conferência jurídica foi registrada em /qualificacao/turbo › Configurar recuperação (cada segmento segue com o próprio interruptor). Qualquer outro Marketing continua barrado. Ficam valendo as proteções da cadência: saída "SAIR" (opt-out), limite 131049 (espera de 24 h, para no segundo erro), segunda a sábado (domingo só para quem escreveu no domingo), no máximo 6 mensagens automáticas sem resposta e 10% de grupo de controle. Custo estimado de Marketing: cerca de R$ 0,35 por mensagem entregue, mostrado na configuração. Lista e regra em `src/features/lead-recovery/marketing-exception.ts`; plano `docs/implementations/active/2026-11-21-recuperacao-de-leads.md` §13.

## DEC-189 - Identidade do Capitão Âncora e da assistente Sasá

**Pedido do Vinicios em 2026-11-18; aprovado na conversa.** A prancha oficial fornecida passa a definir o mascote principal do CorreTop/Âncora Saúde: marinheiro adulto, rosto arredondado cor de pêssego, olhos castanhos grandes, nariz alaranjado, bigode branco curvado, boné branco de aba azul-marinho com âncora dourada, uniforme branco e azul-marinho, lenço azul e detalhes dourados. A paleta oficial é #002B73, #0B5ED7, #00B26B, #7ED957, #FFC400, #FF8A65, #FFF6E9 e #1F2937.

Capitão Âncora é o personagem principal. Personagens de apoio são assistentes de convés com uniforme simples; a assistente da conversa de avisos passa a se chamar Sasá. As dez ilustrações objetuais das áreas permanecem como ícones funcionais. A linguagem de pirata e as artes anteriores saem dos pontos ativos da interface. O escopo é visual e de texto: não altera rotas, regras, dados, permissões, ações, integrações ou comportamento de distribuição. Os dois MP4s ativos de boas-vindas ainda exibem Jack; a fonte editável necessária para re-renderizá-los não estava disponível no checkout revisado.

Sasá é a assistente de convés da conversa de avisos e perguntas, com uniforme simples e sem insígnias de capitão. Por pedido de Vinicios em 18/11, seu avatar/logo usa somente o rosto oficial do Capitão Âncora, com bigode branco, boné com âncora dourada e fundo azul #002B73; a orientação de uniforme simples vale para ilustrações de corpo inteiro da assistente. Trocar as referências ativas a Jack e ao imaginário pirata por nomes e linguagem direta de trabalho. Preservar IDs técnicos, rotas, permissões, ações, conteúdo funcional, controles existentes e preferências de movimento.

Referência e artes-fonte: design/mascote/capitao-ancora/. Contrato: docs/design-system/MASCOTE.md. Implementação: docs/implementations/active/2026-11-18-identidade-capitao-ancora.md.

## DEC-188 - Pré-confirmação administrativa de plantão contíguo

**Estado:** aceita para implementação. **Data:** 2026-11-16.

Quando o mesmo corretor tem uma participação de plantão imediatamente após outra e sua presença no turno atual já foi confirmada, Diretor ou Gestor autorizado pode confirmar antecipadamente a ocorrência seguinte. Contiguidade exige igualdade exata entre o instante final do turno atual e o instante inicial do seguinte; a tolerância é zero minutos. A confirmação atualiza a linha de presença existente de `pending` para `confirmed`, não cria segunda linha para a mesma assignment/turno, registra o usuário que a marcou e compete por compare-and-set com a confirmação do corretor. O Gestor fica no escopo efetivo da unidade. A ação exige a permissão existente `duty_schedules_manage` e a flag atual de presença; não cria uma permissão ou flag nova.

Implementação: `docs/implementations/active/2026-11-16-race-lote-a.md`.

## DEC-186 - ERP nas duas peles do design system e endurecimento de cargos

**Estado:** aceita. **Data:** 2026-11-12.

Vinicios pediu o ERP integrado ao design system, com regras de negócio, cargos, permissões, escalabilidade e manutenção revistos.

**Interface.** Toda tela do ERP passa pelo kit `src/features/erp/ui`:
- `ErpPage`, `ErpList`, `ErpPanel`, `ErpRowMenu`, `ErpSettingsMenu`, filtros e paginação por URL.
- A pele é escolhida por uma regra única (`getErpSkin`): os públicos Lite (corretor, supervisor e gestor Lite) e o Diretor com `feature_director_lite_style` veem o sistema Lite; os demais veem o sistema padrão de "Product Density" (`Card overview` + `SectionCardHeader` + `DataTable`, `Sheet`, `⋯`).
- Lista de entidades é uma tabela, e o clique na linha abre o painel lateral.
- Ações secundárias ficam em menus, com um único botão principal por tela e busca com "+" para itens relacionados.
- As telas não recriam essas peças.

**Cargos e segregação:**
- Quem recebe um valor não o aprova, não o paga e não confere o comprovante.
- Quem aprova o repasse não registra o pagamento.
- O lançamento importado mantém o autor do arquivo como preparador.
- O Gestor deixa de abrir os livros da corretora só pelo papel; para isso precisa da função Financeiro com cargo delegado. Sem ela, vê na unidade apenas comissões e adiantamentos aprovados (matriz "L/U só se aprovado").
- O comprovante de repasse fica preso ao repasse.
- O estorno de um pagamento de repasse mantém o vínculo: o recibo continua como emitido e mostra o valor estornado depois.
- Itens de um repasse respeitam períodos fechados.

**Escala:**
- O acesso ao ERP é resolvido uma vez por requisição.
- Saldos em aberto são calculados em SQL.
- As filas são ordenadas e avisam quando cortam.
- Os filtros por mês usam faixas de data indexáveis.
- A apuração de incentivo tem trava própria.
- A TV audita no máximo uma vez por hora.
- Índices novos estão na 0230.
- As suítes com banco rodam num projeto do Vitest sem paralelismo.

## DEC-185 - Repasse em quatro mãos, cronograma subordinado ao ERP e assistente sem dados no modelo

**Estado:** aceita para implementação. **Data:** 2026-11-12.

Ao concluir o ERP a pedido do Vinicios ("terminar da forma mais completa possível"), foram adotadas as opções recomendadas do plano:

- **Repasse:** quem prepara não aprova, e quem registra o pagamento não confere o comprovante (checagens no código e no banco). O recibo nasce só na conferência, como versão fixa e imutável. Registrar pagamento nunca inicia transferência bancária.
- **Cronograma de comissão:** depois que uma parcela entra no ERP, as telas antigas não a marcam como paga ou não paga. O cronograma acompanha a liquidação conferida, nunca o contrário. Cancelamento e chargeback feitos no pós-venda aparecem como divergência na conciliação, sem correção automática.
- **Importação financeira:** cria apenas lançamentos a conferir. Uma referência já lançada é recusada, para não esconder diferença de valor.
- **Indicação:** não cria lead automaticamente, porque a titularidade ainda está pendente. A indicação é vinculada a um negócio existente e só conta como convertida com venda real.
- **Incentivos:** a premiação é texto e não gera obrigação financeira.
- **Modo TV:** mostra nomes só quando a empresa permite, e nunca mostra remuneração.
- **Assistente:** perguntas de indicador são respondidas pelo catálogo de métricas, no escopo da sessão e sem passar dados ao modelo.
- **Relatórios novos:** ficam fora do bloqueio do gestor em `/relatorios`, protegidos pelo módulo e pelo escopo do ERP.

## DEC-184 - Execução do ERP com valores conferidos e aprovação independente

**Estado:** aceita para implementação incremental. **Data:** 2026-11-12.

Após o plano do ERP, Vinicios solicitou execução de ponta a ponta. Confirmou na sessão que o financeiro começa com valores e evidências conferidos, preparação e aprovação por pessoas distintas; cálculo automático somente com regra cadastrada e validada. A regra da segunda parcela continua desativada, sem reinterpretar métricas existentes ou substituir DEC-004/DEC-012 nos pontos pendentes. Registro de liquidação não inicia transferência bancária. Reversões preservam o fato original.

Cada módulo exige liberação global pelo Super-admin, ativação e públicos escolhidos pela direção da empresa, capacidade efetiva e escopo do servidor. Padrão: desligado, público Diretor. Habilitar um perfil não amplia o cargo nem o teto de dados do papel: Gestor permanece na unidade, Supervisor não recebe valores de colegas e Corretor consulta seu próprio financeiro. A função Financeiro só opera dados de unidade/empresa com cargo explícito e capacidades ERP delegadas; separar preparo e aprovação nos modelos. A função Operações recebe capacidades específicas de implantação, sem finanças. Nenhuma pessoa é promovida ou recebe cargo automaticamente.

A fila de implantação começa no lead em fechamento e se vincula ao contrato registrado posteriormente, preservando o requisito atual de evidência da operadora antes do registro final de venda. Sem API externa nova, sem automação de dinheiro por suposição e sem migração ou publicação de produção nesta etapa de desenvolvimento.

## DEC-183 - Escopo do ERP operacional e reservas sem concessão de acesso

**Estado:** aceita para planejamento e fundação de rotas. **Data:** 2026-11-12.

Vinicios pediu a pausa do desenvolvimento do cotador interno para priorizar a expansão do AncoraHub, usando a LP pública de New Master BI como referência. A pausa não desliga o cotador publicado. Na validação da sessão, confirmou ERP operacional primeiro (comercial, implantação, financeiro, comissões, pessoas/metas, incentivos, indicações, BI e administração), com fiscal, folha e notas em etapa posterior. Confirmou separar implantação de contrato, pagamento de mensalidade pelo cliente e comissão recebida pela Âncora, mantendo pendente a adoção da regra da LP sobre a segunda parcela e as regras financeiras definitivas.

A fundação registra públicos planejados e reserva rotas ainda não implementadas. Reservas são negadas pelo resolvedor canônico para qualquer papel, mesmo com cargo forjado, e não entram no catálogo de rotas atribuíveis ou na navegação. A lista de públicos é intenção de produto, nunca uma capacidade de autorização. Nenhum membro recebe cargo, acesso financeiro ou promoção por esta entrega; nenhuma allowlist do Gestor é ampliada. A liberação futura exige implementação real, capacidade/escopo, auditoria, governança do Super-admin e validação do módulo. DEC-004 e DEC-012 não são substituídas. Plano: `docs/product/erp-operacional/README.md`.

## DEC-098 — Mídia oficial nas conversas (áudio, imagem, documento e vídeo)

**Estado:** Aceita
**Data:** 2026-09-14

As conversas de `/conversas` passam a suportar mídia oficial nos dois sentidos pelo
canal Meta Cloud: receber mídia inbound do cliente/corretor pelo webhook e permitir
que gestão envie mídia outbound. A capacidade cobre a aba principal (leads/clientes)
e a aba Corretores, incluindo a rota Lite `/conversas/broker` em modo somente leitura
conforme DEC-091.

Os binários são gravados no bucket privado Cloudflare R2 sob o prefixo
`whatsapp-media/<tenantId>/`, seguindo a DEC-069: o banco mantém autoridade sobre
metadados em `whatsapp_messages` (kind, mime, nome, tamanho, key e referência de
id do provedor) e o download acontece somente pela rota autenticada e escopada por
tenant, sem URL pública. Os limites seguem o padrão Meta (imagem 5 MB; áudio,
vídeo e documento 16 MB). A rota valida papel/escopo, aplica auditoria de acesso a
mídia e nunca depende de `tenant_id` do cliente. Uma mensagem de mídia sem objeto
armazenado é exibida como indisponível com motivo, nunca quebra a conversa.

A capacidade é governada pelo kill switch global
`feature_conversation_media_enabled`, controlado e auditado pelo Super-admin;
desativada, novas mídias deixam de ser baixadas/enviadas sem apagar histórico ou
objetos, e a interface informa a indisponibilidade. Envio permanece restrito a
diretor/gestor conforme DEC-091 para a conexão pessoal do corretor. Detalhes
técnicos em ADR-0044.

## DEC-092 — Políticas de mensagem por situação na Qualificação

**Estado:** Aceita
**Data:** 2026-09-06

O catálogo de templates Meta, as mensagens livres e a associação com eventos passam
a ter uma única superfície em `/qualificacao?tab=meta_templates`. A configuração do
WhatsApp mantém somente conexão, saúde e o número corporativo. Cada evento registrado
possui uma política versionada por tenant com mensagem principal, contingência e
estado ativo, validada contra o contrato de variáveis do produtor.

Meta continua prioritária. Sem uma mensagem inbound válida nas últimas 24 horas —
inclusive no primeiro contato — somente um template Meta `APPROVED` da WABA ativa é
elegível. Dentro da janela, uma mensagem livre pode ser principal ou contingência.
Eventos internos ao corretor também podem usar texto livre pelo WAHA corporativo
selecionado; conexão pessoal permanece somente leitura conforme DEC-091. Uma
contingência só é executada após falha confirmada anterior ao aceite do provedor,
nunca após um WAMID/ID WAHA aceito.

A DEC-079 foi inicialmente emendada para tornar `new_lead_broker` um fallback
configurável. A DEC-103 posteriormente restringiu `LEAD_OFFER` e `LEAD_ASSIGNMENT`
ao contrato canônico `new_lead_broker`; os demais eventos continuam configuráveis.
O catálogo de eventos é extensível em código, mas a UI não inventa eventos sem um
produtor real. Detalhes técnicos e rollback estão no ADR-0041.

## DEC-097 — Titularidade provisória e autoridade única da distribuição

**Estado:** Aceita
**Data:** 2026-09-10

`src/features/lead-distribution` é a autoridade única para seleção automática de
unidade, fila e corretor. Entradas manuais, CSV, Meta Ads, webhooks, IA e SLA apenas
registram/enfileiram a intenção; não mantêm algoritmos próprios de escolha.

Ao criar uma oferta válida, o corretor selecionado vira owner provisório na mesma
transação do registro da oferta. Recusa, expiração e SLA mantêm o owner anterior
até a troca atômica para o próximo elegível. Para leads sem unidade definida, o
motor escolhe uma unidade ativa, receptiva, automática e não-Matriz pela menor
carga ativa, com desempate estável. Dentro da unidade/fila, continuam obrigatórias
as regras de tenant, disponibilidade, canal, plantão e política; capacidade é uma
meta de balanceamento e não deixa um lead órfão quando todos os elegíveis a
atingiram. Fila manual e qualificação por IA permanecem pausas explícitas.

Uma unidade operacional já definida para um intake é reativada para distribuição
automática quando estiver ativa, aceitando leads e não for Matriz; a mudança gera
auditoria e continua editável. Filas inativas são removidas do lead com evento de
reparo, permitindo que o motor volte à política global. Filas manuais permanecem
pausas explícitas.

As tasks re-semeiam tanto leads `queued`/`unassigned` sem owner quanto owners
provisórios com oferta expirada. Campos de qualificação nulos são válidos para
recuperação. O motor roda 24/7; a janela da Meta regula a entrega da mensagem, não
a persistência do owner. Nunca há fallback para corretor pausado, outra unidade já
definida ou outro tenant.

## DEC-102 — Oferta não atribui owner antes do aceite

**Estado:** Supersedida pela DEC-104
**Data:** 2026-09-15

O corretor escolhido pelo motor automático recebe uma oferta exclusiva, mas não se
torna proprietário do lead enquanto a oferta estiver `PENDING`, `SENT`, `DELIVERED`
ou `READ`. `leads.corretorId`, `assignedAt` e `distributionStatus=assigned` só são
gravados pela transação de aceite com row lock. Unidade e fila podem ser resolvidas
antes do aceite para manter a rotação e a recuperação determinísticas. Recusa,
expiração, canal indisponível ou falha de enqueue mantêm o lead na fila e avançam a
tentativa; registros antigos com owner provisório são tratados como legado pelo
worker até sua conclusão segura.

## DEC-103 — Template canônico para oferta de novo lead

**Estado:** Aceita
**Data:** 2026-09-15

As situações `LEAD_OFFER` (oferta pendente) e `LEAD_ASSIGNMENT` (atribuição
confirmada) usam o template Meta aprovado `new_lead_broker`, com o contrato nomeado
`cargo`, `corretor_nome`, `lead_nome`, `produto_interesse` e o `lead_id` somente no
botão de URL. Qualquer vínculo diferente de `new_lead_broker` nessas duas
situações — inclusive `lead_first_contact`, `novo_lead_` e
`new_lead_assignment` — é tratado como ausente e cai para o template canônico
aprovado da WABA ativa. A escolha de outro template aprovado para eventos
distintos continua editável e auditável; as situações de novo lead não podem
publicar outro contrato.

## DEC-104 — Oferta cria vínculo provisório visível na carteira

**Estado:** Aceita e restaura a semântica de titularidade provisória da DEC-097
**Data:** 2026-09-16

Ao criar uma oferta válida, o motor vincula imediatamente o lead ao corretor
selecionado com `assignmentSource=automatic_offer`. Esse vínculo provisório faz o
lead aparecer na carteira do corretor e permite que ele aceite o atendimento pelo
CRM. O aceite confirma a responsabilidade e muda a origem para
`whatsapp_offer_accepted`; recusa, expiração ou falha ao criar a mensagem libera ou
transfere o vínculo ao próximo corretor elegível, preservando histórico e auditoria.

A oferta continua exclusiva e protegida por row lock. Um owner confirmado por ação
manual ou aceite nunca é sobrescrito pela rotação. A mensagem atual é processada
pelo próprio `outboundMessageId`; o processamento da oferta não drena mensagens
antigas do tenant, e `LEAD_OFFER`/`LEAD_ASSIGNMENT` usam exclusivamente o contrato
`new_lead_broker` da DEC-103.

## DEC-090 — Catálogo canônico de métricas e Central de Relatórios em `/relatorios`

**Estado:** Aceita
**Data:** 2026-09-01

O `/relatorios` passa a ser a camada de inteligência operacional da corretora, com
famílias de relatórios (Visão geral, Comercial, Equipe, Unidades, Financeiro) sobre um
catálogo canônico de métricas versionado em `src/features/reports/metrics`. O catálogo
é a única fonte de cálculo: nenhuma superfície nova pode recalcular métricas
localmente. Na primeira entrega migram para o catálogo o próprio `/relatorios` e os
consumidores de maior risco de divergência (NOC, `/clientes`, broker-summary); os
demais migram por telas com dívida registrada no roadmap.

A taxa de conversão canônica (`commercial.conversion_rate`) é **coorte de entrada**:
leads recebidos no período que alcançaram `converted` ÷ leads recebidos no período
(excluídos duplicados/descartados), garantindo que numerador e denominador resolvem
para a mesma população no drill-down. O relatório de funil exibe exatamente os 8
estágios da máquina de estados do ADR-001, sem agrupamento paralelo. O período segue a
DEC-059 (presets 7/14/30/90) com comparação derivada da janela anterior equivalente;
diferenças de taxa são apresentadas em pontos percentuais.

O acesso por papel é conservador: Diretor vê todas as famílias; Gestor vê Visão geral,
Comercial, Equipe e Unidades restritas à própria unidade, sem comparativo entre
unidades; Supervisor vê Comercial e Equipe apenas dos supervisionados, sem valores;
Corretor vê somente Comercial com dados próprios. Abas fora do escopo não são
renderizadas e o seletor de unidade nunca amplia o escopo da sessão. A seção "O que
exige atenção" reutiliza os parâmetros existentes do tenant (`slaFirstContactMinutes`,
`slaStagnantDays`) em vez de criar configuração paralela.

A atribuição histórica usa a titularidade persistida no registro no momento do evento;
snapshot por evento (`broker_at_sale`, `unit_at_event`) fica como dívida documentada
para a fase 2/3. A capacidade global `feature_reporting_center_enabled`, controlada e
auditada pelo Super-admin, alterna entre a nova central e o layout legado sem perda de
dados (padrão DEC-070). Cohorts, relatórios salvos/programados, aba Atendimento,
Conversation Intelligence e AI Analyst permanecem fases futuras. Plano completo em
`docs/product/reporting-root-plan.md`; decisão técnica em ADR-0040.

**Emenda UX-1D — 2026-09-04.** Por decisão de produto, o `/dashboard` dos
papéis executivos passa a consumir as mesmas famílias canônicas como abas internas
recuperáveis por URL. Isso não cria uma nova métrica, não remove `/relatorios` e não
altera a matriz de acesso: a rota de relatórios continua disponível para compatibilidade
e para seus documentos internos enquanto a paridade é validada. O carregamento deve
ser por aba ativa e escopo derivado do servidor. Atendimento e Metas seguem fora do
dashboard até possuírem definições versionadas, resolvedores e drill-downs aprovados.

## DEC-091 — Conexão pessoal do Corretor como sincronização somente leitura

**Estado:** Aceita
**Data:** 2026-09-03

A conexão pessoal do WhatsApp do Corretor passa a ter finalidade exclusiva de
sincronização operacional. O CRM não envia mensagens, cadências, respostas rápidas
nem mensagens de IA por essa sessão. O Corretor responde somente no aplicativo
WhatsApp de sua escolha e o CRM recebe, por webhook assinado, as mensagens já
trocadas com leads ou clientes de sua própria carteira.

O filtro de entrada é estrito: somente conversas que resolvem para um lead ou
cliente atribuído ao dono da sessão podem ser persistidas. Conversas pessoais,
internas, com números oficiais do tenant ou de contatos sem vínculo não entram no
CRM, não criam leads e não chegam à IA. A rota Lite `/conversas/broker` é uma
Central de Insights em modo somente leitura: mostra saúde do atendimento, marcos,
histórico sincronizado e análise de IA, com ação explícita para abrir o WhatsApp
fora do CRM.

Diretor e Gestor continuam consultando no histórico operacional do lead apenas o
escopo que sua autorização já permite. A abertura de uma conversa por gestão gera
auditoria sem texto, telefone ou conteúdo da conversa. A flag global existente
`feature_waha_connections_enabled` desativa ou reativa a sincronização sem apagar
as conexões ou o histórico; ela não reativa envio pela sessão pessoal.

## DEC-089 — Número WAHA oficial para avisos internos ao corretor

**Estado:** Aceita
**Data:** 2026-09-01

O Diretor pode selecionar um número WAHA ativo, pertencente ao escopo do próprio
tenant, para avisos internos e conversas operacionais com corretores. A política possui dois
modos reversíveis: `meta_then_waha`, que mantém a Meta como tentativa inicial e
executa uma única contingência WAHA após falha confirmada, e `waha_direct`, que
envia diretamente pelo número selecionado sem tentar a Meta.

A política é restrita a eventos internos de atribuição, oferta e conversa
Diretor/Gestor–Corretor. Em `waha_direct`, a outbox usa exclusivamente o número
selecionado: número pausado ou indisponível bloqueia o registro com motivo claro,
sem fallback para Meta ou outra sessão WAHA. Saídas pertencem somente à outbox e
entradas internas assinadas pertencem somente ao ledger de mensagens, idempotente
por tenant e identificador do provedor. Ela não altera atendimento de leads ou
clientes, qualificação por IA, campanhas ou o canal oficial Meta. A configuração
é auditada por tenant e um kill switch global do Super-admin suspende o uso WAHA
preservando a outbox.

## DEC-088 — Agenda pessoal opcional como critério de distribuição automática

**Estado:** Aceita
**Data:** 2026-08-31

O Corretor pode declarar janelas semanais de disponibilidade, sem bloquear o
acesso ou o recebimento de novos leads ao pular a configuração. A agenda é
pessoal, auditável e editável em `/settings`; quando configurada, ela é um
critério adicional à unidade, ao status imediato de disponibilidade, à carga e
ao plantão aplicável. Sem agenda, a distribuição automática usa os demais
critérios existentes; com agenda, respeita somente suas janelas ativas. A
carteira existente permanece acessível em todos os casos.

A agenda respeita o fuso operacional `America/Sao_Paulo` e não substitui a
janela comercial global da DEC-083: ambos os critérios devem ser atendidos.
Atribuições manuais seguem permitidas, pois dependem de decisão humana
explícita. O Super-admin pode suspender a capacidade globalmente sem apagar
agendas ou auditoria; enquanto suspensa, a distribuição volta a considerar os
demais critérios existentes.

O onboarding apresenta também a conexão do WhatsApp pessoal. Ambos os passos
são recomendados e podem ser fechados para configuração posterior; o descarte
é persistido e auditado, evitando interrupções repetidas.

## DEC-087 — Resposta de mutação local-first em operações de Leads

**Estado:** Aceita
**Data:** 2026-08-27

As mutações interativas de Leads que alteram a própria lista devem retornar um
`mutationId` único e o resumo mínimo, sem PII, das entidades efetivamente
alteradas. O cliente consome cada resposta uma única vez, encerra o estado
pendente, fecha o diálogo de confirmação e aplica a alteração localmente antes
da próxima leitura do Server Component. A resposta não depende de
`router.refresh()` para parecer concluída.

O servidor permanece a autoridade: entradas são validadas, tenant e permissões
vêm da sessão, a transação e a auditoria continuam no servidor, e a próxima
navegação ou sinal em tempo real reconcilia a projeção local. Após o commit, o
servidor publica apenas a invalidação opaca do domínio `leads` para diretor,
gestor de unidade e corretor elegíveis; nenhum dado de lead é levado ao canal.
O contrato é a base para migrar gradualmente os demais diálogos de escrita.

## DEC-086 — Liveness independente de prontidão de dependências

**Estado:** Aceita
**Data:** 2026-08-26

O healthcheck do orquestrador mede somente se o processo do CRM está vivo, em
`/api/health/live`, sem consultar banco, Meta ou WhatsApp. O endpoint
`/api/health` permanece como readiness/diagnóstico de dependências e pode ficar
degradado sem fazer o proxy remover um processo funcional do tráfego. A separação
evita indisponibilidade total durante picos transitórios de webhook ou fila do
pool de banco.

## DEC-085 — Fonte única de agendamento operacional

**Estado:** Aceita
**Data:** 2026-08-26

Cada ambiente terá somente uma fonte ativa para os endpoints cron de distribuição,
efeitos de lead, WhatsApp, SLA, lembretes, Meta, WAHA e manutenção. O scheduler
da VPS chama os endpoints idempotentes já existentes com `CRON_SECRET`, mas nasce
desativado. A ativação só ocorre depois de a Vercel Cron ser desabilitada; rollback
desativa primeiro o scheduler da VPS antes de reativar a Vercel. Essa ordem evita
duplicação de saídas, notificações e redistribuições durante a migração.

## DEC-084 — Cadência e diagnóstico seguro dos avisos de novo lead

**Estado:** Parcialmente supersedida pela DEC-104; diagnóstico seguro permanece aceito
**Data:** 2026-08-25

O intervalo mínimo de dez minutos deixou de se aplicar ao aviso operacional
`new_lead_broker`: a DEC-104 exige envio imediato do outbound exato da oferta atual,
com alvo de até dois segundos. Itens antigos continuam duráveis para recuperação,
mas não podem ocupar o lugar da mensagem atual.

Falhas de entrega posteriores ao aceite da API são diferentes de erros de envio. O
webhook da Meta persiste no ledger somente o código e o título seguro do primeiro erro
do status, sem payload bruto nem telefone. Isso permite distinguir destinatário,
política ou qualidade de canal sem expor PII e sem reverter a atribuição do lead.

## DEC-083 — Janela comercial para distribuição automática e aviso de novo lead

**Estado:** Supersedida pela DEC-097 para o motor e pela DEC-104 para `new_lead_broker`
**Data:** 2026-08-25

A distribuição automática, inclusive as retomadas por recusa, SLA e conclusão de
qualificação, agora roda 24/7 conforme a DEC-097. O template oficial
`new_lead_broker` também é processado imediatamente pelo outbound exato da oferta,
conforme a DEC-104. A outbox ainda revalida que o destinatário é o corretor
responsável e cancela o aviso se a atribuição foi substituída.

## DEC-082 — Auto-login e passkey no primeiro acesso

**Estado:** Aceita
**Data:** 2026-08-21

Ao concluir o onboarding de primeiro acesso, o membro é autenticado
automaticamente pelo fluxo público de credenciais do better-auth
(`signIn.email` com a senha recém-definida, ainda em memória) e levado ao
dashboard sem passar pela tela de login. Se o sign-in falhar, a ativação
permanece válida e o fluxo caí no login manual — a ativação da conta nunca
depende do auto-login.

O wizard ganha uma etapa opcional de biometria **posterior** à autenticação:
o registro de passkey (`addPasskey`) exige sessão ativa, portanto a etapa só
aparece depois do auto-login, com detecção de suporte a autenticador de
plataforma, opção explícita "Fazer depois" e fallback ao lembrete existente
(`PasskeyToastHandler`). O registro audita `cadastrou_passkey` pela ação de
segurança existente. O plugin passkey passa a fixar `rpName` e `rpID` do
domínio canônico para que as credenciais não fiquem presas a um host de
preview; o login por passkey continua disponível em ambos os domínios de
produção confiados.

## DEC-081 — Feedback instantâneo server-first

**Estado:** Aceita
**Data:** 2026-08-20

O CorreTop adota o modelo server-first puro para reatividade de interface: Server
Components continuam sendo a única fonte de verdade das listas e Server Actions o
único caminho de mutação (DEC-007). Feedback instantâneo vem de `useOptimistic`
aplicado dentro de `startTransition` junto ao dispatch da action, e a
reconciliação pós-ação vem de `router.refresh()` disparado sempre que o **objeto
de estado** da action muda — nunca por efeito com dependência booleana
(`state.success`), que deixa de disparar na segunda operação bem-sucedida
idêntica. Chamadas diretas `await action()` também devem chamar
`router.refresh()` no sucesso; `window.location.reload()` fica restrito à
recuperação de erro (error boundary, version skew).

A infraestrutura morta de TanStack Query (`QueryClientProvider`,
`useLocalFirstMutation`, `localFirstQueryKey`) é removida do runtime: sem nenhum
`useQuery` na aplicação, ela só adicionava peso ao bundle inicial sem
propagar dados. A dependência permanece no `package.json` até remoção
explicitamente aprovada.

Atualizações entre usuários seguem DEC-077: sinal opaco por usuário, sem
conteúdo pessoal, agora estendido a `domain.invalidated` além de notificações —
o navegador responde invalidando o estado local e executando um refresh
consolidado. Detalhes e alternativas rejeitadas em ADR-0039.

## DEC-080 — Timeout da qualificação respeita a fila configurada no intake

**Estado:** Aceita
**Data:** 2026-08-17

Ao exceder o tempo de resposta da qualificação, ou quando o contato solicita uma
transferência humana, o lead é mantido na fila ativa configurada para sua
campanha/tipo de entrada; se não houver regra ativa, preserva a fila já definida no
intake. O job persistente é criado após o commit da transição e é tentado imediatamente
durante o horário comercial; ele permanece como recuperação auditável caso não exista
elegível ou ocorra falha transitória. Fila vinculada a uma unidade seleciona somente corretores daquela unidade;
fila geral seleciona somente unidades explicitamente permitidas em sua política e
nunca usa a Matriz como destino. A Matriz é ponto administrativo de entrada. Sem
corretor ou unidade elegível, o lead permanece em fila e o trabalho é repetido com
motivo auditável, sem descartar a atribuição de fila.

## DEC-082 — Matriz como Central de redistribuição, fora da distribuição automática

**Estado:** Aceita
**Data:** 2026-08-21

Cada tenant pode marcar uma única unidade como Central de redistribuição (Matriz). A
Central não participa da seleção automática, mesmo quando estiver ativa, aceitando
leads ou configurada para distribuição. Leads nela permanecem aguardando a decisão do
Diretor, que pode encaminhá-los a uma unidade ativa e, quando necessário, atribuí-los
diretamente a um corretor elegível. A marca é reversível, auditada e não é inferida
pelo nome da unidade.

## DEC-079 — Notificação oficial ao corretor em toda atribuição de lead

**Estado:** Aceita
**Data:** 2026-08-17

Sempre que um corretor se tornar responsável por um lead — distribuição inicial,
atribuição manual ou redistribuição por SLA — o CRM enfileira o template oficial
`new_lead_broker` no número corporativo da Meta. A atribuição do lead é persistida
antes do efeito externo e nunca é revertida por falha de canal, template ou entrega.

O efeito é idempotente por versão de atribuição e usa o `lead_id` somente no botão
de URL dinâmica; o corpo contém apenas cargo do corretor, nome do corretor, nome do
lead e produto de interesse. A capacidade global já existente de notificação de
atribuição controla também este canal, de forma reversível pelo Super-admin. Cada
mensagem enfileirada fica no ledger de saída e recebe auditoria; reentregas são
tratadas pela outbox existente.

## DEC-077 — Retomada de qualificação pendente por mensagem inbound

**Estado:** Aceita
**Data:** 2026-08-13

Um lead que tenha entrado antes de a IA ser ativada pode iniciar ou retomar a
qualificação na próxima mensagem recebida no WhatsApp oficial, desde que seu
`qualification_status` ainda seja `pending`. Conversas pausadas, assumidas por humano,
opt-out, números internos e leads que já possuem resultado de qualificação permanecem
protegidos e não são reiniciados. Ao concluir os campos exigidos, o motor persiste a
qualificação, encaminha pelo mesmo resolvedor de distribuição e deixa a conversa em
espera humana. A ativação continua dependente dos controles global e do tenant.

## DEC-078 — Segregação de fases entre Qualificação IA e Distribuição Operacional

**Estado:** Aceita
**Data:** 2026-08-14

A esteira de atendimento impõe a segregação estrita entre leads em qualificação por IA e leads prontos para atendimento humano:
- **Aba Qualificações**: Exibe exclusivamente novos leads não atribuídos (`corretorId` nulo) e pendentes (`qualification_status: "pending"`). Leads já distribuídos jamais aparecem nesta aba.
- **Aba Leads Qualificados & Distribuídos e Kanban**: Exibe qualquer lead que já tenha sido distribuído a um corretor (`corretorId` preenchido, mesmo que não tenha qualificação concluída), além dos leads cuja qualificação já foi concluída ou dispensada.
- Ao concluir a qualificação (por IA ou por intervenção manual do gestor/diretor via "Aprovar & Distribuir"), o lead é atribuído, seu estado é atualizado e ele transita atomicamente para a aba de atendimento e o Kanban.

> **DEC-058 — Intake transacional e outbox de efeitos (aceita em 2026-07-28):** o webhook confirma um lead somente após gravar, na mesma transação, a entrega idempotente, o lead, a timeline, auditoria, evento de distribuição e efeitos pendentes. Distribuição e notificações são executadas fora da requisição por outbox com lease, retry e dead-letter; falha externa não recria o lead nem apaga o trabalho. O Super-admin controla o processador e toda exceção permanece rastreável.
>
> **DEC-038 — Processamento resiliente da distribuição (aceita em 2026-07-20):** a distribuição automática usa fila persistente no PostgreSQL e executores idempotentes por rota interna protegida. Locks possuem lease recuperável, falhas transitórias usam backoff configurável e parâmetros iniciais conservadores (lote 25, lease 2 minutos, máximo 8 tentativas) são reversíveis e auditáveis pelo Super-admin. A regra comercial já existente de capacidade, round-robin e SLA não é alterada.

Use este registro para decisões que alteram comportamento, escopo, custo, risco ou
contrato. Uma pendência marcada como **bloqueante** não deve ser implementada por
suposição. Quando decidida, mova para "Decididas" com data, responsável e referência
para ADR se aplicável.

## DEC-051 - Centro de configurações de IA em duas camadas

**Estado:** Aceita
**Data:** 2026-07-23

As configurações que alteram a experiência da corretora ficam em uma aba amigável,
isolada por tenant, editável pelo Diretor, validada no servidor, versionada e auditada.
Provedor, modelo, credenciais, prompt técnico e ativação global permanecem no painel
do Super-admin. Editor de fluxo, RAG, A/B e rollback são etapas posteriores.

## DEC-055 - Comportamento versionado do Agente de Atendimento

**Estado:** Aceita
**Data:** 2026-07-28

O comportamento comercial do agente é um artefato imutável por tenant. O Diretor cria rascunho, executa cenários críticos e publica uma única versão ativa; rollback altera apenas novas conversas. Prompt técnico, modelo, embeddings, capacidade global e rollout permanecem exclusivos do Super-admin. Enquanto a recuperação documental não estiver disponível, o agente não pode afirmar preço, carência, cobertura, rede, promoção ou condição comercial.

## Decididas

## DEC-059 - Seletor de período 7/14/30/90 nas rotas de dados

**Estado:** Aceita
**Data:** 2026-08-03

As rotas do núcleo que exibem dados temporais ganham um único seletor de período
(7/14/30/90 dias) persistido em `?period=N`, uniformizando janeiras agregadas
fixas (all-time, 7d, 30d, 6 meses, mês atual). Janelas operacionais (hoje/ontem,
SLA, horário-do-dia, health de filiais) permanecem fixas. Valores fora da
whitelist caem no fallback de 30 dias — nunca propagam input do cliente. O
Financeiro mantém uma opção `all` (total geral) além do período numérico;
`/leads` filtra lista e contador pela janela. Os KPIs do NOC (conversão, ticket
médio) passam a comparar período atual vs período anterior. Todas as queries
respeitam o escopo multi-tenant do papel.

## DEC-052 - Proteção contra saturação de conexões do banco

**Estado:** Aceita
**Data:** 2026-07-23

O cliente de banco mantém um limite pequeno por processo, fecha conexões ociosas
rapidamente e aceita `DB_POOL_MAX` como parâmetro operacional entre 1 e 10. O padrão
do runtime serverless continua sendo uma conexão; a imagem Docker auto-hospedada usa
duas conexões, pois o processo é longo e atende navegações concorrentes. Durante o
build estático o limite temporário é maior para permitir os workers de geração. O
proxy usa uma cache de cinco segundos somente para a consulta de identidade da
sessão; permissões e dados de negócio continuam sempre sendo consultados e validados
no servidor. O objetivo é evitar que prefetch/navegação de duas máquinas consuma o
limite do projeto Supabase. Qualquer aumento acima de duas conexões exige medição de
capacidade do pooler e configuração explícita de `DB_POOL_MAX` no orquestrador.

## DEC-053 - Início seguro do agente de atendimento

**Estado:** Aceita
**Data:** 2026-07-27

Na primeira entrega do agente de atendimento, respostas automáticas só podem ser
enviadas após uma mensagem inbound no canal oficial do WhatsApp. Um lead recebido por
landing page pode ter a sessão preparada e uma próxima ação criada para o corretor,
mas não recebe mensagem automática até que exista consentimento aplicável e um template
Meta aprovado. A regra é reversível por tenant e pela capacidade global, e seus bloqueios
e transições devem ser auditados.

## DEC-054 - Autonomia limitada do agente no CRM

**Estado:** Aceita
**Data:** 2026-07-27

No MVP, o agente pode executar automaticamente apenas operações de baixo risco,
idempotentes e previamente autorizadas: preencher campos permitidos, adicionar tags e
criar ou atualizar tarefas de retorno. Alterar status, responsável ou encaminhar uma
conversa para uma fila humana exige confirmação explícita de um corretor autorizado.
Toda intenção, confirmação, execução, recusa e falha é auditada. A permissão depende da
capacidade global, da configuração do tenant e do registro individual da ferramenta.

> DEC-041 — Documentos são opcionais e podem ser vinculados ao lead, cliente, titular ou dependente. O checklist orienta o atendimento, mas nunca bloqueia distribuição, conversão ou pós-venda. Arquivos usam armazenamento privado, acesso temporário autorizado, auditoria e exclusão lógica.

| ID | Decisão | Estado | Evidência |
|---|---|---|---|
| DEC-000 | O desenvolvimento começa sem instalar dependências adicionais. | Aprovada — 2026-07-11 | Solicitação de preparação do projeto |
| DEC-007 | App Router é o padrão; Server Actions servem mutações internas e Route Handlers, integrações/webhooks. | Aprovada | Arquitetura §6 |
| DEC-008 | Atualização manual de tabelas é obrigatória; scraping é complementar e não bloqueia o MVP. | Aprovada | RF030–032, roadmap |
| DEC-009 | WhatsApp no MVP é abertura controlada do WhatsApp Web; inbox/API oficial ficam para fase posterior. | Aprovada | RF060–063 |
| DEC-010 | Não há trial; acesso depende de pagamento confirmado. | Aprovada | RF092 |
| DEC-013 | shadcn via MCP, Unlumen UI e `transitions-dev` são a fundação obrigatória para decisões de UI e motion. | Aprovada — 2026-07-11 | Solicitação do projeto |
| DEC-014 | Controles e estilos repetíveis devem usar componentes e tokens compartilhados; variações locais só podem existir para composição única. | Aprovada — 2026-07-11 | Solicitação do projeto |
| DEC-015 | shadcn é obrigatório para primitivas de UI; `dashboard-01` é a base de dashboards e Unlumen complementa estados e feedback animados. | Aprovada — 2026-07-11 | Solicitação do projeto |
| DEC-025 | CorreTop adota evolução modular Plugin First: domínios expõem use cases públicos; páginas e Workspace são hosts; plugins não acessam banco; comunicação entre módulos usa eventos; toda capacidade é multi-tenant, auditável, governável e preparada para feature flags. A migração será incremental, começando por Lead e Financeiro. | Aprovada — 2026-07-15 | Solicitação do projeto |

| DEC-026 | O pós-venda distingue data de registro, início de vigência, valor aprovado e evidência da operadora; cancelamento nunca desconta valores automaticamente. A janela de chargeback é configurável por tenant, inicia em 90 dias e toda alteração é auditada. | Aprovada como política de segurança — 2026-07-16 | Simulação ponta a ponta e solução de beneficiários |
| DEC-027 | No estouro do SLA de primeiro contato, o owner anterior é removido antes de qualquer nova atribuição. Leads originados pelo Diretor usam a fila central da corretora mãe: tentam outro corretor elegível na unidade e, se não houver, retornam à fila central para nova distribuição. Leads originados pelo Gestor permanecem na fila da unidade para distribuição manual. A origem é persistida, toda transição é auditada e o corretor que perdeu o SLA é excluído da tentativa imediata. | Aprovada — 2026-07-16 | Solicitação do usuário; implementação de `feedback-sla` e distribuição |
| DEC-028 | Notificações operacionais devem ser publicadas por um serviço central com registro in-app/Realtime e push coordenados. Cada capacidade possui uma chave global reversível controlada pelo Super-admin; quando desativada, nenhum dos dois canais é emitido para o evento. O catálogo e a auditoria da configuração são obrigatórios. | Aprovada — 2026-07-16 | Solicitação do usuário; correção de toast junto com push |
| DEC-027A | Emenda de 2026-09-08 à DEC-027: qualquer retomada automática por SLA usa o mesmo ciclo sequencial da DEC-049. O owner anterior é removido e passa a contar como tentativa consumida; Diretor e Gestor não desviam para distribuição manual enquanto existir corretor elegível ainda não tentado. A intervenção manual só ocorre após esgotamento do ciclo ou quando não há caminho automático utilizável. Esta emenda prevalece sobre o fallback manual descrito originalmente na DEC-027. | Aprovada — 2026-09-08 | Solicitação do usuário; unificação da redistribuição automática |
| DEC-027B | Emenda de 2026-09-10 à DEC-027/027A: no estouro do SLA sem primeiro contato, o owner atual não é removido antes da escolha. O motor seleciona outro corretor ativo, disponível, escalado quando aplicável e com telefone utilizável, exclui o owner atual e persiste a troca diretamente de um corretor para o outro. Se não houver substituto elegível ou a escrita concorrente falhar, mantém o owner atual e alerta a gestão; `queued` e `unassigned` não são estados intermediários permitidos nesse handoff. A troca reinicia o SLA, incrementa a redistribuição, é auditada e dispara o aviso oficial de novo lead. O kill switch global de SLA do Super-admin permanece aplicável. | Aprovada — 2026-09-10 | Solicitação do usuário; nenhum lead órfão durante redistribuição por SLA |

## DEC-033 — WhatsApp Cloud API oficial com Embedded Signup

**Estado:** Aceita
**Data:** 2026-07-16

O CorreTop migra de OpenWA para a Cloud API oficial da Meta em etapas. `communication_channels` é o domínio do canal; o webhook confirma assinatura HMAC e resolve o tenant pelo `phone_number_id`. Diretor conecta/pausa canais do seu tenant, Super-admin controla a capacidade global e OpenWA permanece apenas como fallback reversível durante a transição. Tokens são cifrados em repouso e nunca chegam ao frontend.

## DEC-034 — Motion de navegação governado e sem sobreposição de rotas

**Estado:** Aceita
**Data:** 2026-07-19

As rotas do aplicativo usam a integração experimental de View Transitions do Next.js para transições curtas entre snapshots do navegador. A rota anterior e a nova não coexistem no DOM do aplicativo, evitando o efeito de tela dividida. A capacidade é reversível pela chave global `feature_interface_motion_enabled`, administrada exclusivamente pelo Super-admin e auditada em `platform_audit_logs`. A preferência `prefers-reduced-motion` sempre prevalece. Tabelas, filas e métricas não recebem animação de entrada ou reordenação; nelas só são permitidas transições de estado de baixo impacto, como hover e foco.

**Estado de implementação — 02/10/2026:** o wrapper experimental de transições de rota permanece removido (ajuste de 30/07), sem reintroduzir snapshots ou sobreposição. O controle existente governa o movimento local dos componentes reutilizáveis. Sua leitura pública expõe apenas esse booleano, sem dados de tenant, e ocorre após hidratação para não bloquear o layout pelo banco. Falha na leitura mantém a interface estática e utilizável; a preferência de movimento reduzido continua prioritária. A escrita administrativa e sua auditoria não mudaram.

**Emenda — 18/11/2026:** os valores de movimento passam a ter uma fonte só (`src/components/arc/motion-tokens.ts`), com as variáveis CSS e os conjuntos JS antigos como apelidos e um teste de sincronia. O controle passa a juntar três sinais: `prefers-reduced-motion`, a preferência "Menos animação" do app (`html[data-reduce-motion]`) e esta chave; o resultado continua em `html[data-interface-motion]` e é lido por `useMotionAllowed()`. A interface começa com movimento ligado e só desliga quando a leitura da chave responde desligada ou falha. Tabelas: a primeira carga da rota pode entrar em cascata curta; filtro, ordenação, paginação e reordenação seguem sem animação de entrada. Métricas não contam do zero ao abrir; só o valor que muda com a tela aberta rola (nível 2 de `FEEDBACK.md`). A transição de rota volta só por CSS em `template.tsx`, sem View Transition (plano `docs/implementations/active/2026-11-18-refinamento-movimento-areas.md`).

## DEC-035 — Serviço Fastify isolado para evidência e evolução da Cloud API

**Estado:** Aceita
**Data:** 2026-07-20

O CorreTop usa `services/whatsapp-api` como fronteira Fastify separada para chamadas da Graph API que exigem credenciais privadas da Meta. O CRM não chama a Meta pelo navegador: uma Server Action restrita ao Super-admin e governada pela capacidade global encaminha o pedido ao Fastify usando segredo interno. O serviço recebe somente a solicitação autorizada, usa o token da Meta localmente e devolve ao CRM apenas o resultado seguro. A infraestrutura do Fastify é implantada separadamente da Vercel; Embedded Signup, templates e armazenamento de tokens por WABA continuam como fases explícitas.

## DEC-069 — Captação manual de Meta Lead Ads com credencial técnica central

**Estado:** Aceita
**Data:** 2026-07-29

Enquanto o OAuth/Embedded Signup de Marketing não estiver liberado, cada cliente compartilha manualmente sua Página e ativos com o portfólio empresarial do AncoraHub. A plataforma mantém um único token técnico de Usuário do Sistema somente no ambiente privado; nenhum tenant envia, armazena ou visualiza esse segredo. O Diretor mapeia a Página autorizada para seu tenant e, opcionalmente, para uma unidade. O webhook assinado resolve a empresa exclusivamente pelo `page_id`, busca o `leadgen_id` no servidor e cria o lead pelo intake transacional existente. Uma Página só pode pertencer a um tenant por vez; pausar a fonte interrompe novas captações e preserva histórico. O Super-admin controla a capacidade global por `feature_meta_lead_ads_enabled`, com auditoria.

## DEC-070 — Autorização guiada de ativos Meta para piloto

**Estado:** Aceita
**Data:** 2026-07-30

Lead Ads deixa de solicitar token ou identificadores técnicos ao Diretor. A plataforma exibe somente o nome do parceiro, Business ID e suporte; depois de o cliente compartilhar ativos na Meta e liberar o app Corretop API Oficial em Acesso a Leads, o servidor descobre ativos usando a credencial técnica central. O Diretor seleciona uma ou mais Páginas e elas entram na fila central do tenant. A descoberta é permitida apenas para tenants explicitamente habilitados no piloto pelo Super-admin; cada confirmação revalida a seleção contra a Meta e é auditada. WhatsApp permanece em trilha independente.

## DEC-071 — Inscrição automática de Página para Meta Lead Ads

**Estado:** Aceita
**Data:** 2026-08-05

Após validar que a Página foi compartilhada e ainda está visível à credencial técnica central, a ativação no AncoraHub inscreve o aplicativo Corretop API Oficial no evento `leadgen` pelo servidor. A fonte local só é criada ou reativada quando a Meta confirma a inscrição. O Diretor não recebe, informa ou visualiza token; a falha externa interrompe a ativação, preserva a configuração anterior e é apresentada sem segredos.

## Pendentes bloqueantes

| ID | Decisão necessária | Impacto | Dono sugerido |
|---|---|---|---|
| DEC-001 | Definir máquina de estados do funil: transições permitidas, reabertura e quem pode executá-las. | **Decidida** — 2026-07-20 | ADR-001; implementation in lead-status-constants.ts, change-lead-status.ts, lead-status-selector.tsx |
| DEC-002 | Definir round-robin: ordem inicial, desempate, comportamento quando não há elegível, limite de carga e reatribuição. | Distribuição e SLA. | Produto/Operação |
| DEC-003 | Definir SLAs: duração, fuso, dias úteis/corridos, pausa e política de notificação/redistribuição. | Jobs, alertas e fila. | Operação |
| DEC-004 | Definir comissão: moeda, percentual/base, vigência de regra, estorno/cancelamento e arredondamento. | Motor financeiro e relatórios. | Financeiro/Produto |
| DEC-005 | Definir matriz LGPD: base legal, texto/versionamento de consentimento, retenção, exclusão/anonimização e responsáveis. | Segurança e conformidade. | Jurídico/Produto |
| DEC-006 | Resolvido pela DEC-128: reengajamento pontual de lead frio não atribuído via template oficial FIRST_CONTACT, com opt-out, janela de envio e bloqueios definidos. | Comunicação e LGPD. | DEC-128 |
| DEC-011 | Definir planos comerciais, limites, cobrança, tolerância e provedor de pagamento. | Billing e bloqueio. | Negócio |
| DEC-012 | Definir política de filial: gestores multi-filial, fallback de distribuição e visibilidade consolidada. | Permissões e relatórios. | Produto |

## DEC-042 — Contingência de cron no Vercel Hobby

**Estado:** Contingência temporária; upgrade urgente pendente
**Data:** 2026-07-21

O plano Vercel Hobby aceita somente uma execução diária de cron. Para manter o deploy de produção publicável enquanto o upgrade não é realizado, o CorreTop usa `0 3 * * *` em `vercel.json`. Essa execução não atende o SLA de distribuição automática; a fila permanece persistida e pode ser processada pelo Super-admin.

O critério para encerrar a contingência é migrar para Vercel Pro ou para um executor externo autorizado e restaurar `*/2 * * * *`, validar duas execuções consecutivas e confirmar o processamento de um lead de teste sem intervenção manual.

## Pendentes não bloqueantes para o MVP inicial

| ID | Decisão necessária | Observação |
|---|---|---|
| DEC-020 | Provedor de banco, storage e autenticação. | Avaliar e instalar somente quando a fundação técnica for iniciada. |
| DEC-022 | Estratégia de PWA e push. | Requer escopo de browser e políticas de permissão. |

## Decisões registradas durante a implementação

| ID | Decisão | Estado | Evidência |
|---|---|---|---|
| DEC-023A | White-label usa nome, logo e uma cor primária por tenant; o servidor valida hex e assets, o shell calcula foreground legível e a alteração é auditada. | Aprovada — 2026-07-13 | Settings, AppShell e sidebar |
| DEC-024 | TOTP é opcional por usuário; ativação e desativação exigem senha, login aceita aplicativo autenticador ou código de recuperação e a geração de novos códigos invalida os anteriores. | Aprovada — 2026-07-13 | Better Auth two-factor, /settings e /2fa |
## DEC-029 — Onboarding contextual por rota

Estado: aprovada em 2026-07-16. A apresentação é persistida por tenant, usuário e rota; o Super-admin pode desativar globalmente ou reiniciar o conjunto de rotas de um usuário. A operação gera auditoria.

## DEC-030 — Lembrete de feedback configurável por tenant com push

Estado: aprovada em 2026-07-16. O lembrete de feedback agora opera com intervalo configurável por tenant (default 30 min), máximo de tentativas (default 5), e flags independentes para push e toast. O job roda a cada N minutos em vez de 1x/dia. Quando o limite de tentativas é excedido, a urgência da mensagem escala. O push respeita a capacidade global DEC-028.

## DEC-031 — Catálogo oficial global com extensão privada por corretora

**Estado:** Aceita
**Data:** 2026-07-16

O CorreTop manterá uma base oficial global de operadoras, planos, tabelas e versões comerciais, publicada exclusivamente pelo Super-admin. Cada corretora pode manter uma extensão privada para acordos exclusivos, isolada pelo seu `tenant_id` e administrada somente pelo Diretor. A consulta de cotação usará um resolvedor único que combina itens oficiais publicados, visíveis por padrão a todos os tenants e sujeitos apenas a ocultações explícitas por tenant/unidade, com itens privados do próprio tenant.

Tabelas comerciais serão versionadas e vigentes; registros históricos devem manter snapshot e referência da versão utilizada. Importação assistida por IA poderá gerar propostas de alteração, mas jamais publicar ou alterar o catálogo sem revisão explícita do Super-admin.

**Consequência:** o CRUD legado por tenant permanece apenas como adaptador de migração. Nenhum consumidor novo deve consultar as tabelas legadas diretamente.

## DEC-032 — Termos públicos de uso e responsabilidade do CRM

**Estado:** Aceita como versão operacional
**Data:** 2026-07-16

O CorreTop disponibilizará uma rota pública de termos que explica o uso permitido do CRM, a responsabilidade da corretora sobre seus usuários e dados de clientes, os limites da plataforma e orientações gerais de proteção de dados. O texto não substitui contrato, política de privacidade específica, definição formal de controlador/operador nem revisão jurídica. A versão jurídica definitiva exigirá identificação da pessoa jurídica, canal de privacidade e política de retenção aprovados.

## ADR-001 — Máquina de estados do funil de leads

**Estado:** Aceita
**Data:** 2026-07-20
**Decisor:** Engenharia (implementação)

### Contexto

O funil de leads não tinha transições formalizadas. O seletor de status permitia qualquer combinação de status ativo, o que levava a pipelines inconsistentes (ex: pular de "Em Atendimento" para "Em Análise" sem enviar cotação). Além disso, a opção "Convertido" aparecia no seletor mas era bloqueada no backend com erro, criando UX confusa.

### Decisão

1. **Transições sequenciais forçadas:** O pipeline segue ordem estrita: `new → distributed → in_contact → quote_sent → negotiation → documentation_pending → under_analysis → converted`. Cada status só avança para o próximo válido.

2. **Conversão exclusiva via registerSale:** O status "converted" não pode ser definido manualmente. Ele é atribuído automaticamente por `registerSaleAction()` ao registrar uma venda (que cria client, sale, activeCustomer e commissionSchedule atomicamente).

3. **Perda permite reabertura:** De qualquer status ativo pode ir para "lost". Ao reabrir de "lost", pode voltar para qualquer status ativo (gestor/diretor).

4. **Validação server + client:** O mapa `VALID_TRANSITIONS` em `lead-status-constants.ts` é consumido tanto pelo server (`change-lead-status.ts`) quanto pelo client (`lead-status-selector.tsx`).

### Consequências

- Código morto para conversão em `change-lead-status.ts` foi removido (linhas 183-226 originais).
- A enum `lead_interaction_type` ganhou o valor `service_started` para representar início de atendimento (antes usava `whatsapp_msg`).
- A tabela `leads` ganhou coluna `updatedAt` para rastrear modificações.
- `assumeLeadForInvestigation` continua saltando o pipeline para status `under_analysis` — é uma ação de gestão legítima.
## DEC-043 — Armazenamento privado dos documentos de atendimento

**Estado:** Substituída por DEC-069
**Data:** 2026-07-21

Documentos de leads e clientes não serão gravados no sistema de arquivos local do deploy.
O upload usará bucket privado do Supabase Storage, acessado somente no servidor com
`SUPABASE_SERVICE_ROLE_KEY` e `SUPABASE_DOCUMENTS_BUCKET`. Downloads continuam passando
pela rota autenticada e escopada. Se a configuração estiver ausente, o upload retorna
503 com orientação clara e não cria registro incompleto.
## DEC-044 - Conversao condicionada a confirmacao de venda

**Estado:** Aceita
**Data:** 2026-07-21

O status `converted` nao sera alterado por um seletor de status nem por uma acao parcial.
Ao solicitar a conversao, o CRM abre um dialogo com os dados da venda. A conversao so
ocorre quando a acao de servidor valida apolice, vigencia, valor, titular/beneficiarios,
documento aprovado da operadora e permissoes do usuario. Em caso de falha, o lead
permanece no status anterior e o formulario informa a pendencia.

## DEC-045 - Canal oficial corporativo e outbox assíncrono

**Estado:** Aceita
**Data:** 2026-07-22

O produto inicial terá um único canal oficial de WhatsApp por tenant, conectado
pela matriz. Canais por unidade permanecem compatíveis no schema, mas não ficam
expostos no Embedded Signup até uma decisão específica. Envios de negócio usam
modelos aprovados, ledger idempotente e processamento assíncrono; o cron do Vercel
Hobby serve apenas como recuperação diária, não como garantia de latência.
## DEC-046 — Fallback de texto para convites de primeiro acesso

- **Status:** aprovado
- **Decisão:** quando o template oficial de convite pelo WhatsApp falhar de forma não transitória, o outbox cria uma segunda tentativa idempotente de mensagem de texto com o link direto de primeiro acesso.
- **Proteções:** o link é montado no worker a partir do token cifrado; nenhum token ou corpo da mensagem é registrado em logs; o fallback é limitado ao propósito `brokerInvitation`, mantém escopo do tenant e permanece auditável.
- **Limitação conhecida:** a Meta pode rejeitar texto fora de uma janela de atendimento válida. Nessa situação o acesso continua criado e o link manual exibido no CRM é a recuperação oficial.

## DEC-047 — Marketing e Financeiro como jobTitle com capacidades estendidas

**Estado:** Aceita
**Data:** 2026-07-22

Marketing e Financeiro permanecem como `jobTitle` (cargo exibido), não como `role` (papel de segurança). O `role` (director/manager/broker) continua definindo as permissões base; o `jobTitle` concede capacidades adicionais via `JOB_TITLE_CAPABILITIES`.

### Separação formalizada dos quatro conceitos

| Conceito | Coluna/Atributo | Finalidade |
|---|---|---|
| Cargo exibido | `jobTitle` | Função descritiva exibida na interface |
| Papel de segurança | `role` | Permissões base (director/manager/broker) |
| Escopo de filial | `branchId` | Unidade operacional a que o usuário pertence |
| Capacidade operacional | `hasCapability(role, permission, jobTitle)` | Permissão combinada (role base + capacidades do cargo) |

### Mudanças implementadas

1. `JOB_TITLE_CAPABILITIES` em `permissions.ts` — mapeia capacidades extras por jobTitle:
   - `marketing`: `importar_planilhas`, `importar_leads_meta`, `ver_importacoes_meta`, `acessar_leads`
   - `finance`: `acessar_financeiro`, `ver_fluxo_caixa`, `ver_resultado_corretor`, `ver_taxas_custos`, `ver_relatorios_financeiros`, `ver_cronograma_repasses`, `exportar_relatorios`, `ver_comissao_propria`, `ver_comissao_equipe`
2. `hasCapability(role, permission, jobTitle)` — nova função que combina role base + jobTitle
3. `requireCapability(context, permission)` — função server-side que valida a capability combinada
4. Removidos hardcoded `jobTitle === "marketing"` bypasses em `marketing-import/actions.ts`, `bulk-import.ts`, `marketing/importacoes/page.tsx` — substituídos por `hasCapability`
5. Plugins (`PluginContext`) agora incluem `jobTitle` para verificação de permissão
6. Sidebars (`corretop-sidebar`, `corretor-sidebar`, `corretop-financeiro-sidebar`) usam `hasCapability` com jobTitle

### Efeitos colaterais conhecidos

- Rotas de restrição por função no `dashboard/layout.tsx` e sidebars continuam usando `jobTitle` diretamente (são decisões de UI/navegação, não de permissão).
- O escopo de dados de leads (`leads/page.tsx`, `leads/[id]/page.tsx`) continua usando `jobTitle` para definir visibilidade (decisão de escopo, não de permissão).

## DEC-048 — Catálogo de capacidades e cargos especializados

**Estado:** Aceita  
**Data:** 2026-07-22

O núcleo continuará com os papéis de segurança `director`, `manager` e `broker`.
Marketing, Financeiro, Operações e Suporte são cargos exibidos com capacidades
estendidas e escopo derivado da sessão. Compliance/Privacidade e Auditoria/Qualidade
ficam planejados até existir uma matriz de leitura com deny-by-default para ações
operacionais. A ativação e desativação de funcionalidades deverá ser feita por um
catálogo persistido, com dependências, escopo e auditoria do Super-admin.

O plano executável e o inventário de capacidades estão em
`docs/access-control-capability-plan.md`.

## DEC-049 — Atribuição de Leads por Oferta em 2 Etapas via WhatsApp com Resposta Rápida

**Estado:** Aceita  
**Data:** 2026-07-22

O CorreTop adota o fluxo de ofertas em duas etapas para distribuição de novos leads por WhatsApp:
1. **Oferta Privada (`new_lead_broker`):** O nome do lead e o produto de interesse podem ser enviados no primeiro template com o botão de aceite. O telefone e os demais dados de contato do cliente não são expostos antes do aceite.
2. **Confirmação Atômica com Row Locking:** O clique no botão aciona a transação no servidor (`SELECT FOR UPDATE`), que garante que apenas o primeiro corretor elegível assuma o lead.
3. **Template de Confirmação (`lead_assignment_confirmed`):** Enviado somente após confirmação do aceite, com o link direto para o atendimento no CRM (`https://corretop.vercel.app/leads/{{lead_id}}`).
4. **Rotação Sequencial até Aceite:** existe no máximo uma oferta ativa por lead. Recusa, expiração ou impossibilidade de enfileirar a oferta consome aquela tentativa e devolve o lead imediatamente ao mesmo motor, que escolhe o próximo corretor elegível ainda não tentado. O lead permanece sem `corretorId` durante todo esse ciclo e só ganha owner após aceite atômico. A distribuição manual é o fallback terminal somente quando todos os corretores elegíveis foram tentados sem aceite ou quando não existe caminho automático utilizável sob as regras canônicas da fila.
5. **Resiliência e Fallbacks:** Todos os 4 modelos contam com geradores automáticos de mensagens de texto alternativas caso a entrega do modelo oficial falhe. Toda transição é registrada nos logs de auditoria.

**Emenda aprovada em 2026-09-10:** a oferta em duas etapas continua sendo a regra para leads novos. Para um lead já atribuído cujo SLA de primeiro contato venceu, a DEC-027B prevalece: o owner atual é mantido até a confirmação transacional de outro corretor elegível, evitando qualquer estado intermediário sem responsável.
## DEC-050 - Qualificação inicial opcional por IA no canal oficial

**Estado:** Aceita  
**Data:** 2026-07-23

O CorreTop pode iniciar uma sessão curta de qualificação para novos leads quando o
motor de IA global, o canal Meta Cloud do tenant e a capacidade
`feature_ai_whatsapp_qualification_enabled` estiverem ativos. A sessão é única por
lead, guarda apenas respostas operacionais, não solicita documentos/segredos e pode
ser transferida ao atendimento humano. O envio usa o mesmo outbox idempotente do
WhatsApp; texto fora da janela da Meta pode ser rejeitado até que um template inicial
seja aprovado. Desativar a capacidade interrompe novas sessões sem apagar histórico.
## DEC-056 — Qualificação como porta de distribuição inteligente

**Estado:** Aceita
**Data:** 2026-07-28

O Qualification Engine é a única autoridade para o estado, score e resultado da
qualificação. A IA somente propõe ou extrai dados; o servidor valida os campos do
perfil publicado, persiste o resultado e registra auditoria. Quando a capacidade
estiver ativa, leads concluídos ou que solicitarem humano entram na fila de
distribuição por job idempotente. A política prioriza plantão ativo, ranking
configurável, menor carga e tempo sem novo lead. O Diretor pode excluir corretores;
o Super-admin pode desligar as capacidades sem apagar histórico. Ao assumir, o CRM
pausa a automação e não oferece envio de mensagens; somente Diretor ou Gestor pode
retomar a IA.

## DEC-059 — Fila geral central para leads sem unidade resolvida

**Estado:** Aceita
**Data:** 2026-07-28

Um lead aceito cujo canal ou regra de entrada não determine uma unidade entra na
fila geral central do tenant, sem atribuição automática a corretor. O Diretor é
responsável por encaminhá-lo para uma unidade; após esse encaminhamento, o Gestor
pode direcioná-lo dentro do escopo da própria unidade. Essa ordem preserva o
isolamento entre unidades e evita que um Gestor visualize uma fila central de
outra unidade. Cada encaminhamento deve manter o motivo e o ator em auditoria.

## DEC-060 — Titularidade operacional de exceções de intake e outbox

**Estado:** Aceita
**Data:** 2026-07-28

O Diretor é o dono primário das exceções centrais de intake, distribuição e
outbox. O Gestor atua apenas sobre exceções de leads de sua unidade. O prazo
operacional inicial é de até 30 minutos para uma exceção P0 e até o fim do dia
útil para uma P1; o alerta e qualquer reprocessamento permanecem auditados e
idempotentes.

## DEC-061 — Cobertura mínima e arquivamento de plantões

**Estado:** Aceita
**Data:** 2026-07-28

Plantões permanecem regras semanais recorrentes por unidade e fila. Cada regra define
um mínimo de corretores escalados, com valor inicial de um. A cobertura inferior ao
mínimo cria uma pendência operacional visível, mas não bloqueia a distribuição aos
corretores já elegíveis. A remoção de um plantão é arquivamento reversível: a regra
sai da seleção de distribuição, as atribuições ativas ligadas a ela são inativadas e
o histórico permanece disponível para auditoria. Exceções por data não fazem parte
desta versão.

## DEC-062 — Criação coordenada de plantões em múltiplas unidades

**Estado:** Aceita
**Data:** 2026-07-28

O Diretor pode selecionar mais de uma unidade ao criar um plantão. A operação cria uma regra independente por unidade e fila, em uma única transação. Cobertura, escala, edição, arquivamento e auditoria permanecem locais a cada regra; o Gestor continua limitado à própria unidade. Unidade sem fila ativa bloqueia toda a criação antes da gravação.

## DEC-057 — Liberação global auditável do Centro de Treinamento

**Estado:** Aceita
**Data:** 2026-07-28

O Centro de Treinamento do Agente permanece desativado por padrão e só pode ser
liberado pelo Super-admin em **Configurações da Plataforma → IA e treinamento**.
A alteração atualiza `feature_agent_training_center_enabled`, registra o ator e o
valor na auditoria de plataforma e invalida as telas de configuração. A liberação
global não concede escopo extra: Diretores continuam restritos ao próprio tenant e
ao fluxo de versões publicado.

## DEC-063 — Integração manual temporária da Meta por tenant

**Estado:** Aceita
**Data:** 2026-07-28

Enquanto o Embedded Signup não for a rota principal, o Diretor pode conectar manualmente a conta Meta de sua corretora por um assistente guiado. O servidor deriva o tenant e valida WABA, número e token pela Graph API antes de ativar o canal; o token é cifrado no registro do canal e nunca volta ao navegador, logs ou auditoria. App Secret, verify token e chave de cifra permanecem variáveis privadas do ambiente AncoraHub, pois são compartilhados pelo app oficial e não podem ser cadastrados pelo cliente. IDs de página, conta de anúncios, pixel e dataset são isolados por tenant, auditados e preparados para sincronização futura. O Super-admin mantém o kill switch global existente.

## DEC-064 — Cargos personalizados delegáveis por tenant

**Estado:** Aceita
**Data:** 2026-07-29

Diretor, Gestor e Corretor continuam perfis de sistema imutáveis. O Diretor pode criar
cargos personalizados no próprio tenant a partir de capacidades explicitamente
delegáveis. Um cargo substitui as capacidades herdadas do papel legado enquanto a
feature estiver ativa; ele nunca concede privilégios de Super-admin, gestão de
filiais, gestão financeira ou elevação de acesso. O piloto exige flag global e
liberação por tenant, preserva o fallback legado ao ser desligado e audita criação,
edição, atribuição e arquivamento.

## DEC-066 — Escopo de unidade para cargos administrativos

**Estado:** Aceita
**Data:** 2026-07-29

Gestor e Corretor continuam perfis operacionais e exigem vínculo com uma única
unidade ativa. Cargos administrativos personalizados podem ser criados com
abrangência **Geral da empresa** ou **Uma unidade**. No primeiro caso, o membro
não precisa de unidade; no segundo, o servidor exige e valida uma unidade do
mesmo tenant. O cargo padrão Marketing é geral por padrão, mas o Diretor pode
criar uma variante local de Marketing quando a operação pedir. A abrangência
limita permissões elegíveis, nunca amplia acesso de Diretor, e toda alteração
permanece auditável dentro do piloto de cargos personalizados.

## DEC-067 — Temporadas de desempenho e reinício preservam histórico

**Estado:** Aceita
**Data:** 2026-07-29

O ranking comercial usa temporadas por tenant como recorte temporal. Somente uma temporada pode estar ativa; o Diretor pode preparar rascunhos, ativar um ciclo e reiniciar o ranking. Reiniciar nunca apaga ou reescreve resultados: encerra o ciclo atual com o motivo auditado e inicia uma nova temporada. Premiações são regras de reconhecimento registradas por colocação; não iniciam pagamento, comissão ou qualquer obrigação financeira automaticamente. Metas existentes permanecem a fonte oficial dos objetivos comerciais e não são duplicadas pelo módulo de desempenho.

## DEC-068 — Perfil administrativo de membro respeita unidade e carteira

**Estado:** Aceita
**Data:** 2026-07-29

O perfil administrativo de um membro é uma visão de supervisão, não uma página pública ou uma área de autoatendimento. Diretor pode consultar qualquer membro do próprio tenant. Gestor só pode consultar membro com vínculo na própria unidade, e todas as métricas e listas do perfil recebem o mesmo filtro de unidade. A rota não distingue membro inexistente de membro fora do escopo, evitando revelar a estrutura de equipe. Cada consulta autorizada é registrada na auditoria; o Super Admin pode desativar globalmente a capacidade sem apagar histórico.

## DEC-069 — Armazenamento privado unificado no Cloudflare R2

**Estado:** Aceita
**Data:** 2026-08-03

O armazenamento persistido de binários do CorreTop passa a usar um único bucket privado Cloudflare R2, na classe Standard. O banco mantém a autoridade sobre metadados, vínculos e autorização; documentos são servidos somente pela rota autenticada do servidor. Como o ambiente ainda não contém objetos a preservar, o bucket Supabase Storage não terá cópia histórica. O prefixo `documents/<tenantId>/` assegura a organização física, mas não substitui a autorização derivada da sessão, tenant, unidade e carteira. A capacidade tem kill switch global `feature_r2_storage_enabled`, controlado e auditado pelo Super-admin, sem apagar objetos ou registros.

## DEC-070 — Workspace do Corretor como home operacional reversível

**Estado:** Aceita
**Data:** 2026-08-03

`/dashboard` permanece a única entrada por papel. Para Corretores, a capacidade
`feature_broker_workspace_enabled` troca a visão legada pelo Workspace operacional;
desativá-la restaura a visão anterior sem apagar dados. A prioridade é calculada no
servidor por fatos persistidos e ordem determinística: mensagem aguardando resposta,
SLA vencido/em risco, tarefa vencida, retorno, lead novo, cotação, documentos e
estagnação. A central `/conversas` continua a única experiência de chat. Sem canal
oficial disponível, o sistema não simula envio interno: mantém o fluxo auditado para
o WhatsApp autorizado. O Super-admin controla a capacidade globalmente e cada
alteração fica em `platform_audit_logs`.

## DEC-071 — Perfil comercial PF/PJ e Kanban único

**Estado:** Aceita
**Data:** 2026-08-05

O CRM mantém um único funil, com a mesma máquina de estados já aprovada. Novos
cadastros empresariais usam `PJ`; o valor histórico `PME` continua legível e é
agrupado como PJ. Uma empresa é sempre pertencente ao tenant, vinculada por CNPJ
normalizado quando disponível, e não concede acesso novo a um corretor. O Kanban é
somente uma visualização operacional desse funil: não cria etapas paralelas, não move
uma venda manualmente para convertida e preserva as validações, timeline e auditoria
do serviço de status existente. O Super-admin pode desligar a visualização comercial
pela configuração global sem apagar empresas ou leads.

## DEC-072 — Interface operacional simplificada como padrão reversível

**Estado:** Aceita
**Data:** 2026-08-10

A experiência operacional simplificada é o padrão para todas as empresas. Ela reduz
informações simultâneas sem remover dados, permissões ou regras comerciais: uma ação
frequente permanece visível e o restante aparece no contexto necessário. O
Super-admin pode desligar a capacidade para toda a plataforma ou devolver uma empresa
específica ao layout anterior. Ambas as alterações são auditadas; o fallback não exige
migração nem remove histórico.

## DEC-073 — Governança individual centralizada no detalhe da empresa

**Estado:** Aceita
**Data:** 2026-08-10

Configurações da plataforma mantêm apenas controles globais e dados técnicos
compartilhados. Liberações que dependem de uma empresa, incluindo piloto de Facebook
Lead Ads, exceção de interface operacional e piloto de cargos personalizados, ficam
na página individual do tenant. O Super-admin continua sendo a única autoridade para
essas alterações; cada ação valida a empresa no servidor, registra auditoria de
plataforma e pode ser revertida sem excluir histórico. Uma liberação individual não
substitui nem ignora o kill switch global correspondente.

## DEC-074 — Conexão Meta canônica para aquisição e atribuição comercial

**Estado:** Aceita
**Data:** 2026-08-12

A integração de Marketing e Lead Ads passa a ter uma única conexão canônica por
corretora. A conexão confirma explicitamente os ativos autorizados da empresa e
persiste campanhas, conjuntos, anúncios, formulários, atribuição e snapshots de
performance no tenant. A captação atual por Página permanece como fallback de
transição, mas não pode descobrir coleções globais com credencial compartilhada.

O roteamento resolve apenas a fila pelo ativo mais específico disponível e sempre
delegará elegibilidade, capacidade, SLA e escolha do corretor ao motor central de
distribuição. A transição é reversível por capacidade global e preserva capturas e
histórico. Eventos de conversão para a Meta ficam preparados, mas permanecem
desabilitados até consentimento, contrato de dados e homologação explícita.

## DEC-075 — Drenagem imediata e escopada do intake Meta

**Estado:** Aceita
**Data:** 2026-08-13

Depois de persistir com sucesso um lead recebido por `leadgen`, o webhook da Meta
pode executar uma drenagem curta dos efeitos e do job de distribuição daquele
mesmo `tenant_id` e `lead_id`. O processamento nunca busca ou executa trabalho de
outra corretora e o cron diário continua sendo a recuperação de leases, retries e
itens que não puderam ser concluídos no request. Uma falha nessa drenagem não
altera o aceite do webhook, não recria o lead e fica rastreável pela outbox.

## DEC-076 — Ativação server-side do número após Embedded Signup

**Estado:** Aceita
**Data:** 2026-08-13

A confirmação de posse do número permanece exclusivamente no cadastro hospedado
pela Meta. Ao receber o `FINISH`, o CRM valida os IDs retornados, persiste o canal
como pendente e conclui o registro da Cloud API no servidor com PIN de seis dígitos
gerado aleatoriamente, cifrado em repouso e nunca retornado ao navegador ou aos logs.
Somente a resposta bem-sucedida da Meta marca o canal como operacional; falhas ficam
auditadas, bloqueiam envio e oferecem uma nova tentativa segura ao Diretor. Conexões
anteriores são identificadas como não verificadas até essa confirmação, sem apagar
histórico. O kill switch global da Cloud API continua sendo a autoridade reversível.

## DEC-077 — Sinais de atualização por usuário sem replicação direta de tabelas

**Estado:** Aceita
**Data:** 2026-08-13

O CRM não utilizará `postgres_changes` no navegador para dados operacionais. A sessão
da aplicação é resolvida pelo Better Auth, portanto uma assinatura direta ao Realtime
do Supabase não deve ser tratada como autorização de leitura de linhas do tenant.

As notificações passam a publicar somente um sinal sem conteúdo pessoal em um tópico
opaco, derivado no servidor de tenant, usuário e segredo de aplicação. Ao receber o
sinal, o navegador consulta os detalhes pela API interna autenticada. Há reconciliação
lenta quando a aba está visível e propagação local entre abas. A capacidade pode ser
desativada globalmente pelo Super-admin; persistência de notificação e Web Push não
falham se o Realtime estiver indisponível.
## DEC-093 — Exclusão governada de históricos de conversa e acesso temporário a filas

**Decisão aprovada em 2026-09-09 e ampliada em 2026-09-10.** O Diretor pode excluir o histórico de qualquer conversa do WhatsApp pertencente ao próprio tenant, independentemente de vínculo com lead, cliente ou integrante da equipe. O Gestor continua limitado a conversas sem esses vínculos. A exclusão remove somente as mensagens armazenadas no CRM; lead, cliente, perfil de equipe, convite e demais registros operacionais permanecem intactos. O servidor deriva tenant e papel da sessão, normaliza o telefone, revalida os vínculos e registra auditoria por identificador irreversível, sem telefone ou conteúdo. Uma chave global do Super-admin pode interromper novas exclusões sem alterar o histórico existente.

A definição de filas fica temporariamente exclusiva do Diretor. Gestor não recebe a aba nem seu conteúdo e uma URL direta para `view=filas` retorna à matriz de roteamento; Supervisor continua sem acesso administrativo à Central de Distribuição. As demais operações autorizadas de acompanhamento não são ampliadas por esta decisão.

Para `/vendas`, a navegação principal passa a antecipar o payload parcial, exibir estado imediato de carregamento e evitar a segunda consulta da mesma população usada apenas para somar receita. A otimização não altera escopo, filtros ou regra de cálculo.

## DEC-094 — Importação de corretores reutiliza o onboarding e a outbox oficiais

**Decisão aprovada em 2026-09-09.** A criação manual e a importação CSV de membros exigem somente nome e telefone; e-mail, CPF e unidade são opcionais quando o fluxo permitir unidade padrão. Cada cadastro válido cria um perfil `INVITED` e um convite de uso único, sem ativar usuário ou associação antes do aceite. Quando o e-mail não vier no cadastro, o próprio convidado deve defini-lo no primeiro acesso. Como a identidade Better Auth possui e-mail globalmente único, o onboarding não pode reutilizar uma identidade já existente nem substituir sua credencial; o e-mail escolhido precisa estar livre antes da ativação.

O convite usa exclusivamente o propósito `brokerInvitation`, resolvido para o template Meta `broker_first_access`, com idempotência por convite e entrega gradual pela outbox oficial existente. O processamento nunca usa WhatsApp pessoal. Links de templates Meta legados podem conter placeholders codificados antes ou depois do token; a entrada pública remove somente os sufixos/prefixos conhecidos e mantém a validação pelo hash como autoridade. A entrega automática exige o token cifrado recuperável: o worker não pode usar `invitationId` como substituto do token nem enviar fallback sem um token válido.

**Emenda aprovada em 2026-09-18.** A regra de identidade nova continua valendo
para um e-mail que ainda possui vínculo no tenant. Quando um membro foi excluído,
a exclusão remove somente o vínculo e preserva a identidade global; um novo convite
no mesmo tenant pode reutilizar essa identidade sem vínculo local. Identidades
ativas mantêm a credencial existente. Identidades desativadas entram como
reativação pendente e só são ativadas, com a nova senha escolhida, quando o
convidado conclui o onboarding. A reativação é registrada em auditoria.

## DEC-095 — Autoridade de membro é derivada do vínculo ativo do tenant

**Decisão aprovada em 2026-09-10.** A identidade global pode conservar vínculos
históricos inativos, mas somente um vínculo ativo pode compor o contexto de
autorização. Mais de um vínculo ativo continua sendo uma inconsistência negada
até existir uma escolha explícita de tenant.

Alterações de papel, cargo ou unidade atualizam o vínculo no servidor, geram
auditoria e revogam as sessões do membro para impedir autoridade obsoleta.
Exclusões removem o vínculo do tenant e revogam sessões, sem apagar a identidade
global que possa ser usada por outro tenant.

**Emenda aprovada em 2026-09-11.** Um Diretor vinculado a uma unidade pode editar
os dados, o cargo e o perfil de acesso de outro Diretor vinculado à mesma unidade.
A exceção não permite autoedição, alvo geral ou de outra unidade, mudança de unidade,
desativação ou exclusão do outro Diretor.

**Emenda aprovada em 2026-09-18.** Um Diretor pode editar, desativar e excluir
outro Diretor do mesmo tenant, mesmo que estejam vinculados a unidades diferentes
ou que o alvo tenha escopo geral. A autoedição permanece bloqueada. O servidor
revalida o vínculo ativo dentro do tenant antes de aplicar a alteração; mudanças
de autoridade continuam auditadas e revogam as sessões do alvo, enquanto a
exclusão remove somente o vínculo do tenant e revoga as sessões.

## DEC-096 — Importação de leads usa a fila e o motor canônico de ofertas

**Decisão aprovada em 2026-09-10.** O seletor da importação CSV mostra filas ativas
gerais do tenant e filas da unidade escolhida. Filas manuais permanecem visíveis para
contexto, mas não podem ser selecionadas para distribuição automática. O servidor
revalida a fila por tenant, estado, exclusão, modo e unidade; identificadores enviados
pelo navegador nunca concedem escopo.

Cada lead importado é gravado sem `corretorId`, preserva `queueId` e entra no job
idempotente de distribuição. O fluxo não escolhe um corretor por atalho: cria no
máximo uma oferta por vez pelo WhatsApp oficial, avança entre os elegíveis da fila em
recusa, expiração ou canal indisponível e só grava o owner após aceite atômico. A
execução imediata é limitada ao lote operacional do processador; o restante permanece
persistido para recuperação, respeitando janela comercial, capacidade e controles do
Super-admin já existentes.

**Emenda aprovada em 2026-09-10.** O toggle da fila prevalece sobre a habilitação
global para decidir a passagem pela IA. Quando `aiQualificationEnabled` estiver
desativado na fila selecionada, o lead importado nasce `qualified` e com a etapa de
qualificação `COMPLETED`; o job de distribuição é enfileirado e tentado imediatamente,
sem criar sessão de IA nem permanecer em `pending`.

**Emenda aprovada em 2026-09-10.** Uma importação para unidade operacional ativa
liga `autoDistribute` e reativa a política de distribuição do escopo exato da fila,
com auditoria. Unidade com recebimento pausado e Central de redistribuição são
recusadas antes da criação de qualquer lead. O executor recorrente recupera estados
`queued` e `unassigned`; ao esgotar todos os corretores sem aceite, abre novo ciclo
automático após o intervalo do job, preservando as ofertas anteriores. A atribuição
definitiva continua dependendo do aceite atômico e o kill switch global do
Super-admin continua prevalecendo.

**Emenda aprovada em 2026-09-10.** A área de leads sem atribuição oferece uma
recuperação administrativa em lote. Diretor pode reenfileirar o tenant e Gestor
somente a própria unidade. Leads em qualificação, perdidos, convertidos ou
desqualificados não entram na ação. O comando não escolhe nem grava um corretor:
ele reabre o trabalho idempotente e a atribuição continua ocorrendo somente após
o aceite atômico de uma oferta válida. A solicitação gera auditoria e permanece
sujeita à janela operacional, elegibilidade, canal corporativo e kill switch.
## DEC-098 — Central de distribuição como autoridade operacional

**Estado:** Aceita
**Data:** 2026-09-11

Recebimento da unidade, auto-distribuição, papel da unidade, filas, regras de
roteamento, elegibilidade, plantões, SLA e recuperação pertencem à Central
`/distribuicao`. Filiais e Configurações exibem somente o estado e apontam para
essa central; não oferecem mutações concorrentes. Se a unidade primária não
possuir corretor elegível, o motor tenta a próxima unidade ativa permitida pela
política, mantendo a ordem e registrando o motivo.

## DEC-099 — Produção Coolify com frontend e API em VPSs separadas

**Decisão aprovada em 2026-09-14.** O AncoraHub não usa mais a Vercel em produção.
O frontend Next.js é executado pelo Coolify em uma VPS própria e a API Fastify,
incluindo integrações, webhooks, WAHA e workers, é executada pelo Coolify em uma
VPS separada. A comunicação entre as camadas é HTTPS autenticado, com secrets
configurados por serviço. Deploy, health check, observabilidade e rollback devem
identificar cada serviço independentemente; referências anteriores à Vercel são
históricas e não devem orientar novas implementações.

## DEC-100 — WAHA restrito à conexão pessoal do corretor

**Decisão aprovada em 2026-09-15.** O tenant oficial não usa WAHA para envio,
fallback, cadências ou notificações internas. Templates, mensagens automáticas,
convites, ofertas, atribuições e reatribuições passam exclusivamente pela
outbox da API oficial Meta. O WAHA fica restrito à conexão pessoal do corretor
e à sincronização autorizada de mensagens, sem transformar mensagens recebidas
em leads ou iniciar distribuição.

Registros antigos da outbox com rota WAHA são normalizados para `meta_only` no
próximo processamento; nenhum envio corporativo é feito pelo relay. O endpoint
de compatibilidade `/api/internal/cron/whatsapp` aponta para o worker oficial
para que o scheduler do Coolify não produza 404 durante a migração. Cadências
WAHA corporativas e configurações de fallback são recusadas no servidor e a
recusa de uma oferta libera atomicamente o lead para a fila, sem manter o
corretor como proprietário.

## DEC-105 — Escopo explícito e opt-in para desqualificados no roteamento

**Decisão aprovada em 2026-09-16.** A Matriz de roteamento passa a comunicar
explicitamente que o destino é condicionado pelos filtros de entrada. Origem/canal,
plano, cidade e status são filtros combináveis; quando um filtro está vazio, ele
aceita qualquer valor. Campanha, anúncio e formulário Meta permanecem sob o
resolvedor de entrada de Filas e campanhas, que é a fonte de verdade para a
atribuição de mídia.

Leads com `qualificationStatus=disqualified` (incluindo o alias legado
`not_qualified`) exigem seleção explícita do status `disqualified` para corresponder
a uma regra. Sem essa seleção, a regra não pode enviá-los para sua fila, unidade ou
grupo de corretores. A mudança é aplicada no resolvedor determinístico e no
simulador, preservando regras existentes para os demais status.

## DEC-106 — Modo manual por regra de roteamento

**Decisão aprovada em 2026-09-16.** Cada regra pode operar em modo de oferta
automática ou ação manual. No modo manual, o lead ainda é encaminhado ao destino
da regra — inclusive todas as unidades ativas — mas não recebe oferta nem corretor;
fica sem proprietário aguardando uma ação explícita da gestão. O modo automático
preserva o ciclo normal de elegibilidade, oferta, aceite e redistribuição por SLA.
O modo é persistido na própria regra, auditável e deve ser consumido pelo ponto
único de distribuição antes de ser liberado em produção.

## DEC-107 — Plantão com múltiplos dias da semana

**Decisão aprovada em 2026-09-16.** O formulário de criação de plantão pode
selecionar um ou mais dias da semana. Cada combinação de unidade, fila e dia gera
uma regra independente na mesma transação; `unit_duty_schedules` continua com um
único `day_of_week` para preservar o resolver diário, a cobertura, a escala e a
auditoria locais. A edição permanece por regra, sem alterar plantões de outros dias.
A vigência continua sendo o intervalo de datas em que a recorrência semanal é válida.

## DEC-101 — Proteção contra drenagem tardia da outbox

**Decisão aprovada em 2026-09-15.** Mensagens oficiais que permanecerem em
`queued` ou `pending` além do prazo configurado pelo Super-admin não podem ser
enviadas retroativamente. O worker cancela esses registros com código seguro,
registra auditoria e preserva o histórico. O padrão é 24 horas e o limite
administrativo é de 1 a 168 horas. Ofertas de novo lead também são revalidadas
no momento do envio: somente ofertas ainda ativas e não expiradas podem chegar
ao corretor. Uma oferta recém-criada é processada pelo próprio identificador da
outbox, sem esperar atrás de mensagens antigas; o cron continua como recuperação
de falhas transitórias. O caminho de atribuição manual segue a mesma entrega
exata. A limpeza de pendências antigas não roda durante uma entrega exata, para
que a fila crítica não seja bloqueada por auditoria de um lote histórico.

## DEC-108 — Retenção global de leads desqualificados

**Decisão aprovada em 2026-09-16.** O Diretor pode ativar uma chave global por
tenant para manter leads com `qualificationStatus=disqualified` em espera, sem
oferta automática a corretor, independentemente da origem, unidade ou fila. A
chave nasce desligada para preservar o comportamento atual. Uma regra de
roteamento criada explicitamente em modo manual e com o status `Desqualificado`
selecionado é a única exceção: ela pode encaminhar o lead para ação humana, sem
transformar a retenção global em distribuição automática. A alteração da chave
é auditada e o motor aplica a decisão antes de criar ofertas.

## DEC-109 — Continuidade de distribuição fora do horário de plantão

**Decisão aprovada em 2026-09-18.** Filas com plantões selecionados passam a
declarar explicitamente o comportamento quando nenhuma dessas escalas está
ativa: usar a disponibilidade normal da unidade (`unit_roster`), aguardar o
próximo plantão (`wait_next_duty`) ou encaminhar para uma fila de contingência
(`fallback_queue`). Filas novas usam `unit_roster` por padrão para evitar que a
operação pare; filas legadas também recebem esse padrão contínuo. O modo
`wait_next_duty` continua disponível quando a gestão quiser exclusividade
estrita. Fila de contingência é validada no servidor dentro do mesmo tenant, não pode
ser a própria fila nem formar ciclos e cada encaminhamento é auditado. O
processador também acorda jobs adiados assim que detecta um plantão ativo, sem
relaxar unidade, disponibilidade, capacidade ou elegibilidade do corretor.

## DEC-111 — Confirmação de ativação no mesmo canal do convite

**Decisão aprovada em 2026-09-21.** Depois que o primeiro acesso concluir a
transação de ativação, o CRM enfileira uma confirmação idempotente com o link de
login. O outbox reutiliza o canal e o número de destino registrados na mensagem
de convite; se esse canal não estiver mais disponível, o aviso não troca
silenciosamente para outro número e fica auditado como indisponível. A mensagem
é configurável em `/qualificacao?tab=meta_templates`, com uma versão livre
segura como padrão e template Meta aprovado como contingência quando a janela de
atendimento não estiver aberta. O Super-admin pode desligar o comportamento pela
flag `feature_broker_account_activation_notice_enabled`.

## DEC-110 — Plantão global por corretora

**Decisão aprovada em 2026-09-18.** Novos plantões são regras globais do tenant:
não recebem unidade, fila ou prioridade na criação e abrangem corretores escalados
em todas as unidades. As filas continuam sendo a autoridade para selecionar quais
leads podem usar um plantão por origem, enquanto a escala mantém a unidade real de
cada corretor para autorização e distribuição. Plantões legados com unidade/fila
continuam compatíveis até serem editados. O arquivamento permanece reversível e a
exclusão permanente é uma ação separada, confirmada e auditada.

## DEC-112 — Destinatários completos para comunicação interna com corretores

**Decisão aprovada em 2026-09-22.** A aba `/conversas?tab=corretores` deve
listar todos os perfis de corretor elegíveis do tenant, mesmo quando ainda não
existe uma mensagem no histórico. Isso inclui membros ativos e convites pendentes
com telefone; perfis desativados, arquivados ou fora da filial do Gestor ficam
fora da lista. O disparo em massa usa exatamente essa população, mas o servidor
revalida os IDs, o tenant, a filial e o papel antes de enfileirar cada mensagem.
O envio continua na outbox oficial Meta, com auditoria do lote e sem depender de
um contato recebido anteriormente.

## DEC-113 — Capacidade rígida por fila e remoção manual de atribuição

**Decisão aprovada em 2026-09-23.** O limite configurado em uma fila é rígido e
independente por fila: contam-se os leads operacionais ativos do corretor naquela
fila, e a oferta deve reservar a vaga de forma serializada para impedir estouro
sob concorrência. Se todos os corretores elegíveis estiverem no limite, o lead
permanece aguardando na fila, sem atribuição acima da capacidade. Diretor e Gestor
podem remover a atribuição de um lead ainda operacional mesmo após o início do
atendimento; etapa, horários e histórico são preservados, ofertas/jobs pendentes
são cancelados e a operação fica em `manual_hold`, sem reentrada automática. Só
uma ação manual retoma a distribuição. Leads perdidos, convertidos, arquivados ou
excluídos não podem ter a atribuição removida. A ação grava evento e auditoria;
o controle operacional existente do Super-admin continua podendo pausar o motor.

## DEC-114 — Comprimento mínimo da senha no primeiro acesso

**Decisão aprovada em 2026-09-23.** No fluxo `/primeiro-acesso`, a senha definida
pelo novo membro deve ter ao menos 3 e no máximo 128 caracteres. A regra é
idêntica no formulário e na validação do servidor. Esta decisão não muda os
limites de recuperação de senha, aceite de convites em fluxos distintos ou
acessos administrativos. O mínimo menor facilita a ativação, mas reduz a
resistência de senhas curtas; recomenda-se que o membro escolha uma senha mais
longa e exclusiva.

## DEC-115 — Destino de links de convite indisponíveis

**Decisão aprovada em 2026-09-23.** Links de convite expirados, inclusive os
marcados como `EXPIRED` pelo job de limpeza ou cujo registro já tenha sido
removido, redirecionam para `/login`. Convites ainda pendentes e dentro da
validade continuam no fluxo de primeiro acesso. Convites aceitos, revogados ou
substituídos permanecem com a mensagem de link indisponível; token ausente ou
inválido mantém a mensagem de acesso inválido.

## DEC-116 — Reatribuição manual pelo plantão ativo da fila

**Decisão aprovada em 2026-09-23.** Quando o lead pertence a uma fila com um ou
mais plantões vinculados ativos no horário atual e correspondentes à origem do
lead, o drawer não permite trocar a unidade e oferece todos os corretores com
vínculo ativo no tenant e escala ativa nesses plantões, mesmo que sejam de outras
unidades. A unidade e a fila do lead permanecem inalteradas; somente o corretor
responsável muda. O servidor revalida tenant, acesso ao lead, fila, horário,
origem e escala no momento da atribuição. Sem plantão correspondente ativo, a
reatribuição permanece limitada à unidade atual do lead.

## DEC-117 — Balanceamento automático entre unidades elegíveis

**Decisão aprovada em 2026-09-23 por solicitação do Diretor.** Quando uma entrada
automática puder ser atendida por mais de uma unidade ativa e permitida pela fila
e pela política, o motor escolhe a unidade com menos leads não arquivados e não
excluídos no tenant. A leitura de volume e a reserva da unidade acontecem sob
lock transacional por tenant para impedir que workers concorrentes reutilizem o
mesmo retrato de carga. O balanceamento é aplicado antes da escolha do corretor;
regras com uma única unidade, campanhas explicitamente direcionadas e atribuições
manuais continuam respeitando seu destino. O balanceamento não move leads já
recebidos e não promete igualdade em períodos com conjuntos elegíveis diferentes.

## DEC-118 — Escolha de aceite na atribuição manual individual

**Decisão aprovada em 2026-09-23 pelo Diretor.** Ao atribuir individualmente um
lead sem corretor, Diretor/Gestor escolhem entre vincular diretamente e enviar uma
oferta de aceite. A opção direta confirma o owner sem WhatsApp de aceite, mas
mantém a notificação interna/push. A opção de oferta cria uma oferta exclusiva
para o corretor selecionado, com `new_lead_broker` e prazo igual ao valor
`slaFirstContactMinutes` configurado para redistribuição. O prazo do SLA de
primeiro contato após o aceite continua valendo normalmente; o toggle de
redistribuição após falta de primeiro contato não desativa o retorno de uma oferta
recusada, expirada ou definitivamente não entregue. Nesses casos, a oferta é
encerrada de forma idempotente, o owner provisório só é liberado se ainda pertencer
àquela tentativa e o lead volta ao motor normal. Falha transitória permanece na
outbox até recuperação/expiração. O escopo é somente atribuição individual de lead
sem owner; alterações de owner, lote e distribuição automática preservam seu
comportamento. Um kill switch global do Super-admin controla a nova escolha e sua
alteração é auditada.

## DEC-119 — Confirmação de presença para elegibilidade no plantão

**Decisão aprovada em 2026-09-23.** Quando o Super-admin habilita a feature
global, cada corretor escalado recebe pelo template Meta aprovado
`plantao_confirm_presence` um lembrete 30 minutos antes da ocorrência. O link
abre uma tela pública de confirmação com token aleatório, e a confirmação fica
presa ao tenant, ao vínculo individual da escala e à data local daquela
ocorrência. Só corretores que confirmaram uma ocorrência ainda vigente entram
na elegibilidade automática ou na lista de reatribuição manual desse plantão.
A confirmação própria abre 30 minutos antes do início e pode ser feita até 20
minutos após o início da ocorrência. Depois desse limite, só a gestão pode
liberar manualmente o corretor; a liberação vale até o fim da mesma ocorrência
e nunca libera semanas futuras. Sem elegíveis, o lead continua aguardando ou usa
somente a contingência que a fila já configurou. A tela de detalhes do plantão
exibe status individual e horário confirmado. A alteração do kill switch pelo
Super-admin é auditada. A flag nasce desligada para preservar filas existentes
até que a aprovação do template, a migration e a agenda sejam validadas.

**Complemento aprovado em 2026-10-21:** a tolerância de 20 minutos se aplica a
todas as autoconfirmações, inclusive ao link do lembrete e ao envio de foto no
app. O limite é inclusivo; tentativas posteriores informam ao corretor que
procure o supervisor. A liberação manual da gestão não muda.

## DEC-120 — WAHA da empresa como canal da diretoria com os corretores

**Decisão aprovada em 2026-09-25.** A DEC de 2026-09-15 (Meta como único canal
oficial do tenant) continua valendo para toda notificação oficial — templates,
ofertas, atribuições, convites e automações. Além dela, cada tenant pode ter
**um** número próprio conectado por QR via WAHA, gerenciado só pelo Diretor em
`/integrations/whats_alt`, com um único propósito: a conversa da diretoria com
os corretores. A conexão usa as mesmas rotas do relay que a conexão pessoal do
corretor (`/internal/waha/connections…`), sem compartilhar código ou registro
com ela (`waha_numbers` com `scope = tenant`, sessão `tenant_<hash>`).
Desconectar para e apaga a sessão no WAHA. Mensagens recebidas nesse número de
quem não é corretor/equipe são ignoradas e nunca viram lead. A sessão
`ancora-d47a4d41-38df8c71`, criada em 11/09 e nunca pareada, foi encerrada no
WAHA e removida (~100 eventos de status por hora sem uso).

Início da transição (mesma data): o Diretor pode escolher, por aviso ao
corretor, que ele saia pelo número da empresa com uma mensagem livre de
Qualificação (`tenant_channel_routing_<tenant>`). Avisos elegíveis: novo lead
atribuído, lead atribuído (aceite), lead indisponível, oferta expirada,
lembrete de feedback, lembrete de tarefa e conta ativada. Ficam na Meta a
oferta de lead (aceite pelo botão do template), a confirmação de presença e o
convite de primeiro acesso (links com token). A linha da outbox guarda também
o recurso Meta: se o número da empresa estiver desconectado ou o WAHA falhar,
o aviso segue pela Meta automaticamente.


## DEC-121 - Reatribuição manual de atendimento iniciado

Aprovada pelo usuário em 2026-09-25: permitir transferir manualmente um lead em atendimento para outro corretor elegível, reiniciando atendimento e SLA e preservando todo o histórico. A redistribuição automática continua protegida enquanto o atendimento está iniciado. Reutilizar o controle global feature_lead_management_actions_enabled, validado no servidor, e os parâmetros de SLA do tenant. Registrar os responsáveis anterior/novo e os marcadores anteriores de atendimento; encerrar tentativas abertas antigas na mesma transação.

Complemento de 2026-09-25 (DEC-120): com o número da empresa conectado, todo
texto livre para um corretor — digitado no chat da diretoria ou disparo de
mensagem livre — sai por ele por padrão, com a Meta como fallback. Templates
Meta só saem pelo número quando o aviso foi roteado explicitamente.

## DEC-123 — Tipos configuráveis e escala mensal de plantões

Decisão aprovada pelo usuário em 2026-09-26: os tipos de plantão são configurados
por corretora e servem somente para classificar e exibir a escala; não alteram
roteamento de leads nem elegibilidade de corretores. Plantões antigos podem ficar
sem tipo. O teto de corretores por plantão é opcional e nulo significa ilimitado,
preservando a operação existente. A escala mensal usa cotas por corretor e período
explícito; a geração produz rascunho determinístico, revisável e ajustável, e não
notifica nem entra em vigor até publicação explícita. Publicação precisa ser
atômica, auditável e idempotente. Ocorrências datadas não serão confundidas com o
roster semanal canônico; o runtime só as consumirá por integração explícita e
validada. A capacidade fica atrás de controle global reversível pelo Super-admin.

Atualização de implementação (2026-09-26): ocorrências publicadas ficam em
`duty_roster_assignments` marcadas com `duty_date` e `monthly_plan_id` (migration
0161), porque confirmação de presença e resolvedores dependem dessa tabela; a
escala semanal e suas checagens ignoram linhas datadas. Num dia publicado, o
plantão usa somente os corretores publicados em todas as unidades; plantão
publicado sem ninguém mantém a escala semanal. Com a flag desligada o runtime
ignora as linhas datadas. Plantão global gera uma ocorrência por data (não uma
por unidade). Somente o Diretor gera, ajusta e publica; Gestor consulta a própria
unidade. Uma publicação por corretora e mês (índice único parcial).

Simplificação de uso (2026-09-26): a aba Plantões é guiada por um único mês. A
lista mostra os plantões que acontecem nele, por dia da semana, e explica os de
fora (terminou, começa depois, vigência vazia) com "Estender até o fim do mês".
A escala mensal começa pela escolha dos plantões do mês (com "Novo plantão"
pré-preenchido para o mês), depois cotas e proposta. O formulário fala em
"Repete toda semana a partir de / até (opcional)" e o campo Tipo saiu da tela
(o dado é preservado). Datas de vigência passam a ser dias de São Paulo: "até"
inclui o dia informado; antes eram lidas como meia-noite UTC e o último dia
terminava às 21h da véspera (e a data encolhia a cada salvar).

Regra padrão (2026-09-26, decisão do usuário): um plantão dura um dia, o dia
escolhido. "Novo plantão" cria por datas: um período vira vários plantões de um
dia, cada um com a etiqueta da sua data; "Repetir toda semana" é opção
secundária. Plantões de uma data só são editados por um único campo "Data" e não
exibem histórico de outras ocorrências. A aba Plantões é um calendário do mês
(passado apagado, hoje destacado, ↻ para regras semanais). O conflito de horário
passou a considerar a vigência: um plantão já encerrado não bloqueia outro no
mesmo dia da semana e horário.

Contagem mensal (2026-09-27, decisão do usuário): o indicador da aba Plantões
conta datas distintas com plantão no mês, incluindo datas encerradas. Regras
semanais contribuem com cada data em que ocorrem; múltiplas regras na mesma data
contam apenas um dia. A indicação de dias sem cobertura segue a mesma unidade.

## DEC-124 — Histórico por ocorrência encerrada do plantão

Aprovada pelo usuário em 2026-09-26: o fim de um turno encerra somente a ocorrência
da data local, nunca a regra semanal que volta a operar no dia configurado. Cada
ocorrência encerrada permanece consultável com os leads distribuídos e o corretor
registrado no momento da atribuição. Eventos de ofertas futuras preservam a data e
o identificador do plantão quando a correspondência é única; registros anteriores
sem vínculo explícito podem ser reconstruídos pela fila e janela temporal, sempre
marcados como estimados. A consulta é escopada por tenant/unidade e reversível pelo
Super-admin, sem apagar os eventos.


## DEC-122 - Renovar convite de ativação no reenvio manual

Aprovada pelo usuário em 2026-09-25: o reenvio manual deve gerar e enviar novo convite quando não existir convite válido. Resolver o membro pelo vínculo ou perfil, preservando cargo e unidade; permitir convites vencidos ou revogados sem exigir novo cadastro. Contas já ativadas ou desabilitadas não são reativadas por esse fluxo. Tokens pendentes anteriores são substituídos; auditoria, prazo de 72h e controle do Super-admin são obrigatórios.

## DEC-125 — WAHA oficial para os avisos operacionais da equipe, com reserva Meta

**Decisão aprovada pelo usuário em 2026-09-27.** Amplia a DEC-120 e substitui,
para os avisos à equipe, a regra "Meta como único canal" da DEC-100. Os avisos
operacionais a membros da equipe (novo lead, lead prestes a expirar, lembretes,
atribuição, expiração, tarefa) saem **por padrão pelo número WAHA da empresa**,
com **reserva automática pelos templates aprovados da Meta**. Se o WAHA for
desligado, o número for banido/desconectado ou o envio falhar, o aviso volta ao
comportamento normal: template Meta aprovado. Cada aviso tem liga/desliga
próprio, e "desligado" significa **não enviar** (registrado como pulado), nunca
trocar de canal por baixo. Uma única função decide cada envio e devolve
enviar/pular/bloquear com motivo. A oferta de lead por WAHA exige que o aceite
funcione sem o botão do template (link seguro para o CRM); até isso existir ela
permanece na Meta. Convite de primeiro acesso e confirmação de presença (links
com token) permanecem só na Meta. A conexão pessoal WAHA do corretor não muda.

## DEC-126 — Motor novo de qualificação como base do atendimento por IA

**Decisão aprovada pelo usuário em 2026-09-27.** O motor novo (máquina de estados
em `src/features/ai-agent`, com agente de IA, follow-ups e passagem para humano)
passa a ser a base; o motor antigo de perguntas fixas (`ai-qualification/service`,
ativo hoje porque `feature_qualification_engine_enabled = false`) sai depois de
validação lado a lado. A troca é gradual e reversível pela mesma chave, com
testes de caracterização antes e verificação contínua depois, para não causar
erros no atendimento em produção.

## DEC-127 — Fluxos de atendimento por fila, versionados, com editor visual

**Decisão aprovada pelo usuário em 2026-09-27.** Cada fila escolhe um fluxo de
atendimento (um por vez). Fluxos têm rascunho, simulador e versão publicada; a
versão publicada roda até outra ser publicada. Cada lead pertence a uma única
execução, registrada passo a passo, com chave de idempotência por etapa. Blocos:
início, enviar mensagem, enviar e aguardar resposta (com tempo limite), condição
(sempre com "senão"), agente de IA, aguardar, transferir, atualizar lead e
encerrar. O editor visual usa `@xyflow/react` (MIT). O primeiro fluxo publicado
reproduz o comportamento atual, para que ligar o motor não mude o atendimento.
Plano e fases em `docs/implementations/active/2026-09-27-motor-atendimento.md`.

## DEC-128 — Reativação única de lead frio ainda não atribuído

**Decisão aprovada pelo usuário em 2026-09-30.** O sistema pode reabrir a conversa
de qualificação de leads frios que concluíram a qualificação e continuam sem
corretor. O envio ocorre uma única vez por lead, duas horas após
`qualificationCompletedAt`, somente de segunda a sexta, entre 08:00 e 18:00 no
fuso `America/Sao_Paulo`; se o prazo cair fora da janela, aguarda o próximo
horário permitido. A automação nasce ativa, pode ser desligada pelo Super-admin
(chave global auditada) e por tenant.

O envio usa exclusivamente um template Meta aprovado vinculado ao evento
`FIRST_CONTACT`, sem texto livre ou fallback; se não houver recurso aprovado na
WABA ativa, o envio é bloqueado e auditado. Lead atribuído, desqualificado,
encerrado, removido manualmente da distribuição, arquivado/excluído ou com
opt-out não recebe follow-up. Resposta com lead ainda sem corretor reabre a
qualificação; ofertas pendentes são canceladas antes da retomada. Resposta após
atribuição não volta à IA e recebe no máximo uma confirmação de que um corretor
entrará em contato. Opt-out interrompe automações futuras.

O detalhe compartilhado do lead para Diretor/Gestor também mostra o motivo
registrado quando a gestão assumiu o lead para investigação, lendo a interação
existente e auditando o acesso; nenhuma coluna redundante é criada. Execução em
`docs/implementations/active/2026-09-30-cold-lead-reactivation.md`.

## DEC-129 — Central de qualidade e origem dos leads

**Aplicada em 2026-10-01 a partir da solicitação do usuário.** A leitura analítica
usa a coorte de entrada do período e os estados atuais persistidos no lead. A
temperatura é somente `qualificationStatus` (`hot`, `warm`, `cold`); demais estados
permanecem sem temperatura. `qualificationScore` não será tratado como probabilidade
de venda nem usado para recalcular a classe. Conversão e primeiro contato são
resultados atuais da coorte, sem alegar snapshot histórico da temperatura.

A atribuição de mídia usa IDs Meta persistidos por tenant; nomes são rótulos e IDs
ausentes permanecem não atribuídos. Fila e corretor representam o vínculo atual,
não o histórico de redistribuição. Idade aparece em faixas, sem telefone/e-mail no
drill-down analítico; todas as consultas derivam tenant, unidade, equipe e carteira
da sessão. A visão fica em `?tab=quality` no Dashboard unificado e é controlada pela
capability global auditada `feature_reporting_center_enabled`. Investimento/CPL/CPA
ficam fora até existir sincronização de gasto real da Meta.

## DEC-130 — Cadastro desativado pode integrar a escala de plantão

**Aprovada pelo usuário em 2026-10-02**, incluindo explicitamente cadastros
desativados. Incluir, mover e planejar um corretor na escala não requer cadastro
ativo nem disponibilidade online. Exige vínculo existente no tenant, papel/cargo
de corretor, unidade compatível, permissão de gestão, horário e capacidade válidos.
Contas pendentes de cadastro continuam fora; exclusão do vínculo remove a
elegibilidade para novas inclusões. A escala não reativa usuário ou vínculo e
não libera recebimento de leads: o motor mantém suas verificações de atividade,
disponibilidade, presença e demais regras operacionais.

A política nasce habilitada e é reversível pelo Super-admin através de
`feature_duty_inactive_brokers_enabled`, com auditoria da configuração e das
alterações de escala. Desativá-la restaura a exigência de cadastro ativo para
novas inclusões/edições/publicações, sem apagar escalas existentes.

## DEC-131 - Fila compartilhada entre plantoes simultaneos

**Confirmada pelo usuario em 2026-10-05.** Uma fila pode atender por dois ou
mais plantoes ativos no mesmo horario. A distribuicao considera a uniao dos
corretores elegiveis e o ranking existente de menor carga na ocorrencia
(`receivedInDuty`), aplicando falta, pausa, presenca, pacing e limites por
plantao. A atribuicao registra o `dutyScheduleId` responsavel; se o corretor
estiver em mais de um plantao, prevalece a ocorrencia em que confirmou presenca.
Paginas, contadores, gavetas, exportacoes e historico filtram pelo plantao
registrado. Plantoes inativos ficam fora. Ofertas e leads existentes mantem
compatibilidade por meio de colunas nullable; sem backfill de historico.

## DEC-132 - Corretor em mais de um plantao no mesmo horario

**Confirmada pelo usuario em 2026-10-05.** Um corretor pode estar escalado em
dois ou mais plantoes simultaneos, incluindo plantoes da mesma fila e de
unidades diferentes. A escala semanal deixa de bloquear a sobreposicao de
horario do mesmo corretor (`assertNoOverlap` passa a avisar, sem impedir o
save) e registra evento auditavel `duty_roster_assignment.overlap_allowed`
com quem criou, quando e qual corretor/plantao. No plano mensal, a
sobreposicao do mesmo corretor deixa de bloquear a publicacao e permanece
como aviso na revisao. A distribuicao continua com o comportamento DEC-131:
o corretor aparece uma vez na uniao das escalas ativas e o sistema escolhe a
ocorrencia representativa (presenca confirmada vence; senao, id
deterministico), com carga (`receivedInDuty`) e limite
(`maxLeadsPerBroker`) contados apenas pela ocorrencia representativa - o
limite segue por ocorrencia. Acoes: auditar, configurar e desativar pelo
Super-admin permanecem obrigatorios.

## DEC-133 — Transferência manual entre unidades e corretores

**Confirmada pelo usuário em 2026-10-06.** Nas ações manuais de reatribuição
individual, transferência de carteira na equipe e envio em lote para unidade,
o Diretor ou Gestor autorizado pode escolher qualquer unidade ativa e apta a
receber leads dentro do próprio tenant. Para atribuição direta individual, a
unidade é escolhida antes do corretor; o corretor deve ter vínculo ativo no
tenant e pertencer à unidade escolhida, mas disponibilidade, pausa, agenda,
escala, capacidade da fila e rota de campanha não restringem essa ação. A
atribuição atualizada define `branchId` e a fila padrão ativa da unidade; os
campos de campanha e origem permanecem como atribuição de aquisição. A
validação de campanha não roda nessa transferência manual; redistribuições
automáticas futuras continuam usando as regras normais.

A transferência é permitida durante atendimento iniciado: reinicia contato,
atendimento e SLA para o novo corretor, encerra tentativas anteriores na mesma
transação e preserva o histórico e a timeline. Todas as rotas mantêm a
autorização do ator, o isolamento por tenant, os registros de auditoria e o
controle reversível pelo Super-admin em
`feature_lead_management_actions_enabled`. Unidades pausadas/inativas,
corretores desativados e membros de outro tenant não são destinos válidos.

**Isenção total da fila Pós Venda (confirmada pelo usuário em 2026-10-06, via
grilling; complementa esta DEC).** Leads ligados à fila "Pós Venda" — como
origem OU como destino — não têm nenhum bloqueio de negócio na transferência
manual entre unidades e corretores: a rota de campanha (fim do erro "Bloqueio
de Regra: A campanha ... está vinculada exclusivamente a outra fila"), a
disponibilidade/pausa do corretor, a exigência de unidade ativa/aceitando
leads e o estado do atendimento iniciado deixam de bloquear. A fila é
reconhecida pelo nome normalizado ("Pós Venda" sem caixa, acentos ou hífens;
não por id, sem valor de negócio fixado no código além do próprio nome
aprovado). Permanecem as salvaguardas de identidade: membro com vínculo ativo
no tenant, conta ativa, autorização do ator (gestor segue no escopo da própria
unidade) e Central de redistribuição exclusiva do Diretor. Cada transferência
isenta registra auditoria `lead.post_sale_transfer:<fila>` e evento de
distribuição com escopo `post_sale_transfer_exemption`. Por decisão
explícita do usuário, a isenção é permanente no código sem chave de
Super-admin; o controle global `feature_lead_management_actions_enabled`
continua governando as ações de gestão. Transferências que não envolvem a
Pós Venda seguem exatamente as regras desta DEC.

## DEC-134 — Herança da elegibilidade de captura Meta pela campanha

**Confirmada pelo usuário em 2026-10-06.** Ativar a captura de uma campanha
autoriza os leads atribuídos à campanha e aos seus anúncios/formulários filhos
pela atribuição recebida no webhook. Essa herança é avaliada por campanha no
intake e não cria uma ativação global própria para um formulário que possa ser
compartilhado por outras campanhas. Regras específicas de fila continuam
resolvendo o destino. Elegibilidade do CRM e status de veiculação informado pela
**Drawer Pós Venda (2026-10-07).** Confirmado pelo usuário: somente leads cuja
fila atual seja Pós Venda permitem selecionar diretamente qualquer corretor ativo
do tenant, sem escolher unidade. A seleção conserva a fila e a unidade do lead,
não exige participação em plantão e revalida a fila no servidor. Permanecem
autorização sobre o lead, identidade ativa, auditoria e controle global de gestão.

**Livre movimentação Pós Venda (2026-10-08).** Pedido urgente do usuário: retirar
todas as restrições de envio do lead da Pós Venda para outra unidade ou corretor.
O drawer passa a oferecer qualquer unidade do tenant (Central só para Diretor);
mudando de unidade, o lead vai para a fila padrão do destino. Leads vendidos ou
perdidos também podem ser movidos e mantêm status, datas de contato e histórico,
sem abrir nova tentativa de SLA. Transferência em lote aceita corretor de qualquer
unidade e não exige unidade ativa quando os leads saem da Pós Venda.

Meta são estados distintos; ativar captura no CRM nunca liga/desliga a campanha
na Meta.

## DEC-135 — Configuração e fila Meta centralizadas na campanha

**Confirmada pelo usuário em 2026-10-07.** Cada campanha é o único local para
ativar/pausar captura no CRM e escolher a fila de destino. Os anúncios e
formulários atribuídos a ela herdam a fila automaticamente no intake; regras
por anúncio ou formulário não substituem nem desviam a rota da campanha. Um
formulário compartilhado segue a campanha informada pela atribuição daquele
lead, sem configuração global que afete outras campanhas. A campanha só pode
capturar quando sua fila pertence ao mesmo tenant e está ativa. Campanha sem
rota, com captura pausada ou fila ausente/inativa é ignorada, nunca inserida
sem fila nem enviada à distribuição geral como fallback. O modo global Meta é
apenas o controle de segurança do tenant (liberar ou pausar intake), sem criar
regras de captura em lote para campanhas, anúncios ou formulários. Telas de
campanhas e filas fora do detalhe mostram estado e link para a configuração
canônica; integração Meta mantém conexão e sincronização. Toda alteração
mantém tenant scoping e auditoria, e o controle global segue reversível pelo
Super-admin.

## DEC-136 — Fila padrão por conta de anúncios Meta

**Confirmada pelo usuário em 2026-10-07.** A conta de anúncios Meta `CA1 -
Ancora Corretora` usa `FILA TATIANA` como destino padrão. Campanhas já
sincronizadas da conta são alinhadas a essa fila; novas campanhas herdam o
destino quando sincronizadas. Uma rota explícita por campanha continua sendo a
configuração específica, e campanhas pausadas no CRM permanecem pausadas.
Intake, sincronização e associação de leads são isolados pelo tenant e cada
alteração de destino registra auditoria. O padrão da conta pode ser alterado
ou removido por configuração autorizada.

## DEC-138 — Escala por tipo de plantão, período e cadeiras por corretor
O tipo de plantão (`duty_schedule_types`) passa a ser o grupo do plantão (PME,
Premium, Presencial...): guarda modalidade padrão, cor, unidades que participam
(vazio = todas) e horário/cobertura padrão. A modalidade (Online/Presencial)
continua sendo de cada plantão. "Possui turnos" na criação gera dois plantões do
mesmo tipo e modalidade por dia, cortados às 13:30.

A escala mensal é montada por tipos e por período (`settings.rangeFrom/rangeUntil`,
até 62 dias, pode entrar no mês seguinte). Cada corretor qualificado tem
modalidade, tipos permitidos e cadeiras por tipo; o alocador roda um tipo por vez.
Gerar uma nova revisão só refaz os tipos escolhidos: o resto da revisão anterior
é mantido. Corretor fora das unidades do tipo só entra com confirmação explícita
(`forcedBrokerIds`), que vale também na publicação.

Ao publicar, quem continua no mesmo plantão e data mantém a linha da escala
(presença, pausa e falta preservadas); só saem as linhas que não estão mais na
escala, em datas que não terminaram. Linhas de outra escala nas mesmas
ocorrências são substituídas. Escritas da escala usam um lock por tenant.
O PDF do quadro sai em `/api/reports/duty-escala/[planId]` (geral, por unidade
ou por tipo; Gestor só a própria unidade). Migração aditiva 0187.

## DEC-137 — App do corretor (Light): barra inferior flutuante substitui o menu sanduíche

**Estado:** Aceita
**Data:** 2026-10-08

O modo Light do corretor passa a ter casca de app: no celular, barra inferior flutuante em
pílula (Início, Fila, Insights e Mais; a aba ativa é uma pílula preta com ícone e rótulo, a
Fila mostra a contagem de leads aguardando aceite); a partir de `md`, trilho lateral de
72px com os mesmos destinos. "Mais" abre um bottom sheet com Cotação, Plantões (flag),
Clientes, Configurações, disponibilidade e Sair. Telas internas ganham header com voltar
(histórico do app quando existe, senão a rota pai) e título.

Isto foi **aprovado pelo Vinicios em 2026-10-08** e substitui o menu sanduíche do
commit 485ddbb6 ("restore lite shell navigation"). O contrato de
`broker-lite-experience.test.tsx` foi reescrito para a barra inferior.

Implementação: `src/components/light/` (`light-routes.ts` é a fonte única de rotas
permitidas, abas, títulos e rotas pai; o `layout.tsx` usa `isLightRouteAllowed`). Os
componentes vêm do Arc UI (bottom-sheet, segmented-control, skeleton, avatar, button),
com os tokens do Arc escopados na classe `.arc-venancor` (`arc/venancor-scope.css`) e
mapeados para o Venancor, para não alterar o resto do CRM. Sem gradiente, sem sombra
empilhada, pesos 400 a 700, sentence case, alvos de 44px.

## DEC-139 - WhatsApp conectado para leads do plantão a partir de 20/10

**Estado:** Aceita
**Data:** 2026-10-13

A partir de 2026-10-20, o WhatsApp pessoal do corretor precisa estar conectado ao CRM para que ele receba os leads do plantão em que está escalado. Nesta entrega, a regra é apenas comunicada pelo aviso diário e pelo lembrete fixo na conversa com Jack. A distribuição de leads permanece inalterada. A flag global `feature_whatsapp_plantao_notice_enabled`, controlada e auditada pelo Super-admin, pode ocultar ambos os avisos. A configuração usa `system_settings` existente e não requer migration.

## DEC-140 - Reter leads frios na fila durante o plantão

**Estado:** Aceita pelo Vinicios em 2026-10-13

Cada fila pode ligar `holdColdLeads` na política JSONB existente. Ligada, a
distribuição automática daquela fila não oferta leads cujo
`qualification_status` seja exatamente `cold`; eles continuam sem proprietário
na fila para atribuição manual pela gestão. Leads `warm`, `hot`, sem temperatura
ou em outros estados mantêm o fluxo atual. O bloqueio é tratado como retenção
recuperável pelo worker e a contingência não pode tirar o lead frio da fila de
origem. A atribuição manual direta permanece permitida. A opção começa desligada,
é editada por fila e auditada no evento `queue.updated`. Sem migration e sem flag
global adicional; esta entrega não muda o comportamento das demais filas.

## DEC-141 - Gestor obrigatoriamente no Lite, com Leads como primeira etapa

**Aceita pelo Vinicios em 2026-10-14.** Com a flag global reversível
`feature_manager_lite_enabled` ligada, o Gestor usa sempre o visual Lite,
independente de cookie ou preferência salva, e não pode voltar ao modo normal.
A migração das funcionalidades de gestão acontece por etapas; esta primeira
entrega cobre Início e Leads da própria unidade, com repasse pelo fluxo existente
e auditoria atual. Sem unidade autenticada, a área de Leads fica vazia e não
consulta o tenant. Notificações, Configurações e Primeiro acesso permanecem
permitidos; Distribuição, Escala, Meta e demais telas de gestão ficam fora da
allowlist até serem portadas. Desligar a flag restaura a experiência anterior.

## DEC-142 - Equipe Lite com escopos distintos para gestor e supervisor

**Aceita pelo Vinicios em 2026-10-14.**

O gestor no Lite pode consultar e executar ações de gestão apenas sobre corretores
cuja membership ativa pertence à unidade autenticada. O supervisor pode consultar
e agir somente sobre corretores cuja membership ativa aponta `supervisorId` para
ele, mesmo quando outros corretores pertencem à mesma unidade. Convites pendentes
do gestor seguem a unidade gravada no convite; o perfil do corretor não concede
escopo sozinho. A lista, perfil, busca e todas as Server Actions repetem a
autorização no tenant atual. O perfil Lite expõe operação e dados comerciais em
leitura, com dias de plantão sem edição; pausa de leads, escala, autoridade,
exclusão, lote e transferência de carteira continuam exclusivos do diretor geral.
O Lite do gestor continua atrás de `MANAGER_LITE`; com a flag desligada, `/equipe`
preserva a tela atual. Registro de implementação:
`docs/implementations/active/2026-10-14-team-lite-management.md`.

## DEC-143 - Clientes Lite para gestor e supervisor (E2 do plano Lite de gestão)

O gestor no Lite ganha `/clientes` e `/clientes/<id>`, com a mesma lista e ficha
do supervisor no visual Lite. O escopo continua no `buildClientScopeWhere`: gestor
vê só a unidade (sem unidade, lista vazia), supervisor só a equipe. A ficha usa
o cliente lido pelo escopo; a rota `/clientes/<id>` fora do escopo responde não
encontrado. O supervisor deixa de cair na tela normal dentro do chrome Lite. A
renovação aparece só em leitura: a ação de atualizar a renovação não confere
escopo de equipe no servidor e fica para a etapa E0. Movimento: entrada da
página e listas escalonadas com `motion/react`, reduzido a opacidade com
`prefers-reduced-motion`. Prévia de print: `/dev/e2-preview` (só em desenvolvimento).
## DEC-143 - Equipe e unidade do gestor no Lite

**Aceita pelo Vinicios em 2026-10-14 no plano Lite de gestão completa.**
Com `MANAGER_LITE` ligada, o Gestor consulta e age somente na unidade de seu
contexto: convida corretores e supervisores, aprova pedidos de transferência,
registra feedback e consulta métricas, membros e ranking em `/unidades/<branchId>`.
O Supervisor permanece restrito aos corretores cujo `supervisorId` aponta para
ele. Um corretor convidado por um supervisor entra na equipe dele ao aceitar;
quando o gestor convida um supervisor, os corretores livres escolhidos são
vinculados quando o convite é aceito e somente se ainda estiverem ativos e sem
supervisor. Membros que entraram em outra equipe não são movidos por esse fluxo.
As ações e leituras repetem o escopo no servidor e mantêm auditoria. A tela da
unidade é somente leitura para distribuição e disponibilidade. O comportamento
do Diretor e o modo normal com a flag desligada permanecem iguais.


## DEC-144 - Requalificacao de leads frios por fila

**Solicitada pelo usuario em 2026-10-15 (P2 da semana).** A Central de Distribuicao oferece ao Diretor uma area para revisar os leads frios recebidos no dia operacional (desde 19h, America/Sao_Paulo) por fila, separados entre sem resposta e com resposta que permaneceram frios. A acao manual reenvia o template Meta FIRST_CONTACT aprovado e usa o mesmo fluxo oficial de qualificacao; a requalificacao nao cria canal nem muda o estado cold antes de resposta, para que a retencao T121 continue impedindo atribuicao prematura. Resposta sem owner retoma a maquina existente; ao virar morno/quente, volta a distribuicao normal.

Cada fila guarda coldLeadRequalification no JSONB da politica existente, sem migration. A automacao e desligada por padrao; quando ligada, usa intervalo configuravel (padrao 2h), no maximo 3 tentativas automaticas por lead, todos os dias entre 08h e 20h no fuso de Sao Paulo, somente enquanto nao houver mensagem inbound apos o ultimo convite de qualificacao. O sistema global do Super-admin e a politica do tenant continuam como chaves de desligamento. O registro de tentativas usa linhas e chaves unicas ja existentes em whatsapp_outbound_messages; nao cria coluna nem tabela.

O lock transacional do cron impede duas varreduras simultaneas. Chaves de idempotencia por tentativa impedem dois envios concorrentes; a acao manual explicita pode exceder o limite automatico, mas respeita o intervalo da fila (ou 2h quando a automacao esta desligada). Opt-out, numero invalido, lead fechado, atribuido, arquivado, removido ou fora da fila impedem o envio. Eventos manuais e automaticos sao auditados sem gravar conteudo da conversa.
## DEC-145 - G6: destaques, resumo semanal e evolucao de equipe

**Solicitada pelo Vinicios em 2026-10-15; escopo G6.** Gestor e supervisor Lite recebem destaques automaticos no escopo da unidade ou da equipe. Conversao, SLA e redistribuicoes usam o catalogo canonico de equipe/comercial. Maior evolucao e definida pela maior subida positiva de posicao da jornada na semana Sao Paulo. `ranking_opt_out` exclui o corretor de todas as categorias automaticas; empate resolve por nome e ID, e uma categoria sem amostra nao elege ninguem. O destaque manual do supervisor chama `recognizeBrokerAction` e herda o motivo, limite de pontos, escopo e auditoria da jornada.

O card e a notificacao semanal resumem a janela canonica movel de sete dias. A notificacao e criada segunda-feira as 08h de Sao Paulo no cron existente, protegida por lock transacional e chave idempotente semanal; o capability `team_weekly_summary` pode ser desligado pelo Super Admin. Snapshots rodam no cron existente as 02h de Sao Paulo, registram o ultimo dia operacional completo e preenchem lacunas dos 90 dias anteriores numa consulta agregada a partir dos eventos. A timeline mensal mostra o ultimo snapshot do mes e a conversao canonica DEC-090. O backfill usa a atribuicao de equipe/unidade atual porque os eventos legados nao preservam historico completo de membership; valores de estado atual sem evento historico ficam nulos nos dias anteriores. A migration `0202_broker_metric_daily.sql` nao e aplicada nesta entrega; sem a tabela, a secao da timeline fica oculta.

## DEC-146 — Leads sem qualificação válida aguardam ação manual

**Aprovada pelo Vinicios em 2026-10-16.** Falha da primeira mensagem de qualificação (incluindo `meta_blocked` e `disqualified`) e timeout sem resposta válida ficam fora da distribuição automática em `manual_hold`; o estado operacional do lead permanece `new`. Nenhum worker, roteamento automático, ação de plantão ou recuperação em lote pode liberar esses status, ainda que uma regra de roteamento selecione explicitamente `disqualified` ou a chave global de retenção esteja desligada. A atribuição manual continua disponível para a gestão.

Timeout frio mantém `qualificationState=PARTIAL`, `qualificationCompletedAt=null` e a fila, para aparecer na área manual de requalificação do dia operacional. Um lead nessa combinação pode receber a requalificação manual; o primeiro inbound seguro reabre a qualificação sem liberar distribuição até a máquina produzir um status elegível. A cadência automática permanece desligada por padrão e exclui `manual_hold`. Esta decisão complementa DEC-105/108 e altera BR-068/083/084.

## DEC-147 — Evidência empresarial durante a qualificação por IA

**Aprovada pelo Vinicios em 2026-10-16.** Se uma resposta do lead trouxer evidência positiva de empresa, CNPJ, MEI, PME ou plano empresarial, a qualificação passa a `empresarial` mesmo que uma resposta anterior tenha indicado `individual` ou `familiar`. Ao substituir `individual`, a IA remove apenas o número de vidas implícito (`confidence=0`) para perguntar a quantidade real; valores ditos explicitamente permanecem. Uma negação como "não tenho CNPJ" não é evidência empresarial nem confirma `companyHasCnpj`. A persistência classifica como `PJ` quando o plano é empresarial ou `companyHasCnpj=true`. A escolha/mudança de fila permanece fora da qualificação, a cargo do motor de distribuição.

## DEC-148 — Assistentes Lite abrem páginas de trabalho

**Aprovada pelo Vinicios em 2026-10-17 (P3).** No Lite do corretor e do supervisor,
somente Jack permanece como conversa de assistente em `/dashboard/c/ancora`. Os
atalhos dos demais assistentes abrem suas rotas de trabalho. Links legados em
`/dashboard/c/<assistente>` continuam válidos e redirecionam para o destino da
audiencia autenticada.

`/agenda` passa a ser a página canônica dos retornos e tarefas do corretor Lite,
com conclusão, cancelamento/desfazer e reagendamento pelas Server Actions
existentes. `/desempenho` apresenta os indicadores diários e a meta do corretor. O
supervisor consulta o plantão da própria equipe em `/equipe/plantao`; cada item
mantém o destino autorizado `/plantoes/corretor/<brokerId>`. Tenant, equipe, dados
e permissões continuam derivados e validados no servidor. A decisão altera somente
navegação e apresentação; não muda regras de distribuição nem a autoridade de
gestão.

## DEC-149 - Visual Lite do modo Diretor sob controle por empresa

**Aprovada pelo Vinicios em 2026-10-24.** O modo Diretor adota o design system Lite somente quando o Super-admin habilitar `feature_director_lite_style` individualmente para a empresa. A flag nasce desligada, pode ser ligada ou desligada pelo Super-admin por empresa sem deploy, e não é configurável por usuários dessa empresa. O papel Diretor é validado no servidor; gestor, supervisor e corretor não recebem essa pele por causa da flag. Com a flag desligada, a renderização atual não muda. A conversão mantém rotas, funções, dados, permissões e regras de negócio. As rotas ainda não revisadas permanecem em opt-out, enquanto chrome e camadas flutuantes podem usar o escopo Lite. A exceção visual está registrada em `docs/design-system.md` e o plano executável em `docs/implementations/active/2026-10-24-diretor-lite-redesign.md`.

## DEC-150 - Desempenho Lite do corretor no escopo broker do motor canônico

**Aprovada pelo Vinicios em 2026-10-26.** A tela `/desempenho` do corretor Lite mostra só os números do próprio corretor, calculados pelo mesmo motor de métricas canônicas do `/gestao` (`resolveCanonicalTeamMetrics`) com um terceiro escopo, `broker`, resolvido exclusivamente da sessão (papel broker, `userId` da sessão). O roster desse escopo contém apenas o próprio corretor e a saída é filtrada para a linha dele; qualquer linha de outro escopo derruba a consulta. O motor passa a aceitar a janela Hoje (da meia-noite de São Paulo até agora, comparada a ontem no mesmo trecho) além de 7 e 30 dias, e expõe `financial.gross_revenue` (soma de `sale_value` das vendas ativas por `sale_date`). Decisões de produto: a receita em R$ aparece para o corretor; comparação com a equipe ou ranking não entra nessa área; a origem do lead continua oculta ao corretor (2026-10-16), por isso as vendas são agrupadas por operadora. O insight é escolhido por regras fixas, sem IA. A capacidade fica atrás de `feature_broker_performance_lite_enabled` (global, padrão desligada, controlada no Super-admin com auditoria em `platform_audit_logs`); desligada, a tela volta ao resumo do dia. Cada leitura registra `broker_performance.viewed:<janela>d` em `audit_logs`. Plano e evidências: `docs/implementations/active/2026-10-26-desempenho-lite-corretor.md`.

## DEC-151 - Lead qualificado vai na hora para o corretor, sem intervalo entre ofertas

**Aprovada pelo Vinicios com a diretoria em 2026-10-26.** O lead qualificado deve estar com um corretor em no máximo um minuto (chegou 9:33, até 9:34 já com corretor). Para isso deixa de existir o intervalo entre ofertas: `normalizeOfferPacing` ignora `lead_queues.offer_interval_minutes` (a coluna fica para histórico) e o campo sai da tela da fila e da edição do plantão. Sai também a prioridade de "5 minutos sem lead" na ordem dos corretores; a ordem passa a começar pelo plantão ativo e pela menor carga no dia da operação. Continua valendo o limite de ofertas pendentes por corretor (`max_pending_offers_per_broker`), para ninguém acumular leads sem aceitar. No job de distribuição, o lembrete de presença do plantão passa a rodar antes da drenagem da fila, para uma distribuição lenta não atrasar o link (26/10: o Presencial Tarde ficou sem link por mais de 30 minutos), e o pool de conexões dos jobs sobe para 8 em produção (`DB_BACKGROUND_POOL_MAX` continua podendo ajustar).

## DEC-152 - Plantão extra dos leads da noite

**Aprovada pelo Vinicios com a diretoria em 2026-10-26.** Os leads que chegaram das 19:00 do dia útil anterior (sexta, na segunda) até as 08:00 são distribuídos, a partir das 07:00 (horário configurável pelo Super-admin: 06:00 a 08:00), para os corretores escalados nos plantões da manhã da fila do lead (plantões que começam antes das 12:00), presencial ou online. No início do extra cada escalado recebe pelo WhatsApp o link de presença avisando que é um plantão extra ("Plantão extra da noite · <plantão>"); só quem confirma entra na divisão. O extra se confirma com um toque, sem foto e sem a tolerância de 20 minutos, até as 08:00 (revisto pelo Vinicios em 2026-10-28: antes ia até o plantão normal começar; os leads da noite que ninguém aceitou até as 08:00 esperam o plantão normal). O presencial continua recebendo o link normal 30 minutos antes do próprio plantão, com foto. Leads das 08:00 em diante esperam o plantão normal. Implementação sem migração: a confirmação do extra é uma ocorrência própria em `duty_presence_confirmations`, que termina exatamente no início do plantão normal do corretor (`isExtraShiftRecord`). Controle: `feature_duty_overnight_extra_shift_enabled` (padrão desligado) e `duty_overnight_extra_shift_starts_at`, em Super-admin › Operações, com auditoria em `platform_audit_logs`.

## DEC-153 - Lead de alta aptidão sai na hora

**Pedido do Vinicios em 2026-10-26.** Revê a regra de 23/10 ("quente desde aqui, mas a distribuição espera o fim da conversa"). Quando a IA marca o lead como alta aptidão (`qualificationStatus = hot`: tipo de plano, vidas e idades já dão a cotação), ele vai para o corretor naquele mesmo turno, mesmo com a qualificação ainda em andamento (`IN_PROGRESS`) e antes do tempo limite. A IA continua coletando o resto e os dados novos chegam ao corretor no lead. Os demais leads em qualificação continuam esperando o fim da conversa ou o tempo limite. Na lista do plantão o lead quente em qualificação aparece como aguardando distribuição e, pela ordem de temperatura, no topo. A regra fica em `isHeldByRunningQualification` (domínio) e `notHeldByRunningQualificationSql` (seed, wake do job e lista do plantão). Controle: `feature_hot_lead_early_distribution_enabled` (padrão ligado); desligado volta ao comportamento anterior.

## DEC-154 - Distribuição nivelada pelo dia da operação, com escolha serializada

**Pedido do Vinicios em 2026-10-27.** "O sistema precisa garantir uma distribuição nivelada, para que ninguém fique com mais indicações que o outro. Se o cara demorar a aceitar um lead e perder tempo, não deve ser reposto, mas nos casos que tenham vários disponíveis, o prioritário é quem tem menos sempre." Refina a "menor carga no dia da operação" da DEC-151.

- **Critério:** entre os corretores elegíveis e disponíveis, depois de "está no plantão ativo", vence quem recebeu MENOS indicações no dia da operação (`operationDayStart`: 19:00 do dia útil anterior; sexta 19:00 na segunda), contando somente indicações do plantão usado naquela escolha. As filas continuam somadas dentro do mesmo plantão. Sem plantão na escolha, contam somente indicações com `duty_schedule_id IS NULL`. Um plantão não altera a contagem de outro. Os demais desempates (sem iniciar, carteira ativa, ranking, descanso, sorteio) continuam depois.
- **Indicação recebida:** lead atribuído, tentativa de atribuição e qualquer oferta feita no dia, inclusive EXPIRED, DECLINED e LOST: quem deixou o lead passar não é reposto. Só a oferta CANCELLED (o sistema tirou o lead sem culpa do corretor, ex.: sem canal ou falha de envio) não conta. Cada lead conta uma vez por corretor. Regra em `received-in-day.ts`.
- **Escolha serializada:** a reivindicação da oferta em `createLeadOffersForBrokers` (opção `fairPick`) toma `pg_advisory_xact_lock(hashtext(tenant), hashtext('distribution-pick'))`, relê as contagens do dia dos corretores restantes, escolhe e grava a oferta na mesma transação. A trava cobre só esse trecho de banco; o WhatsApp sai depois do commit. Assim leads liberados juntos (ex.: fila da madrugada às 9h01) não vão todos para o mesmo corretor.
- **Caminhos:** job de distribuição (`processQueuedLead`), redistribuição após recusa/expiração e SLA, lead quente na hora (DEC-153, via `distributeQualifiedLead`) e o simulador (`control-service.ts`) usam a mesma regra. Com o ranking desligado, `chooseBroker` (estratégia capacidade) segue a mesma ordem. `round_robin` continua pela conta mais antiga, sem `fairPick`.
- **Não muda:** capacidade da fila, teto de leads por corretor no plantão (`duty-lead-cap.ts`, continua por plantão e só com os leads que o corretor segura), limite de ofertas pendentes, presença confirmada e exclusões continuam como filtros de elegibilidade. Os contadores do painel do plantão continuam mostrando os leads do turno, não as ofertas do dia.


## DEC-155 - Utility no atendimento e na requalificação

**Confirmada por Vinicios em 2026-10-27:** usar sempre a opção válida de menor custo; publicar somente esta correção. Atendimento, primeiro contato, lembretes e requalificação não recorrem automaticamente a Marketing. Mensagem livre configurada e elegível na janela de atendimento é priorizada; quando for necessário template, a categoria sincronizada precisa ser Utility e o recurso precisa estar aprovado na WABA ativa. Vínculo antigo FIRST_CONTACT de Marketing usa o primeiro contato Utility existente `anc_t0_assistente`; requalificação manual, automática e reativação usam `anc_t1_lembrete`. Se o recurso nomeado faltar ou for reclassificado, o envio é bloqueado, sem substituir conteúdo promocional por Utility. A seleção automática da qualificação desconsidera templates Marketing. Mantidos destinatários, frequência, opt-out, controles administrativos, tenant e auditoria da outbox. Complementa DEC-128 e DEC-144 quanto ao recurso de envio; não autoriza reenvio aos contatos que falharam. Registro: `docs/implementations/active/2026-10-27-utility-first-contact.md`.

## DEC-156 - Faixa de status vivos somente na Distribuição

**Pedido do Vinicios em 2026-10-27.** A faixa "Agora na operação" aparece somente em `/leads/distribuicao`. Remover a faixa de todas as versões e papéis de `/dashboard`, mantendo o HTML anterior à faixa com a chave ligada ou desligada. A API, os provedores, os controles de visibilidade e a chave permanecem; a chave continua controlando a faixa na Distribuição. Registro: `docs/implementations/active/2026-10-27-status-vivos.md`.


## DEC-157 - Corretor exclusivamente no Lite

**Pedido explícito do Vinicios em 2026-10-27.** O modo normal fica aposentado para o papel autenticado broker. Cookie e preferência antiga NORMAL não reativam a experiência; o servidor resolve LIGHT antes dessas leituras, inclusive em Ver como corretor. A ação de trocar para NORMAL é negada e auditada, e o controle de alternância é removido da sidebar legada. Sem identidade confiável, o cookie não pode selecionar o shell normal. A autorização e a lista de rotas do Lite continuam sendo aplicadas no servidor. Outros papéis mantêm seus controles de experiência; esta decisão não cria uma chave que permita ao corretor reabrir o modo normal. Registro: `docs/implementations/active/2026-10-27-broker-lite-only.md`.

## DEC-158 - Lembrete de plantão 24 horas antes

**Aprovada pelo Vinicios em 2026-10-27.** O job de distribuição existente procura ocorrências efetivas da escala semanal e do plano mensal publicado e envia o lembrete quando faltam de 24 a 2 horas para o início. A antecedência é fixa em 24 horas; escalados sem conta, pausados ou inválidos não recebem. O envio também acontece em fins de semana.

O texto livre do evento `DUTY_SHIFT_REMINDER` é editável por empresa e sai exclusivamente pelo WAHA corporativo. Falta de telefone ou de WAHA conectado é registrada na outbox, sem fallback para Meta. A chave `feature_duty_reminder_24h_<tenantId>` é controlada pelo Super-admin, auditada e desligada por padrão. O mesmo job mantém a idempotência por ocorrência e corretor; nenhuma migration ou nova tarefa de agendamento é necessária. Registro: `docs/implementations/active/2026-10-27-lembrete-plantao-24h.md`.

## DEC-159 - Apresentação da área de negociações no Lite

**Aprovada pelo Vinicios em 2026-10-27.** `/negociacoes` mantém dados, consultas, regras e permissões atuais e reorganiza a apresentação em cards com alternância para tabela enxuta de aproximadamente seis colunas. O indicador "entrou hoje" usa `stageEnteredAt` em `America/Sao_Paulo`, sem nova consulta ou SQL, e representa a situação atual dos leads que entraram na etapa no dia, não transições históricas. "Aguardando resposta" e "Esfriando" são faixas de atenção fora da trilha comercial de três etapas. A área permanece clara; tema escuro fica fora de escopo. Registro: `docs/implementations/active/2026-10-27-negociacoes-redesign.md`.

## DEC-160 - Fila manual em rodízio por ocorrência de plantão

**Aprovada pelo Vinicios em 2026-10-27.** A escolha do plantão continua usando o resolvedor e os filtros automáticos atuais. Quando o diretor arrasta a lista, a ocorrência passa a usar sua ordem salva em rodízio: o primeiro corretor elegível recebe e vai ao fim; bloqueados são pulados e preservam a posição; novos escalados entram no fim. `Voltar ao automático` remove a ordem manual. A ordem usa `system_settings` com chave `manual-queue:<scheduleId>:<dutyDate>`, lida e reescrita dentro da transação da escolha sob `distribution-pick`; sem a trava, a distribuição segue no automático e não gira a fila. Somente diretores podem reordenar; gestores consultam dentro do escopo da unidade. Cada gravação e reset registra usuário, ocorrência e horário em `audit_logs`. Uma fila manual salva também prevalece sobre `round_robin` dentro do plantão que a escolha automática selecionou. As chaves de runtime não aparecem nas telas de configurações e não exigem migration. Registro: `docs/implementations/active/2026-10-27-fila-visual-plantao.md`.

## DEC-161 - Rodízio por ordem de chegada no plantão, com pulos

**Pedido do Vinicios em 2026-10-29.** Dentro do plantão o nivelamento por leads recebidos (DEC-154) sai e entra o rodízio: cada corretor tem sua vez, na ordem em que confirmou presença; quem confirma depois entra no fim e não recupera os leads que já saíram. Cada oferta gasta a vez. Oferta expirada ou recusada é um pulo e continua contando como indicação. Quem está bloqueado na sua vez (pausado, oferta aguardando aceite, limite do plantão) guarda a posição. No 3º pulo do dia no mesmo plantão (e a cada 3 depois de despausado) a escala do corretor naquele dia entra em pausa e o supervisor (ou, sem supervisor, os gerentes da unidade) recebe o aviso `duty_skip_pause`; só a gestão despausa. O rodízio reaproveita a fila da DEC-160 (`manual-queue:<scheduleId>:<dutyDate>`, sob `distribution-pick`), agora criada em toda ocorrência; o diretor continua podendo arrastar, e "Restaurar ordem de chegada" volta à ordem de confirmação. Filas de plantão deixam de mostrar a escolha de estratégia. A chave global `feature_duty_rotation_enabled` (ligada) volta ao nivelamento quando desligada. Sem migration. Registro: `docs/implementations/active/2026-10-29-rodizio-plantao.md`.
## DEC-162 - Canais Coex independentes e resposta pelo número de origem

**Aprovada pelo Vinicios em 2026-10-29.** Cada número WhatsApp em coexistência mantém sua própria configuração de entrada. Contato novo pode entrar na fila configurada para o número que recebeu a mensagem; um lead ou cliente conhecido permanece no registro e na fila existentes, sem duplicação. Número Coex nunca é o padrão corporativo. Avisos internos e templates para usuários saem pelo canal oficial padrão, sem usar Coex.

Em `PARTNER_REMOVED`, o canal é localizado por `phone_number_id`; sem esse identificador, usa-se o sufixo exato de oito dígitos do telefone. Sem correspondência única, nada é desativado e o evento fica registrado em log. Para responder a um cliente, a seleção considera o canal da mensagem inbound mais recente. Se esse canal estiver inativo, sem registro ou sem credencial, a resposta é bloqueada e a conversa informa qual número precisa ser reconectado. Sem origem conhecida, o fallback oficial é determinístico. Registro: `docs/implementations/active/2026-10-29-segundo-whatsapp-coex.md`.

## DEC-163 - Anúncio de campanha sem regra entra pela fila do número

**Pedido do Vinicios em 2026-10-30** (lead de anúncio na Coex 3232 que não entrou). Quando o clique em anúncio do WhatsApp (CTWA) chega a um número com a entrada de leads ligada e a campanha não tem regra usável (sem regra própria nem fila padrão da conta, ou com a fila de destino inativa), o contato novo vira lead na fila configurada para o número, como o texto da entrada de leads já prometia. Uma regra de campanha desligada de propósito continua ignorando, e a captura desligada no tenant também. Campanha com regra ativa ou com fila padrão da conta ativa mantém o próprio destino (DEC-136). Código: `src/features/communication-channels/ctwa-channel-intake-fallback.ts`.

## DEC-164 - Análise contextual assistida na qualificação

**Aprovada pelo Vinicios em 2026-10-29; confirmada em 2026-10-30.** Antes de compor uma resposta da qualificação, um interpretador Groq/OpenRouter pode ler as últimas 12 mensagens, a pergunta pendente e a memória e sugerir fatos estruturados, correções explícitas e intenções. O motor determinístico continua autoridade sobre validação, ordem de perguntas, temperatura, distribuição, handoff e texto enviado; o modelo nunca redige a resposta da qualificação. Só são aplicados fatos com confiança suficiente e evidência na mensagem/contexto. Campo confirmado só muda quando a mensagem atual contém termo explícito de correção e o modelo indica o campo em corrections; corrections sozinho não basta. Campo não confirmado pode receber valor novo explícito se as regras o validarem. Um "Não," isolado não é correção. Fato confirmado nunca é removido por ausência. Resposta inválida, falha do provedor ou timeout de até 6 segundos cai para os extratores por regra.

Em 2026-10-30, Vinicios confirmou a análise ligada em todas as filas, com envio das conversas redigidas aos provedores Groq/OpenRouter. O Super-admin pode desligá-la por empresa (`qualification_context_analysis_<tenantId>`) ou por fila (`qualification_context_analysis_<tenantId>_<queueId>`), sem migration; desligamento da empresa prevalece. Fila com `aiQualificationEnabled=false` não faz a chamada. A auditoria de uso registra modelo, consumo, resultado e apenas nomes de campos/intensões, sem valores, mensagens ou telefone em claro. A escolha explícita de contato humano, opt-out e regras de distribuição permanecem determinísticas. Registro: `docs/implementations/completed/2026-10-29-qualification-context-analysis.md`.

### Dados enviados ao provedor

O gateway escolhe Groq ou OpenRouter pelas chaves, ordem e modelo configurados para o tenant. O payload de cliente enviado em cada caminho ativo é:

- **Análise contextual:** instruções fixas de sistema, até as últimas 12 mensagens da conversa (incluindo a atual), pergunta pendente e memória de qualificação (planType, companyHasCnpj, numberOfLives, ages, city, currentPlan, lastQuestionAsked e collectedFields), com saída JSON e parâmetros técnicos do modelo.
- **Fallback interpretativo:** instruções de intenção, até as últimas 12 mensagens, pergunta do campo pendente e memória textual atual. A classificação do lead pode incluir o tipo; o nome é enviado como [NOME].
- **Verificação de fatos:** instruções fixas, mensagem inbound atual, pergunta pendente e fatos estruturados que as regras extraíram (idade, número de vidas ou tipo de plano), somente quando há fato extraído e a mensagem é longa ou contém mais de um número.
- **Resposta lateral:** pergunta atual redigida, instruções fixas e contexto comercial/roteiros configurados pelo tenant; o campo de nome do cliente é omitido ou enviado como [NOME].

Antes do envio, telefone, e-mail, CPF, CNPJ, nome completo/primeiro nome do lead, endereço em rua, avenida, alameda, travessa, estrada, praça, rodovia, largo, beco, viela ou servidão (incluindo r., av., al., tv., est., pc. e rod.), com ou sem número, e CEP são substituídos por [TELEFONE], [E-MAIL], [CPF], [CNPJ], [NOME], [ENDEREÇO] e [CEP]. Cidade e bairro permanecem para qualificação. Nomes de terceiros, como marido e filhos, não são redigidos. O corpo dos prompts não inclui IDs internos do lead ou da conversa; esses IDs podem seguir como metadados operacionais do gateway. Base legal/contrato com provedores: (a confirmar).

Efeito colateral aceito: um valor gravado em turno anterior, mesmo se a regra tiver lido errado, só muda quando o cliente usa um termo de correção explícito (por exemplo "na verdade"). Um "Não," isolado não conta como correção.

## DEC-165 - Precedência de valor e vidas no lead

**Decisão do Vinicios em 2026-10-30, P1.** Para exibir valor mensal e vidas no Kanban e na ficha, a fonte é a venda ativa mais recente; sem venda, usa-se a proposta ativa mais recente; sem ambas, usa-se o snapshot do lead preenchido manualmente ou por cotação. Uma cotação vinculada sobrescreve o snapshot manual anterior quando não há venda ou proposta ativa. Venda e proposta continuam em seus próprios registros; enquanto houver uma fonte formal ativa, a edição manual é bloqueada e salvar cotação não altera o snapshot nem esses registros. A migration 0215 deve ser aplicada antes do deploy: `/leads` e a ficha selecionam as colunas novas mesmo com a flag desligada. Registro: docs/implementations/completed/2026-10-30-valor-vidas-funil.md.

## DEC-166 - Piloto da extensão e aceite restrito ao plantão

**Aprovada pelo Vinicios em 2026-11-03.** O piloto da extensão é fechado por padrão e habilitado por uma allowlist global de IDs de usuário no Super-admin; lista vazia significa ninguém autorizado. Todas as rotas, páginas de conexão, ações de código e cartões de instalação verificam a mesma lista. O CRM baixa um ZIP versionado pelo `manifest.json`; a instalação manual usa “Carregar sem compactação” e cada versão nova exige baixar, extrair e atualizar no Chrome. Oferta vinculada a `dutyScheduleId` só pode ser aceita enquanto o corretor estiver no plantão efetivo exato; fora dele não há alteração de oferta nem efeitos. Oferta sem plantão continua com a regra anterior, aceite já concluído continua idempotente após o turno, e o aviso de fora do plantão fica somente na listagem.

## DEC-167 - Disparo manual de aviso de fechamento pendente

**Pedido do Vinicios em 2026-11-04.** A Direção pode recuperar o aviso de parabéns para o corretor atualmente responsável quando o lead já está em `documentation_pending` ou `under_analysis` e a notificação automática não foi registrada. A ação reutiliza o aviso/template existente, exige confirmação explícita, obedece a configuração habilitada por tenant, valida escopo e capacidade no servidor, não permite duplicação por lead/corretor e registra o resultado em auditoria. A ação aparece somente quando não existe envio registrado e há telefone do corretor; o disparo pode ficar aguardando processamento pelo canal configurado. Não altera a etapa nem registra venda.

## DEC-168 - Corretores pendentes podem ser planejados na escala mensal

**Pedido do Vinicios em 2026-11-04.** A flag global existente `feature_duty_inactive_brokers_enabled`, controlada e auditada pelo Super-admin, também habilita selecionar perfis pendentes de cadastro/convite na escala mensal. Enquanto o convite não for aceito, o corretor fica somente como reserva no plano publicado: não é criado vínculo ativo de escala, distribuição de leads ou notificação operacional. No aceite, as ocorrências futuras ainda válidas são promovidas para linhas datadas ativas na mesma transação do onboarding; ocorrências passadas, de plantão inativo ou de outra unidade são descartadas e auditadas. Desativar a flag impede novas inclusões/publicações com reservas pendentes, sem apagar as escalas já publicadas ou impedir a promoção de um convite já aceito. Este complemento revoga a exclusão de pendentes descrita na DEC-130 somente para a escala mensal.

## DEC-169 - Auditoria de atendimento pós-venda pelo canal de origem

**Aprovada pelo Vinicios em 2026-11-05.** Diretor e gestor da unidade podem iniciar campanhas limitadas a 300 leads, excluindo opt-out/número incorreto, telefone inválido, pesquisa recente em 60 dias, lead apagado/arquivado e conversa humana ativa nas últimas 24 horas. A pesquisa deve sair pelo mesmo canal e número da primeira mensagem recebida; se ainda não houve inbound, usa-se o número do primeiro contato outbound; por último, aceita-se associação única do canal padrão à fila/unidade. Canal ausente, ambíguo, desconectado ou sem template aprovado fica pulado com motivo, sem fallback para outro número. WAHA envia a apresentação como texto livre; Meta exige o template `pos_venda_apresentacao` aprovado na WABA de origem, categoria Utility ou Marketing. O envio é idempotente, limitado por horário e ritmo, auditado e protegido pela flag global `feature_post_sale_audit_enabled`, desligada por padrão. Registro: `docs/implementations/active/2026-11-05-pos-venda-auditoria.md`.

**Complemento de histórico (2026-11-09).** Mensagens aceitas pela outbox de pós-venda também devem aparecer na conversa canônica do lead em `/conversas`. Envios e recibos são espelhados idempotentemente em `whatsapp_messages`; o backfill histórico fica em SQL versionado e não é executado pelo código. Falhas de entrega da pesquisa não são tratadas como falha da mensagem inicial de qualificação.

## DEC-170 - Resultado diário do plantão no WhatsApp

**Regras validadas pelo Vinicios em 2026-11-10 e ajustadas na revisão.** O CRM compõe o resultado diário usando as filas originais dos leads, ofertas aceitas e médias por grupo de plantões na janela de `America/Sao_Paulo`. Para cada grupo e período, divide o total de leads distintos pelo total de corretores distintos somando todos os plantões correspondentes; a exibição da quantidade arredonda o resultado para cima. Indicações contam leads distintos com oferta aceita, cortadas às 13:30 em São Paulo, excluindo Plantão Plus e leads cuja fila original seja Alessandra Leads. A mensagem automática sai às 19h para o grupo exato `Fechamento Plantão Geral` pelo número WAHA configurado no tenant; nomes de fila e plantão vivem no objeto de configuração. O grupo PME exige prefixo `PME` e não entra em outro grupo; Online exige prefixo `Premium`. O total externo é WhatsApp Externo + RD. A mensagem usa o estilo do relatório das 18h com negrito, emojis e ` · `, sem zero à esquerda nas contagens e sem linha de telefone. O setting ausente permanece desligado e a flag global do Super-admin interrompe o recurso. O Diretor pode consultar a prévia e enviar manualmente. O cron reserva um envio por tenant/dia; cada envio manual usa chave própria por segundo e não consome a reserva. Falhas de grupo ou conexão ficam visíveis ao Diretor. Registro: `docs/implementations/completed/2026-11-10-resultado-plantao-automatico.md`.

## DEC-171 - Corretor troca a própria unidade em Configurações

**Adotada em 2026-11-09** com as opções recomendadas do plano, conforme a orientação do Vinicios de seguir as recomendadas; aguarda revisão visual antes do merge. O corretor ativo troca a própria unidade em Configurações > Minha unidade, só para outra unidade ativa da mesma empresa; tenant e identidade vêm do contexto do servidor. A troca é imediata, sem aprovação. Na mesma transação: membership e perfil do corretor mudam juntos, o vínculo com o supervisor é removido e as vagas dele nos plantões da unidade antiga que ainda não terminaram (semanais e datadas, inclusive o turno em andamento) são encerradas, saindo também da escala mensal publicada e do rascunho. Vagas datadas já terminadas ficam como histórico; plantões gerais da empresa (sem unidade) não mudam. Leads, negociações, papel, cargo e disponibilidade não mudam. Auditoria com origem, destino e vagas encerradas; os gestores das duas unidades são avisados (capacidade `broker_unit_change`). Flag global `feature_broker_self_unit_change_enabled`, ligada por padrão e desligável no Super-admin. Registro: `docs/implementations/active/2026-11-09-corretor-troca-unidade.md`.

## DEC-172 - Prioridade leve por tipo de plantão (Premium)

**Adotada em 2026-11-10** com a opção recomendada ("pode seguir com o recomendado", Vinicios). A carga do ranking passa a ser `recebidos no dia ÷ fator`, com fator = peso do tipo do plantão (1,0 a 1,3) × minutos de plantão cumpridos (nivelamento por horas, corrige a rajada da tarde), comparada por multiplicação cruzada numa função pura única (`plantao-priority-core.ts`) usada pelo ranking, pela escolha sob trava e pela prévia da fila. O peso vale só para leads quentes e mornos; volta a 1 quando a fatia do tipo nas ofertas do dia passa de 1,3× a fatia justa (com no mínimo 20 ofertas) ou quando a expiração do tipo nas últimas 2 h passa de 12%. Peso adaptativo (taxa de venda de 30 dias com encolhimento α=200, passo ±0,05/dia, n≥150 e ≥30 vendas) implementado e desligado até existir venda registrada no CRM. Controle: flag global `feature_plantao_priority_enabled` (padrão desligada) e `system_settings` `plantao_priority_<tenant>` com modo off/sombra/on (padrão off), editável só pelo Diretor com auditoria. Rollout: modo sombra 1 a 2 semanas (registra `plantaoPriority` no `offer_sent`), ligar com 1,15 se o Premium ganhar +3 a 5 pontos e nenhum plantão perder mais de 15%.

## DEC-173 - Evidência histórica e recuperação de avisos de venda

**Pedido do Vinicios em 2026-11-10.** A detecção pode converter automaticamente leads somente em `documentation_pending` ou `under_analysis`, com evidência literal validada contra a conversa real e pelo fluxo canônico `changeLeadStatus`. Entrevista médica ou videochamada concluída, dita pelo cliente ou corretor como fato consumado, é prova forte equivalente à proposta transmitida; entrevista aprovada também conta. Perguntas, tentativas, negativas e futuro não contam, e erros comuns de digitação como “videio chamanda” são normalizados. Evidência de pagamento validada em análise anterior permanece na memória da próxima análise, mesmo quando as mensagens saem da janela recente. O backfill considera mensagens recentes e todas as mensagens com indícios de pagamento, entrevista, transmissão ou contexto de comprovante nos últimos 30 dias; começa em dry-run e somente `--apply` invoca o caminho canônico. Diretor ou gestor da unidade pode recuperar o aviso à direção em lead no fechamento, usando a configuração atual, idempotência por lead e telefone e auditoria. Nenhum backfill será aplicado por esta entrega. Registro: `docs/implementations/active/2026-11-10-venda-detection-backfill.md`.

## DEC-174 - Recuperação conjunta dos avisos de fechamento

**Pedido direto do Vinicios em 2026-11-10.** Na ficha do lead em `documentation_pending` ou `under_analysis`, diretor e gestor da unidade autorizados veem um único botão para enviar os parabéns ao corretor e o aviso à direção. Antes da confirmação, a interface mostra o status e o horário de cada envio; a ação revalida no servidor e envia somente destinos sem registro na outbox, preservando a chave idempotente individual do corretor e de cada telefone da direção. Ao concluir, o próprio botão mostra o resultado; quando todos os avisos já têm registro, ele fica desabilitado com o estado explicado. A ação registra auditoria, respeita tenant, unidade, capacidade e configurações dos avisos. Substitui os controles manuais separados da DEC-167 para esta recuperação. Registro: `docs/implementations/active/2026-11-10-venda-detection-backfill.md`.

## DEC-175 - Bloco Dados da venda na ficha do lead

**Pedido direto do Vinicios em 2026-11-10.** Na ficha de lead que entrou em fechamento ou tem venda confirmada, o CRM consolida cadastro, dependentes, plano, proposta, venda registrada, marcos e evidências da conversa em um bloco copiável. A IA só pode fornecer fatos explícitos com citação literal localizada na conversa; esses campos ficam marcados como `IA (a confirmar)` e são preservados entre análises. CPF é extraído no servidor, mascarado para gestor e corretor, e revelado somente ao diretor. A leitura é limitada ao tenant e ao lead permitido: diretor, gestor da unidade efetiva e corretor atual. O bloco reutiliza a flag global `feature_conversation_intelligence_enabled`; acesso ao bloco gera auditoria sem incluir os dados consultados. Documentos usam somente rotas autenticadas. Registro: `docs/implementations/active/2026-11-10-venda-detection-backfill.md`.

## DEC-176 - Corretor vê o conteúdo do anúncio do lead, não o nome da campanha

**Decidido pelo Vinicios em 2026-11-10:** "deve mostrar os dados da campanha e não o nome dela, entende? O corretor tem que saber o conteúdo da campanha, plano etc para evitar oferecer um plano mais caro quando a campanha é de um plano custo e benefício". Exceção estreita à regra de 2026-10-16 (a origem do lead fica oculta ao corretor, citada na DEC-150): no lead de anúncio da Meta (formulário ou WhatsApp do anúncio), o corretor vê o cartão "De onde veio" com o plano anunciado (texto escrito pela gestão por campanha, até 280 caracteres) e o título, o texto e a imagem do anúncio, também antes do aceite. Continuam ocultos ao corretor: nome de campanha, conjunto, anúncio e formulário, IDs, página, data de captura, verba e gasto; `stripLeadOriginForBroker` não muda. O conteúdo sai por uma projeção fechada (`buildBrokerAdContext`, só `entry`, `offer`, `title`, `body`, `mediaType`, `imageUrl`). O criativo fica em cache por empresa e anúncio (`meta_ad_creatives`, Graph com `ads_read`, renovado após 24 h) e o plano anunciado em `meta_campaign_broker_briefs`, editado por diretor, gestor e marketing na tela da campanha, com auditoria. Controle: `feature_broker_ad_context_<tenantId>`, padrão desligado, no Super-admin com auditoria em `platform_audit_logs`. Plano: `docs/implementations/active/2026-11-10-corretor-ve-anuncio-do-lead.md`.

## DEC-177 - Intervalo de 8 min no começo do plantão e aceite com contador no Lite

**Pedido do Vinicios em 2026-11-11, aprovado com as opções recomendadas do plano** (`docs/implementations/active/2026-11-11-intervalo-inicio-plantao-e-aceite-com-contador.md`).

- **Intervalo de início de plantão (exceção estreita à DEC-151):** na primeira hora de uma ocorrência, enquanto há escalados por confirmar presença (não ausentes, não pausados; presencial com foto aguardando aprovação conta como pendente) e só 1 a 3 confirmaram, cada confirmado recebe no máximo um lead a cada 8 minutos, contados da última oferta dele (exceto CANCELLED), em qualquer fila. Termina no que vier primeiro: ninguém pendente, 4 confirmados ou 1 hora depois do início. Lead quente (alta aptidão, DEC-153) não espera. O corretor no intervalo mantém a vez no rodízio; o lead vai ao próximo livre e, se todos estiverem no intervalo, espera a primeira liberação ou um colega confirmar. Vale para presencial e online; o plantão extra da noite (DEC-152) fica fora. Checado de novo sob trava por corretor. Fail-open: erro ou flag desligada = distribuição como antes. Flag global `feature_duty_start_offer_interval_enabled` (padrão desligado), em Super-admin › Operações. O diretor vê "Intervalo de início" com contagem no cartão do corretor e uma linha no cabeçalho da escala; o corretor vê uma frase no cartão de presença.
- **Aceite com contador:** com a flag por empresa `feature_lite_accept_handoff` ligada, "Aceitar e chamar no WhatsApp" (Início, listas, chat e tela do lead) grava o aceite como antes, mas não abre o WhatsApp no clique: a tela do lead mostra o quadro "Antes de chamar" (nome, o que quer, plano, vidas, cidade) e a pílula verde "Abrir WhatsApp · 0:30", centralizada no pé, no celular e no computador. Tocar abre na hora; ao zerar, tenta abrir sozinho e, se o navegador barrar, vira "Toque para abrir o WhatsApp" pulsando. "Ficar aqui" fecha o quadro (o lead continua aceito). A contagem para com a aba no fundo. Sem toast de sucesso nesse modo (LITE §7).


## DEC-178 - Cotador real exclusivo de Vinicios e condição pendente

Data: 2026-11-11. Status: aprovado pelo Vinicios nesta sessão.

O catálogo recuperado pode mostrar produto com preço vigente e condição comercial pendente, com motivo claro. Proposta final e PDF comercial são bloqueados no servidor até revisão autorizada; confirmar leitura não libera a proposta. A publicação inicial é exclusiva do usuário Vinicios Ragazzi no vínculo ativo de corretor, sem liberar outros corretores ou tenants.

A implementação preserva o design Conversa/Arc e usa armazenamento privado R2 já existente para lotes imutáveis com hash e dados comerciais completos, sem dependência da API de origem em produção. Configuração, revisão e ocultação de produtos ficam no Super-admin e geram auditoria. Critérios de adesão, vínculos e formação empresarial ainda sem interpretação executável mantêm o bloqueio. A extensão do modelo para múltiplos titulares e a equiparação entre municípios de atendimento e de comercialização continuam pendentes.

Referência: BR-098; `docs/implementations/active/2026-11-11-cotador-corretor-catalogo-real.md`. A decisão foi chamada DEC-169/BR-091 no plano local anterior; os identificadores foram renumerados para preservar decisões já publicadas na branch de produção.

## DEC-179 - Venda fechada para a direção no WhatsApp

**Pedido do Vinicios em 2026-11-11, com o texto aprovado por ele.** Quando um lead vira `converted` pela primeira vez, pela IA (detecção de venda) ou por uma pessoa (`changeLeadStatus`, Registrar venda ou proposta convertida), a direção recebe no WhatsApp, pelo número da empresa, o aviso "Venda fechada para a direção" (`LEAD_CONVERTED_DIRECTOR`, propósito `leadConvertedDirectorAlert`), além do aviso no app que já existia. Aviso próprio na tela Avisos da equipe: classe crítica, ligado por padrão, canal número da empresa, números próprios com fallback para os do "Fechamento para a direção"; liga/desliga, canal, mensagens da biblioteca e números seguem a mesma governança e auditoria dos outros avisos. O texto traz cliente, telefone, negócio (`closingDealLine`), corretor, dias desde a entrada no fechamento (histórico de etapas; some quando o lead pulou o fechamento), como a venda foi confirmada e o trecho da conversa (só venda da IA; pessoa mostra "Registrada por"), o que falta no CRM (valor, operadora/plano, confirmação da operadora; some quando nada falta) e o link do lead. Confirmação da operadora conta como presente com documento aprovado do lead, comprovante na venda ou nº da proposta/apólice. Uma vez por lead e número (`lead-converted-director:<leadId>:<telefone>` na outbox): voltar de Convertido e converter de novo não reenvia. Quando o Registrar venda (ou a proposta convertida) chega com o lead já Convertido, isto é, a venda já foi avisada (ex.: a IA converteu antes), sai só a mensagem curta "📝 Venda registrada no CRM" (cliente, corretor, `closingDealLine` com valor e plano registrados, link), propósito `leadSaleRegisteredDirectorAlert` sob o mesmo aviso, interruptor e números (`extraPurposes`; usa só o texto próprio, sem mensagem da biblioteca), uma vez por lead e número (`lead-sale-registered-director:<leadId>:<telefone>`). Registrar primeiro manda só o aviso principal. Conversão por regra ou sistema também avisa (decisão: sempre que virar `converted` pela primeira vez). Falha de envio nunca desfaz a conversão (log só com o id do lead). Variáveis limitadas a 512 caracteres (trecho até 200); linha ausente viaja como "-". **Substitui o caminho de venda do commit 726d1893** (venda pelo aviso "Fechamento para a direção" com título de venda, `notifyDirectorsSale`), por decisão do Vinicios em 2026-11-11: ele foi removido no merge; o restante daquele commit (filtros de fechamento e convertidos, lembrete de registro ao corretor) continua.

## DEC-180 - Carteira Lite do corretor usa os registros e retornos canônicos

**Adotada pelo recomendado do plano em 2026-11-11.** `/clientes` continua sendo a carteira pós-venda baseada em `clients`; Leads continua sendo a oportunidade comercial e conserva sua máquina de estados. A lista do corretor deriva do tenant e do corretor da sessão, com paginação no servidor. Próxima ação e atenção vêm de `lead_tasks` abertas e de dados de renovação já registrados em `active_customers`; nenhuma ausência de tarefa ou contrato é apresentada como situação em dia. Um contrato só conta como atenção para renovação enquanto estiver ativo, com `renewal_status` `pending_window` ou `in_renewal`, `expiration_date` hoje ou posterior e janela persistida que comece até 30 dias. Busca por telefone só é aplicada a consultas numéricas de ao menos quatro dígitos; filtros de retorno usam intervalos sem sobreposição. Etiquetas, histórico importado, comissões e estados do benchmark ficam fora de C0-C2. A capacidade fica atrás de `feature_broker_client_wallet_lite_enabled`, global, desligada por padrão e auditada pelo Super-admin. O índice auxiliar de `active_customers` é operacional e não cria estado de domínio.

## DEC-181 - Fila com plantão só distribui no plantão

**Pedido do Vinicios em 2026-11-12** ("Desative essa opção, leads somente distribuídos em plantões"). **Substitui a parte da DEC-109 sobre `unit_roster`.** Corretores recebiam lead de madrugada: a fila "Alessandra Leads" (plantões de segunda a sexta, 9h às 18h) estava com "Usar disponibilidade normal da unidade", então fora do plantão ofertava para a unidade inteira, a qualquer hora, e trocava de corretor a cada ~10 min (85 ofertas entre 22h e 7h em 14 dias; um lead passou por 33 corretores numa noite). Agora fila com plantão escolhido nunca cai na unidade inteira: fora do plantão o lead aguarda o próximo (`wait_next_duty`) ou vai para a fila de contingência (`fallback_queue`). A opção sumiu da tela; `unit_roster` gravado em fila com plantão é tratado como aguardar no motor (`resolveDutyFallbackDecision`) e convertido ao salvar. Fila sem plantão continua com a disponibilidade da unidade. O plantão extra da noite (DEC-152) segue igual. Sem migration.

## DEC-182 - Venda Automatizada (piloto): a IA vende um lead quente por vez e só o gestor entrega

**Pedido do Vinicios em 2026-11-12**, com as opções recomendadas adotadas por instrução dele. Plano e revisão: `docs/implementations/active/2026-11-12-venda-automatizada.md`.

- **Escopo:** por empresa (`feature_auto_sale_<tenantId>`, desligada; kill switch `feature_auto_sale_global_enabled`), uma negociação aberta por empresa (índice parcial único), escolhida pelo diretor na área Comercial › Venda Automatizada. A assistente se apresenta como assistente virtual da corretora.
- **Nunca passa a corretor sozinha:** o agente não distribui, não oferta, não atribui e não avisa corretor. Só o gestor que escolheu a negociação é chamado (app e WhatsApp) e só a escolha manual dele ("Entregar a um corretor", pela atribuição manual do CRM, auditada) muda o dono. Enquanto aberta, o lead sai da distribuição (motivo `auto_sale`), da qualificação, do turbo, da conversa inteligente e da régua WAHA.
- **Preço só do snapshot:** toda cotação é um retrato imutável do `simulate` do catálogo real (`auto_sale_offers`); mensagens de preço, PDF e imagem saem dele. Valor em reais escrito pela IA que não esteja no snapshot vigente barra a mensagem e chama o gestor; texto editado pelo gestor é conferido de novo e só sai com confirmação auditada.
- **Elegível:** lead quente, ativo, com telefone, sem corretor que tenha aceitado (oferta pendente é cancelada na escolha), sem opt-out, sem bloqueio 131049 em 30 dias, fora de pós-venda e com base legal: consentimento registrado ou mensagem recebida do próprio cliente (LGPD art. 7º, V).
- **Modos:** Simulação (nada sai), Copiloto (padrão; cada mensagem espera aprovação) e Autopiloto (flag própria `feature_auto_sale_autopilot_<tenantId>`, desligada; só planos revisados).
- **Envio:** Meta oficial por padrão, WAHA só no número em que o cliente já escreveu e só texto; dias úteis das 8h às 21h; 6 mensagens por hora e 25 por dia; fora da janela de 24 h só template aprovado (sem template, fica retido com o motivo). Parâmetros editáveis no Super-admin com auditoria.
- **Áudio:** transcrição liberada na negociação (10 por dia, até 5 min), sem depender da flag de áudio da qualificação; o custo entra na negociação.
- **Fim:** encerrar devolve o lead à distribuição e a conversa ao estado anterior; opt-out grava `optOutAt` e o lead não volta às réguas; negociação sem decisão do gestor por 72 h volta sozinha à distribuição.
- **Dados:** `drizzle/0228_auto_sale.sql` (não aplicada; o código tolera tabela ausente). Job `/api/internal/jobs/auto-sale` a cada minuto, com lease e heartbeat.
- **Adendo (2026-11-12, pedido do Vinicios): link público da cotação.** A cotação também vai por link de uma página pública do sistema (`/compartilhado/cotacao/<token>`), sem login, com o mesmo conteúdo do PDF tirado do snapshot. Token só com hash no banco, válido até a validade da cotação, revogado no opt-out e desligado junto com a flag da empresa. Com o link (padrão, editável no Super-admin), imagens e PDF deixam de ir no chat; o link vai como texto em qualquer canal, inclusive WAHA. Limite padrão por hora sobe para 12 mensagens.
- **Adendo (2026-11-12, pedido do Vinicios): todos os tipos de cotação.** O agente cota PF, adesão (resolvendo a entidade do catálogo pela sigla, nome ou profissão), PME (tipo de empresa e tempo de CNPJ) e odonto. Pendências que são só conferência de documento (vínculo de dependente, entidade da adesão, tempo de empresa e grupo na PME) não bloqueiam mais o Autopiloto; plano não revisado e critério sem confirmação na fonte continuam bloqueando.

## DEC-187 - Cliente que já possuo: carteira anterior do corretor sem venda

**Adotada pelo recomendado do plano em 2026-11-13, aprovada pelo Vinicios** ("pode seguir com a 4b pelo recomendado"). Proposta: `docs/ux/phase2/2026-11-13-plano-modo-corretor-etapa4b.md`. O corretor cadastra clientes que já atendia fora do CRM e os contratos que eles já têm.

- **Modelo:** `clients.lead_id` passa a ser anulável; nova coluna `clients.source` (`sale` ou `prior_portfolio`, padrão `sale`) com CHECK: `sale` exige `lead_id`, `prior_portfolio` exige `lead_id` nulo. Assim "cliente de venda" equivale a `lead_id is not null`, filtro que funciona antes e depois da migration. Novas colunas `origin_note` (de onde veio) e `created_by`. Nova tabela `client_prior_contracts` (produto, operadora em texto ou id do catálogo, início de vigência, renovação, situação `active`/`cancelled`/`unknown`, observação), **sem venda, valor ou comissão**. Campo desconhecido fica nulo e aparece como pendente.
- **Regra:** nada disso gera venda, comissão, repasse, conversão, meta, ranking ou pontos, nem cria lead ou entra na distribuição. Métricas e listas de clientes da gestão e relatórios contam só clientes de venda; o cadastro próprio fica na carteira do corretor responsável.
- **Carteira:** a visão Clientes mostra os dois tipos, com o selo "Carteira anterior"; Precisa de atenção inclui contrato anterior ativo com renovação entre hoje e 30 dias (mesma janela da DEC-180); sem data de renovação nunca é "em dia".
- **Duplicidade** checada por telefone no escopo autorizado (clientes e leads do próprio corretor); fora dele só aviso genérico, sem nome ou responsável, e a tentativa é auditada.
- **Auditoria:** `client.prior_portfolio.created/updated`, `client_prior_contract.created/updated/removed`, `client.prior_portfolio.duplicate_blocked`, com tenant e ator.
- **Chave:** `feature_broker_prior_clients_enabled`, global, desligada por padrão, auditada no Super-admin (Novidades do corretor); só vale com `feature_broker_navigation_reorg_enabled` e `feature_broker_client_wallet_lite_enabled`. Desligar esconde a opção sem apagar dados.
- **Dados:** `drizzle/0231_broker_prior_clients.sql` (aditiva e reversível; não aplicada). O código tolera colunas e tabela ausentes: a opção some e os contratos anteriores não entram nas contagens.
- **Pendência para a etapa 6 (Agenda):** próxima ação e retorno de cliente sem lead (`lead_tasks` é por lead); decidir entre `lead_tasks.client_id` anulável ou tabela própria.

## DEC-191 - Listas de importação do supervisor separadas por importação

**Adotada pelo recomendado do plano em 2026-11-24**, a pedido do usuário ("se ela subir uma nova lista, ela entra como se fosse uma nova pasta de leads separada"). Registro: `docs/implementations/active/2026-11-24-listas-de-importacao.md`.

- **Modelo:** tabela `supervisor_lead_lists` (nome, supervisor que importou, unidade, quando, entraram, duplicados, rejeitados, `legacy`) e coluna `leads.import_list_id`. O id da lista é o mesmo `importId` que a importação já gravava em `leads.source_metadata`.
- **Nome:** padrão "Lista DD/MM" com a data de Brasília; outra no mesmo dia vira "Lista 24/11 (2)". O supervisor troca o nome no passo Conferir e pode renomear depois (nome repetido também ganha o número).
- **Números:** entraram = leads gravados; duplicados = já estavam no CRM (vistos no Conferir e no servidor); rejeitados = contatos que ficaram de fora por problema (sem celular, inválido, repetido na própria planilha). Os que passam do limite semanal ficam para depois e não contam como rejeitados.
- **Leads antigos:** agrupados pelo `importId` que cada importação já gravava, com o nome do dia em que entraram. É o mais fiel: cada importação antiga volta a ser a lista que foi de verdade. Duplicados antigos vêm da auditoria `supervisor_import.created`; rejeitados antigos não eram guardados e ficam 0. Lead sem `importId` (não deveria existir) vai para "Importações anteriores".
- **Tela:** a vista "Lista importada" do supervisor mostra as listas como pastas (tabela Lite); clicar abre só os leads daquela lista, com o status de cada um e o filtro "Lista"; "Todos os contatos" junta tudo dizendo a lista de cada um. Distribuir dentro de uma lista vale só para ela.
- **Auditoria:** `supervisor_lead_list.created` e `supervisor_lead_list.renamed`; `supervisor_import.created` e `.distributed` passam a levar `listId`.
- **Chave:** a mesma `SUPERVISOR_LEAD_IMPORT` (desligar esconde a importação inteira). **Dados:** `drizzle/0236_supervisor_lead_lists.sql` (aditiva; aplicada em produção em 24/11/2026 com o ok do usuário). O código tolera a migration ausente: sem ela, continua a lista única de antes.

## DEC-192 - Pós-venda passa o lead para outro corretor quando faltou contato ou continuidade

**Pedida pelo Vinicios em 2026-11-24; implementada desligada. Ligar em produção depende do ok dele.** Quando o cliente conta na conversa do pós-venda (R1, R2, pesquisa manual ou R0) que ficou sem contato, ou que o corretor começou e parou ("mandou mensagem mas não concluiu", "não deu continuidade", "não fala nada há 2 dias"), a IA responde que vai passar o atendimento para outro corretor, que vai chamá-lo em seguida. O lead é solto do corretor avaliado (só se ainda está com ele), volta para a fila (`returned_to_queue`, origem `post_sale`, motivo "pós-venda: cliente sem continuidade do corretor X") e a distribuição normal oferece para outro corretor, respeitando plantão e filas. O corretor antigo fica fora das ofertas desse lead por 30 dias. Fica tudo auditado (`lead.post_sale_redistributed`), com nota no lead, aviso ao corretor antigo e o alerta do pós-venda para direção e gestor da unidade. Sem contato, a IA primeiro pergunta se o cliente ainda quer ajuda; só o "sim" troca. Não troca: lead vendido, perdido, em documentação ou em análise, lead já com outro corretor, dono diretor ou lead na Venda Automatizada. Interruptor por empresa em `system_settings` (`post_sale_handoff_<tenantId>`), desligado por padrão; com ele desligado, a IA só avisa a equipe, como antes. Registro: `docs/implementations/active/2026-11-06-pos-venda-regua-automatica.md`.
## DEC-193 - Etapa "Entrei em contato" com o relato do contato

**Pedido do Vinicios em 2026-11-24, adotada pelo recomendado do plano.** "Adicione em etapa do lead, na hora do registro, a etapa de 'Entrei em contato' com uma área de observação (para descrever o processo do contato)."

- **Etapa nova no funil:** `contacted` ("Entrei em contato") no enum `lead_status`, entre `in_contact` (Em atendimento) e `quote_sent` (Cotação enviada). Migration aditiva `0237_lead_status_contacted.sql`.
- **Relato obrigatório para pessoa:** quem registra a etapa (corretor, gestor, diretor) conta como foi o contato (até 2000 caracteres), validado no servidor. O texto vai para `lead_stage_history.reason` e para a linha do tempo (`lead_interactions`, "Como foi o contato: ..."). Pode ser registrada de novo a cada contato ("Novo contato registrado").
- **A IA nunca move um lead para essa etapa** (ela leva o relato do corretor); o passo a passo da IA trata o lead nela como Em atendimento. Mudança em lote, Desfazer do Sasá e o agente do diretor também não levam para ela.
- **Listas de etapas:** onde Em atendimento conta como etapa aberta (filtros, kanban, funil, relatórios, SLA, pós-venda, distribuição), Entrei em contato também conta.
- **Super-admin:** `feature_lead_contacted_stage_enabled` (padrão ligada). Desligada, a etapa sai do registro do corretor e o servidor recusa mover lead para ela; quem já está nela continua.
- **Auditoria:** a mudança segue a auditoria de `changeLeadStatus` (`audit_logs`, histórico de etapas).

Registro: `docs/implementations/active/2026-11-24-etapa-entrei-em-contato.md`.

## DEC-194 - "Continuar Atendimento IA" em lead com corretor pergunta se o corretor entrou em contato

**Pedido do Vinicios em 2026-11-30** (caso Adriana: lead com o corretor Carlos voltou a escrever pela Coex 3232 e ficou sem resposta).

- **Botão:** em lead com corretor (fora de vendido e perdido), "Continuar Atendimento IA" não requalifica mais. Abre na hora a conversa R0 do pós-venda, que pergunta ao cliente se foi atendido e recebeu a cotação, pelo mesmo número em que ele escreveu (`startPostSaleR0ForLead`). Lead sem corretor continua como antes.
- **Sem chave nem piloto:** o pedido manual vale com a R0 desligada e fora das filas do piloto, sem espera mínima nem horário comercial. Continuam as proteções: pediu para não receber, pesquisa aberta, número da empresa (nunca o WhatsApp do corretor nem o número da equipe) e janela de 24 h do Meta. Quando algo bloqueia, o botão diz o motivo.
- **Resposta:** segue a R0. "Quer mais" (cotação nova, outra operadora, dúvida) agora avisa o corretor por sino e push, sem troca de corretor. "Não fui atendido" continua sem aviso ao corretor e vai para a direção pela escalada de 15 min; a troca de corretor segue atrás de `post_sale_handoff_<tenantId>`.
- **Por que ela ficou sem resposta:** a Coex 3232 não tem IA (`skipAiQualification`), e a R0 automática depende de `post_sale_r0_<tenantId>` com a fila no piloto. Ligar a R0 para as filas resolve o caso automático, inclusive na Coex.
- **Registro:** campanha "Pergunta sobre o corretor pedida pela equipe" por dia, survey com `answers.r0.trigger = "manual"` e `audit_logs` `post_sale.r0.started` com quem pediu.

## DEC-196 - Lead com corretor que escreve recebe na hora a pergunta sobre o corretor

**Pedido do Vinicios em 2026-11-30** (caso Rosângela: escreveu pela Coex 3232 às 14:45, a Viviani recebeu os avisos do vigia sem ler e o cliente ficou sem resposta).

- **Quando:** lead com corretor manda mensagem e a IA não está conduzindo (Aguardando humano, Humano assumiu ou sem conversa da IA). A IA manda na hora, pelo número em que ele escreveu, "Oi, {nome}! Aqui é a {assistente}, da {empresa}. Recebi sua mensagem. Me conta uma coisa: {corretor} já falou com você e mandou a cotação?". A resposta segue a R0 (DEC-194): "quer mais" avisa o corretor, "não fui atendido" vai para a direção, troca de corretor só com `post_sale_handoff_<tenantId>`.
- **Mesmo fluxo do botão:** `startPostSaleR0ForLead` com `mode: "inbound"`, chamado pelos webhooks Meta (inclusive Coex) e WAHA depois da venda automatizada e do pós-venda, antes da IA de qualificação.
- **Proteções:** não sai se uma pessoa da empresa respondeu nas últimas 24 h (salvo mensagem de encerramento), no máximo uma por ciclo (id fixo pela última resposta humana) e uma a cada 7 dias por lead, nunca com opt-out, conversa de pós-venda aberta, lead vendido ou perdido, venda automatizada aberta, número da equipe ou WhatsApp do corretor; no Meta, só dentro da janela de 24 h. Lead sem corretor segue a qualificação.
- **Chave:** `post_sale_r0_inbound_<tenantId>` em system_settings. Ausente = ligada; `false` desliga.
- **Vigia:** a pergunta e a resposta da IA saem como `assistant` e não zeram o relógio do "Ninguém fica sem resposta". A resposta de fora do horário não sai no ciclo em que a pergunta já saiu.
- **Na conversa:** os degraus do vigia, a resposta de fora do horário e a pergunta viram notas de sistema, lidas de `audit_logs`. A nota da pergunta não aparece para o corretor (pós-venda fora da visão dele, 09/11).

## 2026-12-03 - Cadastro público pelo supervisor

A pedido do Vinicios, o supervisor pode emitir o link antes de conhecer os dados do corretor. O primeiro acesso mantém o prazo de 72 horas e o uso individual dos convites. A emissão fixa empresa, unidade, supervisor e vínculo. O aceite exige que a equipe continue ativa e habilitada e cria apenas contas novas. Desligar o recurso no Super-admin bloqueia emissão e aceite.

## 2026-12-03 - Identidade natalina sazonal

A versão natalina conserva o rosto, uniforme e âncora do Capitão aprovados. Splash, banner e carregamentos usam as novas poses por referências versionadas.

## 2026-12-04 - Adiantamento por e-mail

Pedido do diretor; respostas do usuário em 04/12/2026. Os pedidos que chegam em `adiantamentos@ancorasaude.com.br` viram solicitações de adiantamento sozinhos.

- **Aprovação:** o e-mail do supervisor ou da Adm vale como aprovação do supervisor. Com a faixa de parcelas no texto ("total", "1ª parcela", "1 a 3"), a solicitação entra direto em "Com o financeiro", com o evento de aprovação do supervisor em nome de quem mandou (ou do supervisor do corretor). Sem a faixa, vai ao supervisor no sistema.
- **Caixa:** tudo o que chega na Entrada de adiantamentos@ (sem marcador). Respostas numa conversa já importada são ignoradas.
- **Nunca descartar:** faltou anexo, leitura ou dado, entra com "Precisa revisar" e o motivo. Sem corretor achado, fica em "E-mails sem corretor" na fila do Financeiro, que escolhe o corretor.
- **Resposta:** quando o financeiro (ou quem autoriza) aprova, recusa ou devolve, o sistema responde na mesma conversa, com a previsão de pagamento ou o motivo.
- **Controle:** `feature_advance_email_import` (super-admin) liga, escolhe a empresa, a caixa, a busca e a resposta. Auditoria em `erp_events` (`erp.request.email_imported`, `erp.request.email_replied`).
- **Google Workspace:** quem administra é a TI (não o usuário); o passo a passo está em `docs/runbooks/adiantamento-por-email.md`.

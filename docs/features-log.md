# Histórico de Funcionalidades Adicionadas (Features Log)

## 03/12/2026 - Artes natalinas do Capitão Âncora e da Sasá

Splash, banner inicial, pose padrão e carregamentos Lite usam as novas artes sazonais com o uniforme oficial. PNGs fonte e WebP versionados.


## 03/12/2026 - Cadastro por link da equipe

Em `/equipe/minha`, o supervisor gera e copia um link de uso único ao lado de Novo corretor. Quem o recebe preenche o primeiro acesso e entra como corretor na equipe e unidade de origem. A emissão e o cadastro são auditados. O recurso pode ser desligado nos ajustes do Super-admin.

## 25/11/2026 - Controle do Supervisor Lite

- O Supervisor acompanha disponibilidade, plantão/presença, leads em atendimento, aceites e primeiros contatos por corretor. A lista separa ofertas sem aceite por mais de cinco minutos, primeiro contato vencido (24 h para `supervisor_import`, conforme prazo confirmado) e retorno vencido. A tela atualiza a cada 60 s quando visível.
- `/equipe/observacoes` reúne texto integral, etapa, autor, data/hora e lead, com filtros de corretor/etapa, paginação e escopo da unidade/equipe. A ficha do lead mostra observações do corretor que segue responsável.
- Sem migration ou escrita em banco. Validação dirigida: 31 testes passaram; type-check, ESLint focado e build Webpack passaram. O harness completo encontrou falhas preexistentes de encoding/lint e da suíte geral, fora dos arquivos desta feature. Registro: `implementations/completed/2026-11-25-supervisor-controle.md`.

## 23/11/2026 - Corretor troca o próprio telefone

- Em Configurações > Meu telefone (Lite), o corretor digita o celular novo e troca. O servidor valida o celular brasileiro (DDD existente, 9 depois do DDD), grava como 55 + DDD + 9 dígitos e recusa número que já é de outra pessoa da empresa, comparando também cadastros antigos sem 55 ou sem o 9. A troca fica no log de auditoria (`broker_profile / alterou_telefone_proprio`, com o número antigo e o novo) e aparece em /integridade. Nenhuma mensagem é enviada ao número novo. Avisos de lead, plantão, recuperação de senha, OpenWA, WAHA e Call Âncora já leem `broker_profiles.phone` na hora. Testável em /dev/laboratorio > "Trocar meu telefone". Sem migration.

## 19/11/2026 - MVP visual do Call Âncora

- Entrada no Lite e na navegação normal para quem tem acesso, rota `/call-ancora` com pareamento por QR de uso único, ligação simulada, cronômetro, próximo contato, classificação e interessados. `/call-ancora/celular` mostra contato fictício, link `tel:` e simulação; `/dev/laboratorio` demonstra o fluxo sem pareamento. Estado temporário em memória, sem gravar no CRM e sem criar leads. `CALL_ANCORA_VISUAL` começa desligada; corretores só recebem acesso quando o Super-admin liga a flag, enquanto admins ativos da plataforma e desenvolvimento podem abrir a demonstração. Não inclui base de frios nem discagem real automática. Registro: `docs/implementations/active/2026-11-19-call-ancora.md`.

## 19/11/2026 - Ajustes das sessões do Call Âncora

- A tela móvel para de consultar quando a API encerra a sessão (401/403) e pede um novo QR. `Ver como` separa o armazenamento do admin da sessão do corretor visualizado; leituras também removem sessões ociosas e tickets antigos. Validação: 20 testes focados, TypeScript, ESLint e build Webpack.

## 19/11/2026 - Rail e discagem automática do Call Âncora

- O rail Assistentes do corretor mostra `Call Âncora` pelo mesmo gate de flag, admin ativo ou desenvolvimento e usa ilustração própria; no celular, a entrada continua em Mais. A preferência `Discagem automática` vale para a sessão e aparece no celular: ligada, a classificação abre contagem de três segundos com pausa e a próxima simulação começa sozinha; desligada, o próximo contato fica parado com `Ligar para o próximo`. A página web não abre `tel:` sem toque; discagem real automática depende do app Android com `TelecomManager.placeCall`. Estado temporário, sem migration nem escrita no CRM.

## 18/11/2026 - Capitão maior no banner mobile de Plantões

- A ilustração do Capitão no banner compacto passa de 116 px para 144 px em telas menores que 640 px. A coluna acompanha a arte para ela não cobrir a mensagem; estados, ação e destino de informar horários não mudam. Registro: `docs/implementations/active/2026-11-18-identidade-capitao-ancora.md`.

## 18/11/2026 - Identidade do Capitão Âncora e da Sasá

- Artes e referências visuais ativas do mascote atualizadas para o Capitão Âncora; a conversa de avisos passa a usar Sasá, assistente de convés. Copy de distribuição e financeiro adota termos diretos de trabalho; os dez ícones objetuais das rotas, as funções, IDs técnicos, permissões e caminhos permanecem.
- Avatar/logo da Sasá atualizado para somente o rosto oficial do Capitão, com bigode branco, boné com âncora e fundo azul. URLs versionadas nas artes do mascote corrigem o cache antigo; os banners de Início e Plantões exibem a mesma arte marinheira.
- As duas versões renderizadas do vídeo de boas-vindas ainda contêm Jack. A fonte editável do projeto não está neste repositório; atualização e render dos vídeos permanecem pendentes até o projeto ser recuperado.
- Decisão: DEC-189. Contrato visual: `docs/design-system/MASCOTE.md`. Registro: `docs/implementations/active/2026-11-18-identidade-capitao-ancora.md`.

## 17/11/2026 - Egress da distribuição: consultas memorizadas por passo

- `processQueuedLead` reutiliza o roster e as unidades de fallback dentro do mesmo passo do lead. A reentrada por corretor sem canal compartilha o snapshot; reentradas que mudam fila ou ciclo iniciam um passo novo e consultam o estado atualizado. Testes comparam a sequência de corretores com e sem memo e contam as consultas.
- O pool PostgreSQL de background usa 600 s somente no transaction pooler (6543); no session pooler (5432), conserva 30 s. O pool de páginas mantém os limites atuais e `fetch_types` continua habilitado para arrays `text[]`.
- Validação: 644 testes focados passaram (10 ignorados), os quatro testes DB de distribuição passaram no Postgres sintético isolado, TypeScript, ESLint e build Webpack passaram. A suíte global do harness encontrou falhas em testes fora dos arquivos alterados e foi interrompida.

Este documento registra todas as funcionalidades e melhorias de engenharia adicionadas ao **CorreTop**, organizadas por área e funcionalidade, para manter a rastreabilidade do sistema.

## 17/11/2026 - Ajustes da revisão do Lote A

- O lock de criação de lead mantém o advisory lock para telefones com menos de 8 dígitos usando os dígitos recebidos. Conversão por proposta e registro manual compartilham o lock transacional por lead, bloqueiam uma segunda venda ativa e preservam a resposta idempotente da proposta. A foto presencial substitui apenas a autoconfirmação do corretor (`confirmedBy IS NULL`), sem sobrescrever ausência ou validação da direção. Testes concorrentes passaram no PostgreSQL sintético da porta 5442.
## 16/11/2026 - Auditoria de concorrência, Lote A

- Claims no PostgreSQL impedem efeitos duplicados ao converter proposta em venda, registrar venda com documentos aprovados, assumir investigação, revisar documentos, mover escala, aceitar convite e consumir retry da qualificação.
- Criação de lead por telefone usa um lock transacional por tenant nos caminhos manual, CSV, importação, Meta, OpenWA e WAHA. OpenWA usa o filtro compartilhado de candidatos também durante a releitura protegida, preservando telefones curtos. A pré-confirmação de turno estritamente contíguo usa a ocorrência única e UPDATE condicional auditado.

## 15/11/2026 - Ícones dos assistentes mais leves

- Os objetos visuais das áreas na lista lateral passam de 44 px para 35 px, centralizados no slot de 44 px existente. A linha mantém sua área de toque; Jack, marca verificada, iniciais e avatares pessoais não mudam.

## 15/11/2026 - PWA abre direto no dashboard

- O manifesto do PWA passa a iniciar em `/dashboard`. Se uma instalação existente ainda abrir a raiz, a landing detecta `standalone`, `window-controls-overlay` ou o modo de tela inicial do iOS e redireciona ao dashboard. No navegador comum, `/` continua exibindo a landing. O dashboard mantém sua autenticação e resolução de papel no servidor.

## 14/11/2026 - Entrada sem atrito no Lite (Postel e Miller)

- Módulo único `src/shared/input` (telefone BR, CPF/CNPJ com dígito verificador, valor em centavos, data dd/mm/aaaa e ISO, máscara que mantém o cursor e aceita colagem bagunçada) aplicado no telefone de Adicionar contato, Cliente que já possuo e simulador de cotação e no CPF de Pessoas da contratação; cópias locais de telefone trocadas por funções legado idênticas (formato gravado em `leads.telefone` não muda); cartão Lite no celular mostra no máximo 6 campos e o resto em "Mais dados".

## 13/11/2026 - Lite: polimento de movimento (antecipação, follow-through, arco, profundidade)

- Hover que sobe 1px só no confirmar venda e no aceitar do "Seu próximo passo" (`ct-anticipate`); mola de assentamento só no que chega (folha "O que você quer fazer?", check do `LiteSuccess`, cartão novo em "Agora"); ponto em arco do aceite até a contagem de Leads, no máximo 1 vez a cada 10 min; coluna erguida do kanban respeita o kill-switch. Tudo desligado com movimento reduzido. Detalhes em `docs/ux/motion-frequencia.md`.

## 13/11/2026 - Lite: movimento por frequência de uso

- Meta do dia e ranking da semana animam só na primeira abertura do dia (`useFirstTimeToday`, dia de São Paulo); avisos ocasionais e tour em até 320ms; gradiente do consentimento sem loop. Tabela em `docs/ux/motion-frequencia.md`.

## 13/11/2026 - Lite: feedback e foco (Motion e UX, fase 3)

- Confirmação no próprio lugar com `LiteSuccess` ao registrar venda (Etapa atual; sem overlay no v2, toast de apoio) e ao salvar a ficha do cliente e as ações rápidas do perfil; `LitePress` nos cartões e links primários da home do corretor e nas linhas de conversa; uma ação primária por tela na home (Ferramentas em ghost, aceites da lista secundários); contador da Fila e da aba Leads pulsa uma vez (240 ms) só quando sobe, nada com movimento reduzido.

## 13/11/2026 - Lite: resposta otimista nas 3 ações mais frequentes do corretor

- Aceitar lead mostra "Lead aceito" na hora (`useOptimistic`, botão travado contra duplo aceite) e volta com o erro da action se o servidor recusar; mensagem na conversa entra na hora como "Enviando", e em falha fica "Não enviada · Tentar de novo" sem perder o texto; mudar etapa na tela do lead (Lite) muda e fecha a folha na hora, e volta reabrindo a folha com aviso se o servidor recusar. O kanban Lite de /leads não move cartão entre etapas (só reordena colunas), por isso ficou de fora. Lógica em `src/lib/optimistic-core.ts` e `src/components/chat/user-send-core.ts`, com testes.

## 13/11/2026 - Lite: alvos de toque de 44px no celular

- Em telas de toque (`pointer: coarse`), os botões de ícone e os tamanhos xs/sm ganham área de toque de 44x44 (`ct-touch`, `src/styles/touch-target.css`) sem mudar o visual. No Lite, o composer (enviar, áudio, ferramentas) tem 44px e o botão principal fica com altura mínima de 44px. Desktop e modo normal não mudam.

## 13/11/2026 - Início do corretor e CRM, parte B: Registrar venda em dois toques

- Em Minha carteira, ao lado de Adicionar contato, **Registrar venda** abre a folha `QuickRegisterSaleSheet` (`src/features/broker-workspace/components/quick-register-sale.tsx`, exportada para a entrada no Início): busca por nome ou telefone e a lista dos leads do próprio corretor em negociação, os mais adiantados no funil primeiro (Em análise, Documentação pendente, Negociação, Cotação enviada, Aguardando retorno, Em atendimento). Novo e Distribuído ficam de fora porque ainda não abrem o registro. Estados de carregamento, vazio e erro com tentar de novo.
- A lista vem da server action `listQuickSaleLeadsAction` (zod estrito, sessão via `getRequiredTenantContext`, mesmo predicado da carteira com `buildLeadScopeWhere` e o corretor como responsável, busca e limite de 30 no servidor). Leitura, sem auditoria.
- Tocar num lead abre `/leads/[id]?registrar-venda=1`. A tela do lead do corretor abre uma vez o mesmo fluxo do botão da seção Etapa atual (assistente ou painel de registro, conforme `feature_broker_sale_registration_v2_enabled`; no fluxo anterior, o Registrar venda de documentação) e limpa o parâmetro com `history.replaceState`. Quando o botão não estaria disponível (não aceito, perdido, já registrado, venda em andamento, documentação em análise ou rejeitada), mostra só um aviso com o motivo. Nenhuma regra de venda, aprovação ou validação mudou.
- Chave `feature_broker_quick_sale_enabled` (global, ligada por padrão), no card Novidades do corretor do Super-admin, que já audita (`broker_news.settings_updated`). Desligada, some o acesso e o parâmetro é ignorado. Sem migration.
- Verificação visual em prévia temporária com dados sintéticos (320, 375 e desktop), removida antes do commit.

## 13/11/2026 - Meu financeiro do corretor no Lite (somente leitura)

- Parte C do plano "Início do corretor e CRM". Rota `/meu-financeiro` no Lite (título "Meu financeiro", volta ao Início): no topo **A receber**, **Recebido no mês** e **Adiantamentos em aberto**, em BRL e com o período; abaixo, comissões por venda (cliente, operadora e plano quando houver, parcela, competência, valor e estado textual Prevista, Conferida, Paga, Cancelada ou Em revisão de estorno), paginadas de 20 em 20, e os últimos 12 repasses conferidos com link para o recibo quando a rota de recibos está liberada ao corretor.
- `getBrokerFinanceSummary(context)` e `getBrokerFinanceDetail` em `src/features/erp/broker-finance.ts`: só a própria pessoa (escopo do ERP da sessão e beneficiário igual ao usuário). Sem fórmula nova: a receber é o saldo em aberto das comissões aprovadas (`openBalanceSql`, o mesmo "A pagar" do ERP); recebido no mês é a liquidação confirmada das comissões com data no mês de São Paulo (pagamentos menos estornos, como `settledCents`); adiantamento em aberto é o saldo compensável (`advanceAvailableSql`, movido sem mudança de `offsets.ts` para `balances.ts`). Sem lançamento aprovado do tipo, o número mostra "Sem dado", nunca zero.
- Acesso igual ao das telas `/financeiro/*` do corretor: ERP e módulo financeiro liberados pela plataforma, ativos para a empresa e o perfil (`requireErpAccess("finance", "erp_view_finance")`) e a rota de Comissões (`ver_comissao_propria`; quem tem cargo precisa da chave `erp-comissoes`, apelido em `routes.ts`). Sem isso a tela explica que o financeiro é liberado pela direção; falha de leitura mostra erro com tentar de novo.
- Auditoria: `erp.broker_finance.viewed` a cada leitura da tela (como `/financeiro`) e `erp.broker_finance.summary_viewed` no máximo uma vez por hora para o cartão.
- `BrokerFinanceSummaryCard` (`src/features/erp/components/broker-finance-summary-card.tsx`), cartão "Meu mês" com os três números e link para `/meu-financeiro`; exportado, ainda fora do Início.
- Chave `feature_broker_lite_finance_enabled` (global, ligada por padrão porque a tela já depende do ERP ligado pela direção), no card Novidades do corretor do Super-admin, auditada. Desligada, a rota volta ao Início e o resumo devolve null. Sem migration.
- Pendências: o ERP não mostra ao corretor repasses ainda não liquidados nem parcelas aguardando aprovação como valor a receber; parcelas sem lançamento conferido aparecem só como previstas. Fórmula de saldo líquido e regra da segunda parcela seguem pendentes (DEC-183/184).

## 13/11/2026 - Modo corretor, etapa 6: Agenda conectada

- `/agenda` do corretor reúne as tarefas abertas atribuídas a ele (retornos, tarefas com prazo e acompanhamentos de renovação) agrupadas em Atrasados, Hoje, Amanhã, Próximos e Sem prazo, pelo dia de São Paulo. Cada linha traz ícone do tipo, título, tipo e nome do lead, horário e estado textual (Atrasado, Urgente).
- Cada item abre o perfil do cliente (`/clientes/[clientId]`) quando o lead já virou cliente e passa pelo escopo da carteira (`buildClientScopeWhere`); senão abre o lead (`/leads/[id]`). Com perfil, a conversa do lead fica a um toque ("Conversa").
- Renovação só aparece como tal quando a tarefa nasceu de um lembrete de renovação (vínculo `customer_renewal_reminders.task_created_id`); nenhum cálculo novo de vencimento. Reuniões e compromissos fora das tarefas do lead não existem como dado e ficaram de fora.
- Plantão em andamento ou de hoje aparece só como atalho para `/plantoes`; a escala continua sendo editada em Plantões. Concluir, Reagendar e Cancelar usam as mesmas actions da Agenda anterior (mesmas checagens e auditoria); nenhuma regra de tarefa, SLA ou permissão mudou.
- Estados de vazio e de falha de leitura (tentar de novo, sem afirmar que a agenda está vazia); entrada discreta das linhas com movimento reduzido respeitado; verificada em 320, 375 e desktop com dados sintéticos.
- Atrás da chave `feature_broker_navigation_reorg_enabled` (Início do corretor reorganizado); desligada, volta a Agenda anterior. Sem migration.

## 13/11/2026 - Modo corretor, etapa 4b: Cliente que já possuo

- DEC-187. Com `feature_broker_prior_clients_enabled` (global, desligada por padrão, auditada no card Novidades do corretor do Super-admin) sobre as chaves da 4a, Adicionar contato ganha **Cliente que já possuo**: nome, telefone, e-mail e observação opcionais e até cinco contratos anteriores (produto, operadora, início de vigência, renovação, situação). O que não for informado fica pendente.
- Modelo: `clients.lead_id` anulável, `clients.source` (`sale`/`prior_portfolio`) com CHECK, `origin_note`, `created_by`; tabela `client_prior_contracts` sem venda, valor ou comissão. Migration `drizzle/0231_broker_prior_clients.sql` (aditiva, não aplicada). O código tolera colunas e tabela ausentes: sem a migration, a opção some.
- Visão Clientes mostra o selo "Carteira anterior"; Precisa de atenção inclui contrato anterior ativo com renovação entre hoje e 30 dias. Perfil próprio do cliente de carteira anterior com dados, contratos, pendências, edição e remoção confirmada.
- Nada gera lead, venda, comissão, conversão ou pontos. Métricas e listas de clientes da gestão, relatórios, busca, assinatura e conversas contam só clientes de venda (`lead_id` preenchido).
- Duplicidade por telefone no escopo do corretor; fora dele, aviso genérico. Auditoria: `client.prior_portfolio.created/updated`, `client_prior_contract.created/updated/removed`, `client.prior_portfolio.duplicate_blocked`.
- Pendente: aplicar a 0231 no banco antes de ligar a chave; próxima ação de cliente sem lead fica para a etapa 6.

## 13/11/2026 - Modo corretor, etapa 4a: Minha carteira

- Com `feature_broker_navigation_reorg_enabled` e `feature_broker_client_wallet_lite_enabled` ligadas, `/clientes` do corretor vira **Minha carteira** (título da página e do header Lite); supervisor e gestor seguem "Clientes". Qualquer chave desligada devolve a carteira anterior.
- Visões com contagem e paginação no servidor: **Em negociação** (leads do corretor nas etapas em atendimento, pelo escopo canônico `buildLeadScopeWhere`, abre `/leads/[id]`), **Clientes** (`clients`, abre `/clientes/[clientId]`), **Precisa de atenção** (a visão existente, com renovações quando há dado, DEC-180) e **Arquivados** (leads perdidos ou arquivados). Busca por nome ou telefone; filtros de situação (por visão) e de origem separados, tudo na URL.
- **Adicionar contato** abre painel com **Novo interessado**: reaproveita o cadastro manual (`criar_lead_manual`, corretor responsável, origem manual), com nome, telefone, e-mail opcional, observação opcional (vira a primeira nota) e o consentimento LGPD que o cadastro exige. Duplicidade respeita a checagem existente: do próprio corretor mostra o contato; de outro, só um aviso genérico. Auditoria `cadastro_minha_carteira` além do "criou" do cadastro.
- "Cliente que já possuo" fica para a etapa 4b ([proposta](ux/phase2/2026-11-13-plano-modo-corretor-etapa4b.md)). Sem migration; distribuição, funil, conversão e pontos inalterados. Verificação visual em prévia temporária com dados sintéticos (320, 375 e desktop), removida antes do commit.

## 13/11/2026 - Modo corretor, etapa 3: Plantões em uma entrada única

- `/plantoes` reúne **Seu plantão atual** (nome, dia e horário, local, modalidade quando conhecida, situação e **Abrir plantão** para `/plantoes/agora`), o **Calendário** com os dias escalados e detalhe ao tocar, e **Minha escala** (próximos plantões por data, cinco datas e "Ver mais").
- Estados: em andamento; sem plantão agora (mostra o próximo); confirmação de presença aberta (o botão leva ao link de presença `?assignment=`); mais de um plantão ao mesmo tempo (escolha por controle segmentado, cada um com `?plantao=`); sem escala (explica e mantém o calendário); falha de carregamento (Tentar de novo, sem afirmar que não há escala). Calendário e escala seguem a chave `BROKER_DUTY_CALENDAR`; desligada, a página mostra só o plantão atual ou o próximo.
- Com `feature_broker_navigation_reorg_enabled` ligada, o assistente Plantão do Início e o Mais levam a `/plantoes` (o Mais mostra Plantões mesmo sem o calendário). Desligada, tudo como antes. Links diretos de confirmação de presença e `/plantoes/agora` inalterados.
- Só apresentação: reaproveita os dados do Início e do calendário (auditoria de visualização do calendário mantida); nenhuma regra de distribuição, presença ou escala mudou. Testes do domínio do cartão, da página e da navegação; prévia visual com dados sintéticos em 320, 375 e desktop.

## 13/11/2026 - Modo corretor, etapa 2: Desempenho e Jornada

- Com a chave `feature_broker_navigation_reorg_enabled` ligada e o Desempenho Lite ativo, `/desempenho` segue a ordem: seleção de período, resultados do período (frase, quatro cartões e vendas por operadora), atendimento e conversão (primeiro contato no prazo, leads que viraram cotação, cotações que viraram venda, funil e frase do período), metas e o bloco Minha jornada dentro da composição.
- Só dados e cálculos que já existiam no Desempenho: o primeiro contato no prazo vem do motor canônico e as taxas são as mesmas da nota do funil. Sem dado no período, a linha mostra "Sem dado" em vez de 0%. Sem meta ativa, aparece um vazio explicativo.
- Ranking, missões e evolução continuam só na Jornada; o Desempenho Lite não tinha placar, então nada foi retirado.
- Chave desligada: Desempenho Lite e resumo do dia antigo ficam como antes. Testes de ordem e composição com a chave ligada e desligada; verificação visual local em 320, 375 e desktop com dados sintéticos (prévia removida). Sem publicação.

## 13/11/2026 - Modo corretor, etapa 1: Início reorganizado

- Início do corretor com o Jack fixo e os acessos numa ordem estável: Meus leads, Minha carteira (nova linha, abre `/clientes`), Plantão, Agenda, Desempenho e Cotação. Dicas de Atendimento e Jornada saem do Início; o que pede atenção segue marcado em cada linha e no flutuante Agora.
- Jornada passa a abrir pelo Desempenho (cartão com anel de nível, pontos da semana e missões abertas); a seta da Jornada volta para o Desempenho.
- Menu Mais: Minha carteira, Plantões, Agenda, Desempenho, Cotação, Mural da gestão, Notificações e Configurações (sai Minha jornada).
- A faixa fixa "Seu WhatsApp não está conectado" já saiu no refinamento do Lite; a conexão fica no indicador do topo do Início e em Configurações.
- Novo passo "Minha carteira" no tour (aparece só com a linha no Início; áudio pendente).
- Chave do Super-admin `feature_broker_navigation_reorg_enabled` (Novidades do corretor), ligada por padrão e auditada; desligada, volta o Início anterior. Etapas seguintes do plano: Desempenho completo, Plantões, Carteira, Perfil, Agenda e validação.

## 13/11/2026 - Refinamento local do Lite: conversa e Agora sob demanda

- Conversa ocupa a área principal; o olho ao lado do nome abre os dados, etapa, chegada e próximo passo. WhatsApp/Ligar/Etapa viram ícones no topo com área de toque uniforme; fontes atuais preservadas.
- Bloco Agora passa ao botão flutuante com contagem real e painel compartilhado, reversível no Super-admin; retirados faixa global de conexão e Cotações da ficha do corretor. Ícone de conexão, cotador próprio e dados salvos preservados.
- Botões primários usam o tema; densidade dos campos do painel de dados é compacta. Host fecha Dados do cliente antes de outro fluxo e devolve foco ao olho. Registro de venda fica com Claude, sem edição direta nesta entrega.
- Implementação e capturas locais, com verificações e limitações: [registro do refinamento](implementations/active/2026-11-13-agora-flutuante-lite.md). Sem publicação.

## 13/11/2026 - Proposta da Home do corretor rejeitada e retirada

- Vinicios rejeitou o resultado visual por considerá-lo confuso e determinou preservar o estilo e a metodologia atuais do Lite.
- Integração do dashboard, prévia alternativa e entrada administrativa retiradas. Nenhuma ativação ou publicação em produção. A composição e os testes abaixo são histórico da proposta, não aceite visual.

### Histórico da proposta local

- Home Lite apresenta um próximo passo principal, prazo de oferta, pendências secundárias, números do dia e ferramentas agrupadas conforme as capacidades existentes.
- Aceite reutiliza a operação canônica, impede duplo envio e oferece recuperação de falha. Piloto por empresa e corretores ativos explícitos, desligado por padrão, configurável pelo Super-admin com configuração e auditoria na mesma transação.
- Capturas reais locais com dados fictícios e validações: [registro do lote](implementations/active/2026-11-13-broker-home-phase2.md). Publicação e QA autenticado não realizados; UX-M1.10 permanece pendente.

## 12/11/2026 - ERP operacional: financeiro completo, indicações, incentivos, BI e TV

- Comissões do cronograma da venda entram no ERP para conferência (previsto, conferido e pago ao corretor lado a lado); telas antigas deixam de marcar como paga uma parcela controlada pelo ERP.
- Repasses com aprovação e conferência por pessoas diferentes e recibo versionado (`RP-AAAA-NNNNNN`); recebíveis, despesas, conciliação e importação financeira por planilha.
- Indicações (`/indicacoes`) com deduplicação por telefone, campanhas de incentivo (`/campanhas-incentivo`) com apuração reproduzível, relatórios de produção, operadoras, crescimento e diário, metas, Modo TV (`/tv`) e assistente respondendo indicadores pelo catálogo de métricas.
- Tudo desligado por padrão, por empresa e por módulo; migration 0230 (aditiva) ainda não aplicada. Registro: [execução do ERP](implementations/active/2026-11-12-erp-operacional-execucao.md), DEC-185.

## 12/11/2026 - Planejamento do ERP operacional e reservas de rotas

- Inventário das 17 famílias da LP New Master BI, comparação com a base real, matriz de cargos/ações/escopos e plano de 15 pacotes em M0 a M8, em `docs/product/erp-operacional/`.
- Reservas de rotas do ERP identificadas pelo resolvedor canônico e bloqueadas enquanto planejadas. Não aparecem como concessões no editor de cargos nem como navegação operacional; nenhuma atribuição de pessoa é executada.
- Escopo operacional aprovado e fatos financeiros separados; regra de segunda parcela, fórmulas, alçadas e novas permissões financeiras permanecem pendentes. Cotador interno pausado no desenvolvimento, sem desligar o publicado. Estado dos módulos: planejados. DEC-183 e registro `docs/implementations/active/2026-11-12-erp-operacional-foundation.md`.

## 12/11/2026 - Venda Automatizada (piloto)

- Nova área Comercial › Venda Automatizada: o diretor escolhe um lead quente por vez e a assistente virtual da corretora conduz a venda pelo WhatsApp: confirma os dados, cota com o catálogo real, manda 2 ou 3 opções com PDF personalizado e imagem por plano, recomenda uma, trata objeções, busca a opção mais em conta, pede o fechamento e a lista de documentos.
- Nunca passa o lead a um corretor sozinha: chama só o gestor que escolheu a negociação, que devolve ao agente, assume ou entrega a um corretor que ele escolhe. Simulação e Copiloto (aprovar, editar e enviar); Autopiloto atrás de flag própria.
- Preço só do retrato da cotação, guardrails de promoção, rede, promessa e saúde, parada imediata em opt-out, pedido de pessoa, irritação ou Procon. Transcrição de áudio liberada na negociação, follow-up em 45 min, 20 h, D+2 e D+5, job no Coolify.
- Cotação também por link de uma página pública do sistema (sem login, válida até a validade da cotação, com o PDF para baixar e o botão para responder no WhatsApp); funciona pelo WAHA e o gestor vê quando o cliente abriu.
- Cota todos os tipos do catálogo: PF, adesão (acha a entidade pela sigla, nome ou profissão), PME (tipo e tempo de CNPJ) e odonto; conferência de documento deixa de bloquear o Autopiloto.
- Desligada por empresa até o Super-admin ligar; migration 0228 ainda não aplicada. Registro: [Venda Automatizada](implementations/active/2026-11-12-venda-automatizada.md), DEC-182.

## 11/11/2026 - Cotador real na conversa guiada do Lite

- `/cotacao` volta a ser a conversa da Cotação (mascote, uma pergunta por vez, opções A..G ou resposta digitada), agora sobre o catálogo real do piloto: tipo (saúde ou odonto), público, município, idades, entidade (adesão), tipo e tempo de empresa (PME), acomodação e coparticipação, com "Tanto faz" e a contagem de planos em cada opção.
- Progresso em trilha de lição no composer; o mascote procura entre os planos da modalidade; resultado com funil animado (catálogo, modalidade, perfil), números que sobem, pódio dos 3 mais em conta com selo "Menor preço", valor por vida e pontos para conferir.
- Depois do resultado: ver mais 3, comparar até 3 (botão no topo e painel lado a lado), só uma operadora, teto por mês, tirar filtros e refazer. Condições e rede abrem num painel Lite; PDF continua bloqueado até a revisão comercial, com comemoração quando liberado. A busca em formulário fica em `?completo=1`.
- Kit de chat: bloco `custom`, mascote trabalhando com frase também em respostas locais e digitadas, perguntas deixadas para trás fecham (`closePassedQuestions`) e trilha de progresso por etapa. Preview dev: `/dev/cotador`.

## 11/11/2026 - Venda fechada para a direção no WhatsApp

- Lead que vira Convertido (pela IA ou por uma pessoa: mudança de etapa, Registrar venda ou proposta convertida) gera o aviso "Venda fechada para a direção" no WhatsApp da empresa, com cliente, negócio, corretor, dias no fechamento, como a venda foi confirmada (sinais e trecho da IA, ou quem registrou) e o que falta no CRM.
- Novo aviso em Avisos da equipe: crítico, ligado por padrão, números próprios com fallback para os do Fechamento para a direção. Uma vez por lead e número; falha de envio não afeta a conversão (DEC-179).
- Registrar venda depois de a venda já ter sido avisada (ex.: IA converteu antes) manda só a mensagem curta "Venda registrada no CRM" com valor e plano registrados, uma vez por lead e número. A venda pelo aviso de fechamento (726d1893) saiu: fica só este modelo.

## 11/11/2026 - Cotador real exclusivo do corretor Vinicios

- Catálogo privado de 4.922 planos, cálculo real por idade no servidor e seis modalidades. Condições e rede completas com busca, filtros e comparação de até três alternativas.
- Restrição por usuário, tenant e papel, controle reversível no Super-admin e revisão comercial auditada. Pendências bloqueiam PDF final; produtos prontos são recalculados e preservam snapshot privado. Nenhum produto foi homologado automaticamente.
- Formulário operacional único substitui demonstrações na rota. O plano amplo ainda tem etapas pendentes de integração ao lead, chat e regras comerciais não interpretadas.
- Validação: 5.292 totais sem divergência, 27 testes específicos e QA desktop/celular aprovado. Registro: [cotador real](implementations/active/2026-11-11-cotador-corretor-catalogo-real.md), DEC-178/BR-098.

## 10/11/2026 - Backfill e evidência de venda

- Evidências de pagamento validadas permanecem no contexto da próxima análise, mesmo fora da janela de mensagens recentes.
- A entrevista médica ou videochamada concluída passa a ser prova forte de venda; perguntas, tentativas, negativas e futuro continuam sem efeito.
- Novo backfill em dry-run por padrão reúne mensagens recentes e provas históricas; conversão explícita usa o fluxo canônico. Diretor e gestor da unidade podem recuperar o aviso à direção, com idempotência por lead/telefone e auditoria.
- Nenhum backfill foi aplicado. Registro: [backfill seguro e evidência de venda](implementations/active/2026-11-10-venda-detection-backfill.md).

## 10/11/2026 - Prioridade por tipo de plantão (parcial: modo sombra)

- Peso leve por tipo de plantão (ex.: Premium 1,15) na carga do ranking, só para leads quentes e mornos, com teto de fatia, guarda de expiração e nivelamento por horas cumpridas; uma função pura compartilhada por ranking, escolha sob trava e prévia da fila (DEC-172).
- Modo sombra registra a escolha ponderada no `offer_sent` sem mudar a distribuição; modo on usa o peso. Flag global `feature_plantao_priority_enabled` e setting `plantao_priority_<tenant>` (padrão off); seção "Prioridade por tipo de plantão" só para o Diretor, com auditoria.
- Scripts: `scripts/set-plantao-priority-setting.ts` (dry-run/--apply) e `scripts/plantao-priority-shadow-report.ts` (somente leitura). Nada foi gravado em produção. Falta: rodar o modo sombra e decidir o modo on; o adaptativo espera vendas registradas.

## 10/11/2026 - Resultado diário do plantão

- Prévia e envio manual para Diretor, envio automático às 19h de São Paulo para o grupo WAHA Fechamento Plantão Geral, com escopo por tenant, chave manual por tentativa e reserva diária exclusiva do cron.
- Métricas usam a primeira fila enfileirada, origem do formulário/WhatsApp e ofertas aceitas. A conferência somente leitura de 09/11 bateu com todos os valores esperados.
- A flag global do Super-admin e o setting do tenant controlam o recurso. O script de ativação não foi executado.
- Registro: [resultado do plantão automático](implementations/completed/2026-11-10-resultado-plantao-automatico.md).

## 06/11/2026 - Relatórios, alertas e cartões de pós-venda

- A página Equipe > Pós-venda agrega métricas por corretor e período, mostra alertas abertos e permite tratá-los com auditoria. A ficha do lead e o perfil do corretor mostram respostas e avaliação sob a flag de pós-venda.
- A lista de leads permite abrir a campanha manual existente com até 300 leads selecionados, mantendo prévia e escopo no servidor.
- Migration `0221_post_sale_alerts.sql` criada para o estado de tratamento de alertas e não executada.
- Registro e evidências: [plano da régua de pós-venda](implementations/active/2026-11-06-pos-venda-regua-automatica.md) e [validação da Fase 3](../reports/agent/verification/2026-11-06-pos-venda-fase3.md).

## 06/11/2026 - Conversa e campanha manual de pós-venda

- Respostas do cliente são roteadas para a pesquisa ativa no mesmo canal antes da qualificação. A conversa usa o interpretador sensível com fallback por palavras-chave, registra respostas no survey e na linha do tempo, bloqueia opt-out de forma durável e envia um lembrete único após 24 horas úteis.
- Diretor e gestor de unidade podem criar campanhas manuais por corretor, fila ou período, conferir exclusões e exemplos e acompanhar respostas recentes na área Equipe Lite. Meta usa o template aprovado; WAHA usa o texto inicial editável.
- Schema preparado para campanhas automáticas futuras; SQL `0218_post_sale_manual_conversation.sql` não executado.
- Registro e validações: [plano da régua de pós-venda](implementations/active/2026-11-06-pos-venda-regua-automatica.md) e [evidências da Fase 2](../reports/agent/verification/2026-11-06-pos-venda-fase2.md).

## 05/11/2026 - Exportação da carteira atual do corretor

- Diretor e gestor com capacidade efetiva podem baixar os leads atualmente atribuídos ao corretor em CSV para Excel pt-BR, com filtros de unidade/tenant, convertidos e perdidos incluídos por padrão e processamento em lotes sem teto artificial.
- A exportação audita `report.generated`; a tela informa estado e quantidade, e permite excluir convertidos/perdidos.
- Implementação e validações: [exportação de leads do corretor](implementations/completed/2026-11-05-exportar-leads-corretor.md).

## 05/11/2026 - Recuperação da qualificação por IA no WhatsApp

- O gateway abre cooldown de 10 minutos para provedor com HTTP 401/402 sem gastar tentativa; a qualificação tenta Haiku 5.5 novamente em saída JSON inválida/timeout, depois usa OpenAI direto e provedores pagos do OpenRouter.
- O cooldown distingue provedor pago/gratuito (um 402 de OpenRouter pago não interrompe modelos `:free`); interpreter tem deadline total de 12 s, e o turno fica limitado a 50 mensagens/12.000 caracteres.
- Haiku 5.5 usa Messages API com pensamento desativado, schema JSON estruturado e limite de 1.000 tokens, evitando que pensamento adaptativo consuma a saída visível.
- Uma chamada real única com texto sintético e schema do interpretador foi aceita pelo Messages API: HTTP 200, JSON válido.
- A retomada reconstrói todo o turno inbound após a última resposta da IA, incluindo mensagens sem `conversationId`; lista de idades em resposta à pergunta de vidas atualiza quantidade e média empresarial.
- Teste sintético: 53, 51, 16 e 14 anos resultam em 4 vidas e média arredondada de 34 anos, sem dados reais do cliente.
- Registro e validações: [fallback contextual da qualificação por IA](implementations/active/2026-09-16-ai-contextual-qualification-fallback.md).

## 04/11/2026 - Disparo manual do aviso de fechamento

- A Direção pode enviar o aviso de parabéns ao corretor responsável quando um lead já está em fechamento e não existe envio registrado.
- A ação respeita configuração, capacidade e escopo do tenant, pede confirmação, impede duplicidade por lead/corretor e audita o resultado.
- Registro: [DEC-167](decision-log.md) e [recuperação do aviso de fechamento](implementations/active/2026-11-04-aviso-fechamento-manual.md).

## 03/11/2026 - Extensão v2, servidor E2/E3

- Contexto comercial ampliado em allowlist estrita, com histórico só de tipo/data e contato mascarado antes do aceite.
- Listagem de ofertas próprias e aceite/recusa pelo serviço canônico, com permissão, limite, auditoria e resposta idempotente por oferta. Contato completo só para vencedor confirmado; fora do plantão é aviso.
- Correção canônica aprovada: recusa vencida não consome pulo, e oferta já resolvida não informa sucesso falso. Interface de ofertas ainda pendente.
- Registro: [E3 e servidor E2](implementations/active/2026-11-03-extensao-whatsapp-v2-e3-servidor.md).

## 03/11/2026 - Extensão v2, piloto, download e aceite no plantão

- DEC-166: acesso fechado por allowlist global de usuários, editável e auditada pelo Super-admin; UI, páginas e ações verificam o mesmo gate.
- O CRM oferece ZIP com versão do manifest e instruções de instalação manual/atualização por versão.
- Oferta vinculada a plantão só aceita dentro da escala efetiva exata. Fora dela não há efeitos; listagem mantém apenas o aviso. Oferta sem plantão e retry já aceito preservam a regra anterior.
- Registro: [Extensão v2](implementations/active/2026-11-03-extensao-whatsapp-v2.md), [servidor E3](implementations/active/2026-11-03-extensao-whatsapp-v2-e3-servidor.md).

## 03/11/2026 - Extensão v2, E0a: segurança do gateway

- Gate único de conta, tenant, unidade, flags e permissão nas rotas; limites isolados e resposta uniforme contra enumeração.
- Sessões com ociosidade de 7 dias, teto de 30, rotação explícita e revogação nas alterações de equipe; auditoria e payload fechado.
- Código opcionalmente vinculado à extensão e ao dispositivo, mantendo o plano B manual por decisão do Maestro.
- Implementação aguardando revisão; SQL 0216 entregue para aplicação manual, sem execução pelo agente.
- Registro e validações: [E0a](implementations/active/2026-11-03-extensao-whatsapp-v2-e0a.md).

## 29/10/2026 - Retorno seguro para oferta de lead expirada

- O link do template `new_lead_broker` continua abrindo `/lead/<id>` e, depois,
  `/leads/<id>`. Quando o corretor não é o responsável atual e a oferta mais recente
  dele expirou sem aceite, a página mostra um aviso sem dados do cliente.
- A contagem regressiva vai de 10 a 0 e permite voltar imediatamente para `/minha-fila`.
  Status `REPLACED` fica fora porque não informa se a causa foi atraso.
- Implementação e validações: `docs/implementations/completed/2026-10-29-lead-offer-expired-landing.md`.

## 28/10/2026 - Ilustrações contextuais no Diretor e Corretor

- Sete assets 3D da Âncora aplicados no início, plantões, filas, atendimento, clientes, cotação e documentos, com arquivos WebP pequenos e transparência. Textos, ações, dados e permissões preservados.
- Componente compartilhado decorativo, fallback por falha e controle editável/auditado no Super-admin. Exposição visual restrita no servidor ao Diretor Lite e Corretor Lite.
- Plano, mapa de aplicação e evidências: `docs/implementations/active/2026-10-28-contextual-illustrations.md`.

## 28/10/2026 - Aba Distribuídos e responsável na central de conversas

- Adicionada a aba Distribuídos para Diretor e Gestor com unidade. O servidor filtra leads com corretor responsável, aplica o escopo existente e conta somente as conversas exibidas.
- A lista e a conversa aberta mostram o nome do corretor em texto secundário. Leads sem nome de corretor e contatos sem lead não recebem um rótulo de atribuição.
- Registro e validações: `docs/implementations/completed/2026-10-28-conversas-distribuidos.md`.

## 28/10/2026 - Altura total para a central de conversas

- A conversa aberta agora ocupa a altura disponivel entre o cabecalho e o fim da tela. Historico e lista mantem rolagem propria, e o campo de mensagem permanece no rodape do painel.
- Abas e filtros ficaram em uma linha rolavel no topo da lista. O composer do visual Lite cresce com o texto ate cinco linhas; Enter envia e Shift+Enter cria uma linha.
- O HTML da rota quando a chave Lite esta desligada permanece coberto pelo snapshot legado. Sem mudancas em permissoes, filtros, PDF ou links de WhatsApp.
- Registro e validacoes: `docs/implementations/completed/2026-10-28-conversas-layout.md`.

## 27/10/2026 - Contagem correta dos frios recuperados

- Corrigida a negação duplicada do filtro de Status do WhatsApp no contador. Respostas reais voltam a contar; Status continuam excluídos. Janela, deduplicação, auditoria de qualificação e escopo por papel permanecem.
- Teste da consulta real com dados sintéticos em CTEs somente leitura, cobrindo empresa, unidade, respostas inválidas e duplicações.
- Registro e validações: `docs/implementations/active/2026-10-27-cold-recovery-count.md`.

## 27/10/2026 - Lembrete de plantão 24 h antes

- O job existente de distribuição enfileira lembretes de ocorrência do dia seguinte entre 24 h e 2 h antes do início, respeitando a escala semanal e a mensal publicada. Escalados pausados, inválidos e convidados sem conta ficam de fora.
- Texto livre configurável em Mensagens; envio exclusivo pelo WAHA corporativo, inclusive no fim de semana. Sem telefone ou WAHA, o outbox guarda o motivo e não usa Meta como contingência.
- Controle por empresa `feature_duty_reminder_24h_<tenantId>`, desligado por padrão e auditado pelo Super-admin. Resumo na faixa da aba Distribuição.
- Plano, decisão e validações: `docs/implementations/active/2026-10-27-lembrete-plantao-24h.md`.

## 27/10/2026 - Nivelamento de distribuição isolado por plantão

- A prioridade por menor número de indicações considera atribuições, tentativas e ofertas distintas do plantão usado na escolha; fila sem plantão considera somente registros sem `duty_schedule_id`. `CANCELLED` continua fora da contagem.
- A regra se aplica à pré-leitura, à nova contagem sob a trava e à simulação, sem alterar tier, unidade ou trava não bloqueante.
- DEC-154. Implementação e validações: `docs/implementations/completed/2026-10-27-nivelamento-por-plantao.md`.

## 27/10/2026 - Corretor exclusivamente no Lite

- O papel broker usa Lite antes de ler cookies ou preferências antigas. A tentativa de ativar NORMAL é negada no servidor e auditada; a alternância sai do menu legado.
- Inclui contexto implícito, Ver como corretor e fallback seguro sem identidade. Demais papéis preservam seus controles.
- DEC-157. Registro e validações: `docs/implementations/active/2026-10-27-broker-lite-only.md`.

## 27/10/2026 - Status vivos: faixa "Agora na operação" (ondas 0 e 1, parcial)

- Peça Lite única (`src/components/lite/status/`): `LiteLiveStatus` (rótulo, número, próximo evento com contagem, barra da janela, frase e ação), `LiteLiveStatusStrip` e `LiteLiveSeal`. Um relógio de 1 s por página (`useSyncExternalStore`, pausa com a aba oculta); o primeiro render mostra a hora absoluta em São Paulo e o cliente troca para a contagem. Ao chegar a zero: pulso único e troca do texto. Movimento reduzido respeitado. O `BrokerLiveStatus` do plantão passa a usar o mesmo relógio.
- Camada de dados (`src/features/live-status/`): 8 status (frios e próxima requalificação, fila Leads Frios às 9 h, qualificação pela IA, aguardando corretor com motivo, ofertas aguardando aceite, sem primeiro contato, plantão confirmados e tolerância, fila do WhatsApp) e o selo do motor de distribuição. Escopo por papel igual ao das telas (NOC), uma consulta agregada por status, cache de 15 a 60 s compartilhado por escopo, orçamento de 2,5 s. `GET /api/live-status`.
- Heartbeat das rotinas: cada rota agendada grava `heartbeat:<tarefa>` em `system_settings` (sem migration); "última rodada" e robô parado vêm daí.
- Faixa no `/dashboard` de todos os papéis e no `/leads/distribuicao`, atrás de `feature_live_status_strip_<tenantId>` (desligada por padrão; liga e desliga auditado no Super-admin). Atualiza sem recarregar: a cada 60 s com a aba visível, 20 s depois de uma contagem chegar a zero e com o sinal do tempo real.
- Plano: `docs/implementations/active/2026-10-27-status-vivos.md`. Parcial: sem `revalidateTag` nas ações (o cache curto cobre), alerta de silêncio da Meta fica para a onda 3, sem página no catálogo do kit e sem `EXPLAIN` com dados de produção.

## 27/10/2026 - Correção isolada dos templates de qualificação

- FIRST_CONTACT passa a exigir Utility aprovado na WABA ativa, inclusive nomes explícitos. Configuração antiga de Marketing usa o primeiro contato Utility existente; ausência ou reclassificação bloqueia envio sem fallback estático.
- Requalificação manual/automática e reativação reutilizam anc_t1_lembrete; seleção automática ignora Marketing. Preservada mensagem livre configurada dentro da janela de atendimento.
- Escopo aprovado: DEC-155. Plano e validações: `docs/implementations/active/2026-10-27-utility-first-contact.md`.

## 26/10/2026 - Bot de qualificação humanizado: horário do corretor e handoffs (F3 e F4)

- Horário do corretor (`src/features/qualification-engine/broker-window.ts`): segunda a sábado, das 9h às 19h, com feriados nacionais fixos e Sexta-feira Santa como dias sem atendimento. Carnaval e Corpus Christi são dias normais (confirmado pelo Vinicios).
- Fora do horário, o texto diz quando o corretor volta: "amanhã, a partir das 9h", "hoje, a partir das 9h" ou "no próximo dia útil, a partir das 9h".
- O texto do tenant vence: fora do horário, só o padrão é trocado pelo texto noturno; texto do tenant sem horário recebe a frase de retorno no fim, e a extensão do encerramento (convite de parentesco) é preservada.
- Handoffs, encerramento, pós-encerramento e respostas rápidas com texto novo, sem promessa de não repetir os dados quando não há resumo. Textos antigos entram em `RETIRED_*`.
- Objeção (instrução do modelo acolhe antes de perguntar), fallbacks e legado sem "Perfeito" nem "chamado(a)"; emoji removido do fallback de primeiro contato.
- Plano: `docs/implementations/active/2026-10-26-humanizacao-bot-qualificacao.md`. Parcial: templates Meta (F5), medição (F6) e priceConcernLine/perguntas (branch `feat/humanizacao-bot-perguntas`, do Cinzel) ficam para a integração.

## 26/10/2026 - Um pool de banco por processo (fim das quedas por EMAXCONNSESSION)

- O módulo do banco entrava em mais de um bundle e cada cópia abria o próprio pool: um container chegou a 18 conexões no pooler de sessão (limite de 30), e o deploy com dois containers derrubava todas as rotas.
- Pools e escopo de jobs passam a ser um por processo (`globalThis`), no máximo 4 + 3 conexões por container.
- Registro: `docs/implementations/completed/2026-10-26-db-pool-por-processo.md`.
## 26/10/2026 - Visão da operação do Diretor no estilo do Desempenho Lite

- A aba "Visão da operação" do `/dashboard` (Diretor Lite) troca a tabela por cartões com ícone (entraram, qualificados, em qualificação, frios), anel da taxa de qualificação, funil (entraram, qualificados, quentes) com requalificação, uma frase por regra fixa, leads por fila com barra, plantões agora e WhatsApp dos corretores.
- Mesmos dados de `getEssentialDashboard`, sem dados de venda; período, unidade e abas continuam no cabeçalho. Entrada só com opacidade e respeita o movimento reduzido do sistema e do site.
- Componente: `src/features/dashboard/components/director-lite/operation-view.tsx`.
## 26/10/2026 - Desempenho Lite do corretor

- `/desempenho` ganha período (Hoje, 7 e 30 dias em `?periodo=`), quatro números com ícone e variação (leads, cotações, vendas e receita), anel da meta com quanto falta por dia útil, funil pessoal, uma frase de insight por regra fixa e vendas por operadora.
- Dados só do próprio corretor pelo novo escopo `broker` do motor canônico, para bater com o `/gestao`; janela Hoje e receita (`financial.gross_revenue`) entram no motor. Sem ranking nem comparação com a equipe (DEC-150).
- Atrás de `feature_broker_performance_lite_enabled` no Super-admin; desligada, volta o resumo do dia. Leitura auditada.
- Implementação: `docs/implementations/active/2026-10-26-desempenho-lite-corretor.md`.
## 25/10/2026 - Pele Arc preparada para Conversas do Diretor

- A central reaproveita as mesmas consultas, permissoes e acoes; o modo desligado preserva o HTML legado por snapshot.
- A pele usa tokens Arc para lista, conversa e perfil, com uma coluna no celular e tablet compacto, duas em 1024px e tres a partir de 1280px.
- A previsualizacao real usa AppShell e fixtures para Diretor e Super-admin. O gate `useDirectorLitePage` libera `/conversas`; broker e dashboard continuam opt-out.
- Evidencia, checklist Arc e medidas: `docs/implementations/active/2026-10-25-diretor-lite-conversas.md`.
## 24/10/2026 - Correcoes de revisao da moldura F2 do Diretor Lite

- Seletores do chrome alcancam portais e estados em que o elemento raiz tambem recebe `arc-venancor`; o dialogo de atalhos preserva as classes Arc.
- O shell memoiza os dados do perfil e sincroniza o perfil apenas no escopo Diretor.
- Sidebar, paleta e `/api/search` compartilham regras de visibilidade por papel e permissao. A paleta mostra carregamento durante o debounce.
- Implementacao e validacao: `docs/implementations/completed/2026-10-25-diretor-lite-f2b.md`.
## 01/10/2026 - Central de qualidade e origem dos leads

- Nova aba “Qualidade dos leads” em `/dashboard`, com períodos de 7/14/30/90 dias e
  recortes de temperatura, conversão/atribuição atual, campanha, anúncio, fila,
  corretor, perfil, cidade, faixa etária e horários de Brasília.
- Segmentos podem ser abertos em drill-down auditado; dados de contato não são
  carregados e categorias com menos de três leads são suprimidas. Atribuição de Meta
  só é exibida quando sustentada pelos IDs persistidos; investimento e CPL/CPA não
  são estimados sem dados reais de gasto.
- Respeita tenant, unidade, equipe e carteira conforme o escopo efetivo do usuário;
  ativação segue o controle global já disponível ao Super-admin. `/relatorios` mantém
  compatibilidade e direciona para a central quando não há aba antiga explícita.
- Implementação: `docs/implementations/completed/2026-10-01-lead-quality-center.md`.

## 30/09/2026 - Plantões no Corretor Lite

- Nova área `/plantoes` no menu do corretor, com calendário mensal que marca os dias
  escalados e agenda que acompanha a data selecionada; em telas largas, calendário e
  agenda ficam lado a lado, e em telas compactas seguem em coluna.
- A agenda reúne regras semanais ativas e atribuições de escalas mensais publicadas,
  preservando a substituição de uma regra semanal quando a escala daquele plantão e
  data foi publicada. O corretor vê somente os próprios horários e consulta detalhes
  em Sheet, sem alterar a escala.
- Ativação global e horizonte de 1, 3, 6 ou 12 meses ficam configuráveis pelo
  Super-admin; controles e consultas são auditados. A interação respeita movimento
  reduzido e utiliza componentes compartilhados.
- Implementação: `docs/implementations/completed/2026-09-30-broker-lite-duty-calendar.md`.

## 24/09/2026 - Sincronização em tempo real da carteira e "Marcar em atendimento" do diretor

- Oferta criada, aceite (WhatsApp ou CRM), recusa, expiração, atribuição direta e início
  de atendimento agora sinalizam, após o commit, os corretores afetados (novo e anterior)
  e a gestão da unidade; as telas (Lite e `/leads`) se atualizam sem F5.
- Redes de segurança no cliente: refresh ao reconectar o canal, ao voltar à aba após 15 s
  oculta e ao voltar a ficar online; com canal indisponível ou realtime desligado, a tela
  visível se reconcilia a cada 20 s.
- O drawer de `/leads` passa a refletir o lead atualizado do servidor em vez de uma cópia.
- Diretor pode marcar um lead atribuído e ainda "Distribuído" como "Em atendimento" na
  página e no drawer do lead. Usa a mesma transação do "Iniciar atendimento" (confirma a
  oferta e bloqueia redistribuição); auditoria registra o diretor e o corretor é avisado.

## 24/09/2026 - "Aceitar lead" no CRM Lite registra o aceite

- O botão "ACEITAR LEAD" da lista e do dashboard Lite era apenas um link para o lead e
  não registrava aceite; agora usa o mesmo aceite atômico do botão do WhatsApp antes de
  abrir o lead, confirmando a titularidade e bloqueando qualquer redistribuição automática.
- Oferta expirada ou assumida por outro corretor mostra erro e atualiza a lista; clique
  repetido em lead já aceito apenas abre o lead.

## 24/09/2026 - Oferta aceita não é mais redistribuída pelo SLA

- A varredura de SLA de primeiro contato redistribuía leads com oferta aceita pelo
  WhatsApp quando o corretor ainda não havia iniciado o atendimento, pois o aceite deixa
  o lead em `distributed` sem `firstContactAt`. Isso gerava ciclos aceite → redistribuição.
- Oferta aceita (`whatsapp_offer_accepted`) agora é titularidade confirmada: o guard de
  rotação bloqueia a troca mesmo com exclusão do owner, e o SLA só alerta corretor e gestão.
- O aviso ao corretor que já aceitou não ameaça mais redistribuição.

## 24/09/2026 - Aceite e recusa no histórico de atribuição do lead

- O histórico do drawer mostra o aceite com o nome do corretor e o horário persistido.
- Quando o corretor inicia o primeiro contato enquanto a oferta ainda aparece pendente,
  o histórico reconhece a aceitação pelo início real do atendimento, sem esperar o job
  de expiração.
- Recusa explícita e prazo expirado aparecem como resultados diferentes; ofertas perdidas
  para outro corretor não são rotuladas como recusa.
- A leitura continua limitada ao tenant e ao escopo autorizado do lead; a distribuição
  e seus prazos não foram alterados pela consulta do histórico.
- Correção complementar: iniciar atendimento agora confirma a oferta e encerra a tentativa
  de distribuição atomicamente; o worker não re-semeia nem rotaciona um lead com contato
  iniciado. A primeira mensagem de saída detectada na conexão WAHA também registra o início.
- Implementação: `docs/implementations/completed/2026-09-24-lead-assignment-acceptance-history.md`.

## 22/09/2026 - Tipo de CNPJ capturado da Meta

- A normalização de Meta Lead Ads agora identifica a resposta `Tipo de CNPJ`, sem
  confundi-la com a classificação comercial PF/PME.
- O dado é persistido nos metadados de origem Meta do lead; quando a entrada
  corresponde a lead existente pelo telefone, os metadados são mesclados sem perda.
- Os detalhes do lead mostram o campo somente quando ele veio da integração Meta.
- Implementação: `docs/implementations/active/2026-09-22-meta-cnpj-type.md`.

---

## 03/08/2026 - Seletor de período 7/14/30/90 nas rotas de dados

- Seletor de período persistido em `?period=N` (ToggleGroup pills) nas rotas do
  núcleo: `/dashboard`, `/gestor`, `/noc`, `/vendas`, `/leads`, `/clientes`,
  `/relatorios`, `/metas`, `/unidades/[branchId]` e `/financeiro`.
- Janelas agregadas fixas (all-time, 7d, 30d, 6 meses, mês atual) uniformizadas
  em um único controle por rota; janelas operacionais (hoje/ontem, SLA, horário,
  health) permanecem fixas.
- `/leads`: o seletor filtra a lista e o contador (`createdAt >= periodStart`).
- `/financeiro`: opção extra `all` (total geral) além de 7/14/30/90; resumo,
  comissões, vendas e tendência seguem o período (série diária N dias; mensal de
  6 meses apenas com `all`).
- NOC: KPIs de conversão e ticket médio comparam período atual vs período
  anterior (rolling), em vez de mês atual vs mês anterior.
- Helpers compartilhados em `src/shared/period.ts` (`parsePeriod`, `periodStart`,
  `periodDaysAgoSql`, `fillTrendDays`) e séries diárias em `src/shared/trends.ts`
  (`dailyCounts`, `dailySums`).

## 03/08/2026 - Área "Meu perfil" para todos os usuários

- Nova rota `/perfil` acessível a qualquer papel autenticado, com abas de visão
  geral, segurança, sessões ativas e registro de atividades.
- Edição do nome e da foto de perfil (upload de imagem com validação de formato
  e tamanho, suporte a remoção) com auditoria das alterações.
- Resumo dos dados pessoais (nome profissional, telefone, CPF, código interno) a
  partir do `broker_profiles`, quando aplicável.
- Alteração de senha com validação e revogação das demais sessões; atalho para
  gestão de 2FA e passkeys já existentes em `/settings?tab=seguranca`.
- Listagem e revogação de sessões ativas pelo próprio usuário, sem expor tokens
  ao cliente; encerramento em massa das demais sessões.
- Histórico das últimas atividades da conta a partir da auditoria, com rótulos
  amigáveis para as ações mais comuns.
- Controle global pelo Super-admin (`feature_user_profile_enabled`): desativar
  bloqueia a rota e remove os atalhos de menu sem apagar histórico nem auditoria.
- Atalhos de "Meu perfil" adicionados ao menu do usuário e à navegação do
  corretor, condicionados à flag global.

## 27/07/2026 - Continuidade da qualificação do agente

- O extrator passou a reconhecer respostas naturais como `Pessoa física` e
  `Pessoa jurídica` como tipo de plano.
- O fallback de guardrail agora entende o formato atual e o legado da memória
  e avança para o próximo campo, evitando reiniciar com mensagens genéricas.
- Cobertura regressiva adicionada para o fluxo de resposta curta e recuperação
  após pergunta repetida.

## 27/07/2026 - Respostas naturais e transferência humana

- Respostas de cidade sem preposição e listas de idades familiares agora são
  normalizadas a partir da pergunta pendente, sem repetir a etapa.
- Solicitações explícitas como “Atendente” e “Falar com atendente” acionam
  transferência determinística, mesmo se o modelo retornar JSON incorreto.

## 27/07/2026 - Status de qualificação no lead

- Leads passaram a persistir `qualification_status` (`pending`, `qualified`,
  `hot`, `warm`, `cold`) ao concluir o ciclo de seis perguntas.
- A tabela `/leads` ganhou a coluna Qualificação com badge semântico; o status
  de pipeline continua separado do resultado comercial da qualificação.

## 27/07/2026 - Sistema visual DesignTeste (preview)

- Tokens Vendria Light mapeados para o tema semantico: canvas quente, card branco,
  borda lavanda, roxo de acao e lima de destaque.
- Button, Card, Input e Badge alinhados a escala compartilhada de espacamento,
  raio e tipografia do DesignTeste.
- Dark mode, navegacao, contratos e densidade operacional preservados; roadmap
  registra o escopo como `partial` para a proxima onda de superficies.

## 10. NOC por unidade

O NOC passou a expor uma primeira camada de saude operacional por filial, usando apenas dados reais e escopados pelo contexto autenticado.

* **Visao do Diretor**: tabela consolidada de unidades ativas com volume do dia, atendimentos ativos, fila sem corretor, risco de primeiro contato e capacidade de corretores.
* **Visao do Gestor**: a mesma tabela fica limitada, no servidor, a filial vinculada ao gestor; nenhuma outra unidade e carregada.
* **Criterios de saude**: risco de SLA e fila sem corretor tem prioridade; recebimento pausado, ausencia de corretores ativos ou de disponibilidade tambem geram atencao.
* **Continuidade**: cada unidade possui um atalho para a lista de leads ja filtrada pela propria filial. Esta primeira fatia nao altera distribuicao, SLA ou disponibilidade.
* **Pendente**: controles globais do Super-admin, monitoramento verificavel de integracoes e acoes de intervencao auditadas serao conectados nas proximas etapas.

## ⚡ 1. Sincronização em Tempo Real & Notificações Instantâneas
Notificações e atualização automática das telas do dashboard em tempo real, sem necessidade de atualizar a página (F5).

*   **Arquivos Criados/Modificados**:
    *   [realtime-sync-provider.tsx](file:///c:/Users/kyper/Desktop/Kyper/Projects/corretopV2/corretop/src/components/providers/realtime-sync-provider.tsx) (Provedor Client-side WebSocket)
    *   [send-push-helper.ts](file:///c:/Users/kyper/Desktop/Kyper/Projects/corretopV2/corretop/src/features/notifications/send-push-helper.ts) (Disparador de Push Server-side)
    *   [layout.tsx](file:///c:/Users/kyper/Desktop/Kyper/Projects/corretopV2/corretop/src/app/(dashboard)/layout.tsx) (Integração Global no app)
    *   [client.ts](file:///c:/Users/kyper/Desktop/Kyper/Projects/corretopV2/corretop/src/shared/db/client.ts) (Configuração de Replicação da tabela `leads`)
*   **Comportamento por Cargo**:
    *   **Corretor**: Recebe um toast visual + sinal sonoro de sucesso quando um lead é distribuído pessoalmente para ele.
    *   **Gestor**: Recebe um toast + som de sino quando um novo lead chega na unidade/filial dele.
    *   **Diretor**: Recebe um toast + som de sino quando qualquer lead chega no tenant.
*   **Efeitos Sonoros**: Sintetizados dinamicamente no navegador via Web Audio API com a biblioteca **Cuelume** (sem dependência de arquivos `.mp3` estáticos).
*   **Web Push (Offline)**: Disparo automático de Push Notifications em background para o navegador do usuário caso ele esteja fora do sistema ou com a aba minimizada.

---

## 🔄 1.1. Redistribuição Automática por Estouro de SLA (Primeiro Contato)
Redistribuição ativa de novos leads se o corretor não realizar o primeiro contato dentro do tempo limite.

*   **Arquivos Criados/Modificados**:
    *   [sla.ts](file:///c:/Users/kyper/Desktop/Kyper/Projects/corretopV2/corretop/src/features/leads/sla.ts) (Motor de varredura de SLA)
    *   [assignment.ts](file:///c:/Users/kyper/Desktop/Kyper/Projects/corretopV2/corretop/src/features/leads/assignment.ts) (Lógica de distribuição round-robin)
*   **Comportamento**:
    *   **Exclusão do Corretor Unresponsive**: O algoritmo de round-robin agora aceita um parâmetro de exclusão, garantindo que o corretor que perdeu o lead por estouro de SLA não o receba de volta imediatamente.
    *   **Reatribuição**: O lead é reatribuído ao próximo corretor disponível na filial. Caso não haja nenhum outro corretor online/disponível, o lead retorna para a fila geral (status `"new"` / `"queued"`).
    *   **Auditoria e Histórico**: Registra uma nota descritiva na timeline do lead e insere um log de auditoria (`"lead.redistributed_sla"`).

---

## 👥 2. Gestão de Equipe & Permissões por Unidade
Regras de escopo de dados e interfaces para diferenciar a atuação dos cargos dentro da corretora.

*   **Arquivos Criados/Modificados**:
    *   [director-wizard.tsx](file:///c:/Users/kyper/Desktop/Kyper/Projects/corretopV2/corretop/src/features/onboarding/components/director-wizard.tsx) (Onboarding do Diretor)
    *   `src/app/(dashboard)/equipe/` (Telas de listagem e convite de membros)
*   **Diferenças por Cargo**:
    *   **Diretor**: Acesso total a todas as filiais, relatórios consolidados e controle total das configurações.
    *   **Gestor**: Associado a uma ou mais filiais específicas, controlando apenas as oportunidades e corretores dessas unidades.
    *   **Corretor**: Acesso restrito apenas ao seu próprio painel de leads e à sua unidade pessoal.

---

## 🎨 3. Redesign da Tela de Login & Componentes Visuais
Nova interface centralizada, moderna e alinhada ao design system padrão claro (light theme) do sistema.

*   **Arquivos Criados/Modificados**:
    *   `src/app/(auth)/login/` (Layout e formulários de autenticação)
    *   `src/components/ui/badge.tsx` (Estilos globais de tags)
*   **Melhorias Visuais**:
    *   Formulário de login elegante e centralizado com campos de "Lembrar senha", "Esqueci a senha" e links de Termos de Uso.
    *   Correção no redirecionamento pós-login (resolvendo o erro de sincronização de cookies de sessão que exigia F5).
    *   Modernização de badges e tags de status (ex: Leads "Novos", "Em Atendimento", "Ganhos"), adicionando cores semânticas vibrantes e ícones modernos.

---

## 📊 4. PRD e Roteiro de Testes Automatizados
Documento completo de requisitos de produto estruturado para alimentação de robôs de testes automatizados (E2E).

*   **Arquivos Criados/Modificados**:
    *   [PRD_AUTOMATED_TESTING.md](file:///c:/Users/kyper/Desktop/Kyper/Projects/corretopV2/corretop/docs/PRD_AUTOMATED_TESTING.md)
*   **Conteúdo**:
    *   Mapeamento de 9 fluxos críticos de ponta a ponta (login com 2FA, ingestão por webhook, distribuição round-robin, cotação de planos, upload de documentos e fechamento de vendas).

---

## ⚙️ 5. Ajustes de Layout e Formulários Operacionais
Correção de quebras de tabelas e drawers na área de administração.

*   **Arquivos Criados/Modificados**:
    *   `src/features/catalog/` (Drawers de adição de planos e operadores)
*   **Melhorias**:
    *   Aumento da largura útil (width) dos drawers laterais para exibição limpa e sem cortes horizontais das tabelas de planos e listagem de operadores.
    *   Correção de selects vazios nos detalhes do lead (carregamento reativo de dados).

---

## 🔔 6. Popover de Notificações com Badge "Nova" em Tempo Real
Dropdown de notificações accessível pelo sino no cabeçalho, com indicador visual de notificações que chegam enquanto o popover está aberto.

*   **Arquivos Modificados**:
    *   [notification-popover.tsx](file:///c:/Users/kyper/Desktop/Kyper/Projects/corretopV2/corretop/src/components/notification-popover.tsx) (Componente completo do popover)
*   **Funcionalidades**:
    *   **Badge "Nova"**: Notificações que chegam via Supabase Realtime enquanto o popover está aberto recebem um pill animado (spring scale 0→1) com o texto "Nova"
    *   **Auto-dismiss**: A badge desaparece após 6 segundos via `setTimeout` com cleanup
    *   **Dismiss por hover**: Passar o mouse sobre a notificação remove a badge instantaneamente
    *   **Dismiss por leitura**: Marcar como lida também remove a badge (via `readAt !== null`)
    *   **Highlight visual**: Fundo `bg-primary/[0.04]` e sombras internas azuladas nas bordas para notificações novas
    *   **Animação de entrada**: Notificações novas chegam com slide-in sutil (`y: -8`) via `motion.div`
    *   **Live state**: `liveIds` (Set) rastreado via `useState` com lazy initializer, limpo a cada abertura do popover
    *   **Assinatura Realtime**: Canal Supabase escuta INSERT/UPDATE na tabela `notifications` filtrado por `recipient_user_id`
    *   **Prioridades visuais**: Bolinha de status colorida (destructive/urgente, warning/atenção, primary/info) e opacidade para itens lidos

---

## 👥 7. Reformulação da Página `/clientes` com Métricas e Lista Estruturada
Redesign completo da página de clientes, removendo o título e adicionando cards de métricas, busca e tabela responsiva.

*   **Arquivos Modificados**:
    *   [page.tsx](file:///c:/Users/kyper/Desktop/Kyper/Projects/corretopV2/corretop/src/app/(dashboard)/clientes/page.tsx) (Server Component — queries paralelas de métricas)
    *   [clientes-list.tsx](file:///c:/Users/kyper/Desktop/Kyper/Projects/corretopV2/corretop/src/app/(dashboard)/clientes/clientes-list.tsx) (Client Component — UI completa)
*   **Métricas no Topo** (grid `grid-cols-2 lg:grid-cols-4` com `MiniDonut`):
    *   **Total de clientes** + conversões recentes (azul chart-2)
    *   **Taxa de conversão** (teal chart-4) com badge de tendência up/down
    *   **Média por corretor** (chart-3)
    *   **Renovações próximas** (warning/âmbar)
*   **Busca**: Campo `Input` com ícone de lupa, filtra por nome, email, telefone, corretor ou filial (locale `pt-BR`)
*   **Lista Estruturada**:
    *   Tabela com colunas: Nome + badge "Cliente", Contato (email + telefone), Responsável (OwnershipContext), Data de Conversão, Ação
    *   Botão de navegação com `ArrowRight` aparece no hover da linha (`opacity-0 → 100`)
    *   Link para `/clientes/${client.id}`
*   **Empty State**: Ilustração centralizada com animação de escala para lista vazia
*   **Escopo por papel**: Filtro automático para broker (próprios), manager (unidade), director (todos)
*   **Dados carregados**: 
    *   Total de leads (base para taxa de conversão)
    *   Corretores distintos com clientes
    *   `activeCustomers` com aniversário de contrato nos próximos 30 dias
    *   Conversões nos últimos 30 dias

---

## 📋 8. Página de Detalhe do Cliente `/clientes/[clientId]`
Nova página dedicada com informações completas do cliente, vendas, documentos, timeline e renovação.

*   **Arquivos Criados**:
    *   [page.tsx](file:///c:/Users/kyper/Desktop/Kyper/Projects/corretopV2/corretop/src/app/(dashboard)/clientes/[clientId]/page.tsx) (Server Component full-data)
*   **Header/Cover**:
    *   Gradiente `chart-2/10` no topo com avatar de iniciais do cliente
    *   Badges de "Cliente ativo" e "Renovação em N dias"
    *   Data de conversão, unidade, e link para o lead original
*   **Coluna Esquerda** (sidebar `24rem`):
    *   **Sobre o cliente**: Telefone (link `tel:`), e-mail (link `mailto:`), unidade, responsável — com ícones `chart-2/10`
    *   **Resumo financeiro**: Total em vendas (formatado BRL), quantidade de vendas, status do contrato (badge Ativo/Cancelado)
    *   **Vigência e renovação**: Início da vigência, aniversário do contrato, dias restantes com destaque warning se ≤45 dias, informações de cancelamento se houver
    *   **PersonRecordDetails**: Reutiliza componente existente com dados de consentimento LGPD, dependentes e documentos
*   **Coluna Direita** (Tabs `variant="line"`):
    *   **Vendas**: Cards com valor, apólice, operadora, plano, notas, status, link para `/vendas/${id}`
    *   **Documentos**: Reutiliza `LeadDocumentsSection` com requirements, documents e beneficiaries
    *   **Linha do Tempo**: Reutiliza `LeadTimeline` com histórico de interações
*   **Dados carregados** (parallel `Promise.all`): Lead original, vendas vinculadas, activeCustomer, timeline, documentos, beneficiários
*   **Escopo**: Respeita regras de permissão por papel (broker/manager/director)

---

## 🔄 9. Lembretes de Renovação de Clientes (Renewal Reminders)
Job diário que notifica corretores, gestores e diretores sobre aniversários de contrato iminentes.

*   **Arquivos Modificados**:
    *   [renewal-reminders.ts](file:///c:/Users/kyper/Desktop/Kyper/Projects/corretopV2/corretop/src/features/customers/renewal-reminders.ts) (Lógica do job)
*   **Funcionamento**:
    *   **Fonte primária**: `activeCustomers.contractAnniversary` — usa a data real do contrato quando disponível
    *   **Fallback**: `clients.convertedAt` com `nextContractAnniversary()` para clientes sem contrato registrado
    *   **Janela**: 30 dias à frente (`RENEWAL_ALERT_WINDOW_DAYS`)
    *   **Deduplicação**: Evita notificações duplicadas no mesmo dia (`leadId:recipientUserId`)
*   **Notificação criada**:
    *   Tipo: `client_renewal_reminder`
    *   Título: "Renovação iminente! ⏰" (≤7 dias) ou "Renovação próxima 📅"
    *   Mensagem: Nome do cliente, aniversário de contrato/conversão, dias restantes e data formatada
    *   Destinatários: Corretor responsável, Diretor, Gestor da unidade
*   **Gate**: Respeita `isNotificationCapabilityEnabled("client_renewal")` — se desativado no Super-admin, o job não executa
*   **Endpoint**: `GET /api/internal/reminders` com `Authorization: Bearer <CRON_SECRET>`
*   **Teste manual**: Realizado com sucesso via cURL — retornou `{"success":true, "renewal":{"reminders":0, "clients":1}}`
### 6.1 Correção de superfície do popover
O painel de notificações recebeu uma camada visual opaca e elevada para não se confundir com o canvas do dashboard, especialmente em viewports estreitos e no tema escuro.

*   **Arquivos modificados**:
    *   `src/components/notification-popover.tsx`
    *   `src/app/globals.css`
    *   `src/features/roadmap/roadmap-data.ts`
*   **Decisão visual**: o painel usa `surface-overlay` como fundo, `isolation: isolate`, borda semântica e sombra contextual por tema. O backdrop permanece limitado ao mobile, preservando o comportamento de popover ancorado no desktop.

### 6.2 Inbox operacional e ativação de Push
A rota `/notificacoes` passou a priorizar triagem e continuidade do trabalho, com ativação de Push explícita no próprio fluxo.

*   **Arquivos modificados**:
    *   `src/app/(dashboard)/notificacoes/notifications-client.tsx`
    *   `src/features/notifications/components/push-notification-manager.tsx`
    *   `src/components/notification-popover.tsx`
*   **Inbox**: filtros por todas, não lidas e ação necessária; agrupamento por data; prioridade visual sem fundos pesados; ação contextual para o lead; estados vazios específicos.
*   **Push**: card lateral visível quando inativo; após ativação, o estado fica resumido e os controles de teste/desativação ficam sob demanda.
*   **Popover**: renderizado por portal em `document.body`, ancorado por coordenadas do sino e com backdrop adaptado ao tema. Isso remove a herança de stacking context do header que fazia a superfície parecer transparente.

### 6.3 Carregamento do popover e convite contextual de Push
O sino agora consulta as notificações recentes sempre que é aberto, usando a mesma fonte escopada por tenant e usuário da inbox completa. O convite de Push também passou a aparecer dentro do próprio popover quando o navegador atual ainda não está inscrito.

*   **Arquivos modificados**:
    *   `src/components/notification-popover.tsx`
    *   `src/features/notifications/components/push-notification-manager.tsx`
    *   `src/features/notifications/push-actions.ts`
*   **Ativação**: o CTA “Ativar” só solicita a permissão nativa após clique explícito no sino/convite; navegadores não aceitam um pedido confiável e respeitoso de permissão disparado automaticamente no carregamento.
*   **Escopo e auditoria**: a leitura de inscrição considera o `PushSubscription` do navegador atual, enquanto as Server Actions validam o payload, impedem reutilização de endpoint de outra conta/tenant e registram ativação, atualização e desativação em `audit_logs`.
*   **Validação**: lint dirigido, 71 testes Vitest, type-check e build de produção concluídos em 16/07/2026.

## 7. Refinamento operacional do detalhe do Lead

O detalhe em `/leads/[id]` foi reorganizado para reduzir a disputa entre informações, ações e formulários.

*   **Cabeçalho compacto**: identidade, status, responsável, unidade, SLA e ações imediatas ocupam uma única superfície, sem capa decorativa alta.
*   **Área de trabalho primeiro**: próxima ação e abas operacionais ocupam a coluna principal; contato, dados organizados, beneficiários e intervenções ficam no contexto lateral.
*   **Gestão sem concorrência**: reatribuição e investigação agora são dois fluxos exclusivos dentro do mesmo cartão, com impacto explicado antes da confirmação.
*   **Superfícies**: fundos reduzidos a `card` e `muted` semânticos, bordas mais leves e menor altura entre blocos para preservar a informação importante acima da dobra.

## 8. Fundação do catálogo global e extensões privadas

O domínio de catálogo passa a ter uma separação explícita entre a base oficial da plataforma e acordos exclusivos de cada corretora.

* **Migração `0045_global_catalog_foundation`**: cria entidades globais, tabelas/preços versionados, allow-list por tenant, restrição por unidade, lotes de importação, change sets e auditoria de catálogo. O conteúdo legado é copiado de forma idempotente para a extensão privada, preservando IDs para a transição.
* **Administração**: `/super-admin/catalogo` permite controlar capacidades, cadastrar/publicar operadoras, planos e primeira tabela oficial, além de liberá-los por corretora com auditoria de plataforma.
* **Corretora**: `/catalogo/interno` é exclusivo ao Diretor e permite cadastrar operadora, plano e tabela de acordo privado; Gestor e Corretor recebem acesso negado.
* **Contrato público**: `listAvailableCatalogPlans()` resolve planos oficiais autorizados, respeita restrição de filial e acrescenta somente os itens privados do tenant autenticado.
* **Estado**: primeira fase entregue. A troca gradual dos consumidores legados (cotador, documentos, vendas, comissões e PDFs) continua registrada no roadmap N32 para evitar alterações históricas involuntárias.

## 9. Fundação do WhatsApp oficial da Meta

* **Domínio e migração**: `0047_meta_whatsapp_cloud_foundation` adiciona canais de comunicação por tenant/unidade, ledger idempotente de webhook e proveniência de mensagens.
* **Segurança**: o endpoint `/api/webhooks/meta/whatsapp` valida challenge e HMAC; resolve o tenant pelo `phone_number_id`; o access token é cifrado no servidor e não é registrado em auditorias.
* **Operação**: Diretor conecta ou pausa o canal pelo Embedded Signup em `/settings/whatsapp`; Super-admin controla a capacidade global e cada alteração é auditada.
* **Transição**: envio escolhe o canal Meta ativo da unidade antes do fallback OpenWA. Texto inbound/outbound e status foram preparados; templates, mídia, janelas de conversa e fila assíncrona permanecem no roadmap N34.

## 10. Organização do núcleo de utilitários

O código técnico reutilizável ganhou um ponto central em `src/utils`, separado
por categoria e com documentação local.

* **Categorias**: `core`, `formatting`, `async`, `animation`, `supabase`,
  `validation` e `plugins`.
* **Compatibilidade**: os caminhos legados (`src/lib/utils.ts` e utilitários em
  `src/shared`) agora funcionam como barrels de transição, evitando quebra de
  Server Components e Client Components existentes.
* **Limites**: autenticação, banco, armazenamento, features e serviços externos
  continuam nos diretórios de domínio apropriados; não foram movidos para
  `utils`.
* **Validação**: type-check, 118 testes e build de produção concluídos. O lint
  global continua incluindo artefatos gerados em `.vercel/output` e pendências
  anteriores do código; não foram alterados como parte desta reorganização.

## 11. Atendimento inteligente persistente e seguro

* **Persistência**: a migration `0085_ai_attendance_persistence` passa a ser a fonte
  versionada para conversas, logs técnicos e proveniência de mensagens. O webhook não
  cria mais tabelas durante o atendimento.
* **Segurança**: as ações de assumir, devolver, encerrar e reiniciar conversa obtêm
  tenant e usuário exclusivamente da sessão, validam carteira/filial no servidor e
  registram auditoria sem conteúdo da conversa.
* **Qualidade**: 144 testes Vitest, type-check, build de produção e dois fluxos
  Playwright públicos passaram. O cenário Playwright autenticado para a configuração
  do Diretor exige credenciais sintéticas de E2E no ambiente de execução.

### 11.1 Continuidade natural e reset de contexto

* **Fallback contextual**: quando o modelo estiver indisponível ou não entregar o
  schema esperado, o agente avança para o próximo campo pendente em vez de reiniciar
  com uma saudação genérica.
* **Resposta curta**: uma resposta isolada como `3` passa a ser registrada como número
  de vidas quando responde à pergunta anterior correspondente.
* **Reset verificável**: o reset preserva as mensagens para auditoria, mas remove sua
  associação ao contexto da conversa. A próxima entrada cria contexto novo e não
  reutiliza o histórico anterior.

## 12. Recebimento de leads com expectativa operacional

* **Experiência**: o corretor recebe um card persistente e acessível quando a
  notificação `agent.lead_assigned` chega, com CTA `Atender agora` e dismiss.
* **Realtime**: o `RealtimeSyncProvider` é a fonte visual única, filtra tenant,
  destinatário e cargo, deduplica por notificação e elimina o toast duplicado do
  evento bruto de criação do lead.
* **Motion**: a entrada usa spring curto e pulso único; `prefers-reduced-motion`
  reduz a transição a uma troca de opacidade. A fila mantém até três eventos.
* **Validação**: testes unitários da fila, type-check e build de produção passaram.
# 24/09/2026 - Produto, Tipo de CNPJ e operadora em leads Meta

- O intake de Meta Lead Ads normaliza respostas allowlisted de tipo de plano/produto,
  tipo de CNPJ e operadora, incluindo rótulos com acentos/aliases; respostas desconhecidas
  não são classificadas automaticamente.
- `/leads`, drawer e detalhe mostram o produto informado; para uma nova captura Meta sem
  resposta de produto, exibem “Não informado” em vez de confundir o default PF com resposta.
- O Tipo de CNPJ continua separado da classificação comercial, e respostas ausentes em
  leads existentes não sobrescrevem valores já registrados. Outros canais não mudam.
- Implementação: `docs/implementations/completed/2026-09-24-meta-lead-product-details.md`.


# 15/10/2026 - Requalificacao de leads frios

- Central de Distribuicao do Diretor lista leads frios por fila no dia operacional e separa sem resposta de resposta que permaneceu fria. Reenvio manual usa template Meta FIRST_CONTACT, exige confirmacao e informa envios e pulos.
- A politica JSONB da fila permite habilitar follow-up automatico (padrao desligado), intervalo e limite de tentativas; job existente usa lock advisory, janela 08h-20h Sao Paulo, opt-out e idempotencia.
- Respostas retomam a qualificacao existente; o estado frio permanece ate resposta para preservar T121. Nenhuma migration.
- Implementacao: docs/implementations/active/2026-10-15-requalificar-frios.md.

## 2026-10-17 - Navegacao direta no Lite (Frente A)

Os assistentes de leads, plantao, agenda, desempenho e equipe abrem as respectivas paginas; Jack permanece como a unica conversa de assistente. Aliases legados redirecionam por papel, mantendo o acesso autorizado. O corretor tem Agenda com concluir, cancelar/desfazer e reagendar, Desempenho e controle de pausa no plantao ativo. O supervisor tem pagina de plantao da equipe, com links para o plantao individual. DEC-148 e registro: docs/implementations/completed/2026-10-17-lite-nav-front-a.md. A reformulacao do perfil de lead e das listas continua nas Frentes B e C.

## 2026-10-24 - Diretor Lite F1, paridade sem provider

O snapshot HTML das primitivas sem provider usa a referência de `origin/feat/diretor-visual-lite` e cobre Button, Card, StatCard, Sonner, ScrollArea, Combobox e AnimatedBadge. A ScrollArea preserva a marcação da origin quando a pele está desligada; o Card foi auditado em 53 usos de Server Components sem callbacks ou refs não serializáveis. Implementação: `docs/implementations/active/2026-10-24-diretor-lite-f1.md`.

## 2026-10-24 - Diretor Lite, Funil de qualificação

A aba Funil usa o mesmo `getQualificationFunnel` e as métricas existentes, com período e unidade autorizada. O filtro de unidade é aplicado à coorte do tenant; o custo empresarial da Meta não aparece para uma unidade específica. A flag desligada mantém a apresentação antiga. O painel compartilha `DirectorLiteHeader`, e `/dev/diretor-dashboard-real?tab=funnel` valida o componente real com fixtures tipadas. Implementação: `docs/implementations/completed/2026-10-24-diretor-lite-funil.md`.

## 2026-10-25 - Refinamento da moldura e painel Diretor Lite

O topo global e o /dashboard agora seguem um container e ritmo Arc comum, com cards por borda, ajuda alinhada, linhas de plantao e alvo minimo de 44px. A rota de desenvolvimento `/dev/diretor-shell-real` valida AppShell e painel reais para diretor e super-admin em 390, 768, 1024 e 1440; prints e checklist linha a linha estao em `docs/implementations/completed/2026-10-25-diretor-lite-f2b.md`.

## 2026-10-25 - Conversas do Diretor liberadas no gate Lite

`/conversas` passou a usar `useDirectorLitePage` em todos os pontos visuais e saiu do opt-out; `/conversas/broker` e `/conversas/dashboard` continuam opt-out. `ConversationsFrame` monta o layout cliente a partir de props serializaveis. A lista reserva largura para o horario e trunca nomes longos. Quatro capturas finais do AppShell real em 390 e 1440, com medidas, ficam em `scratchpad/final-prints`.

## 2026-10-25 - Onda 5, distribuicao e plantoes no Lite

Operação, filas, calendário, ocorrência, saúde da distribuição e dashboard mantêm consultas, ações e permissões existentes. /plantoes/agora também usa o gate Lite, preservando os checks atuais do corretor. Validação final: 18 arquivos e 86 testes Vitest aprovados, TypeScript sem erros, ESLint sem erros e 24 capturas reais sem rolagem horizontal. Execução: docs/implementations/active/2026-10-24-diretor-lite/onda5-execution.md.

## 2026-10-26 - ?rea Negocia??es no Lite

`/negociacoes` acompanha os n?veis de atendimento, leitura da IA, pend?ncia de resposta, hist?rico e estat?sticas calculados na consulta. Diretor filtra unidade; gestor fica na unidade autenticada; supervisor v? sua equipe. O super admin controla a flag global, sem migra??o. A pr?via com AppShell e fixtures foi capturada em 1440 e 390 px. Registro: `docs/implementations/completed/2026-10-26-negociacoes-area.md`.

## 2026-10-27 - Revisão da faixa de status vivos

O heartbeat não segura mais a resposta dos robôs. A faixa operacional fica só no Lite, carrega em `Suspense` sem bloquear o conteúdo e não adiciona HTML quando desligada. As consultas agora têm janelas por `created_at`, a primeira oferta usa subconsulta limitada, contagens no teto mostram `500+` e mensagens internas de erro viram frases seguras. Registro: `docs/implementations/active/2026-10-27-status-vivos.md`.

## 2026-10-27 - Ajuste das janelas do status vivo

Falhas do WhatsApp usam `failed_at` do dia com guarda de criação de 36 h; falhas do motor usam `updated_at`/`failed_at` de 24 h com guarda indexada de criação de 30 dias. A fila exibe e conta os últimos 7 dias, também no estado vazio. Sem migration.

## 2026-10-27 - Recuperações de leads frios na faixa de status vivos

O cartão da fila de frios foi trocado pela contagem de leads únicos que receberam tentativa manual, automática ou T2 da régua turbo no dia operacional e responderam, com requalificação para morno/quente. A consulta respeita tenant e unidade/equipe, exclui stories e mensagens vazias e informa tentados e horário da última recuperação. Não há link porque nenhuma lista existente representa esse recorte com exatidão. Sem migration.

## 2026-10-27 - Faixa de status vivos somente na Distribuição

A faixa "Agora na operação" saiu do `/dashboard` em todas as versões e papéis; fica somente em `/leads/distribuicao`. O HTML do painel volta ao estado anterior à faixa, com a chave ligada ou desligada. API, provedores, escopos e controle da chave permanecem. Registro: DEC-156 e `docs/implementations/active/2026-10-27-status-vivos.md`.

## 2026-10-27 - Nome do lead nos avisos de oferta

Os avisos de lead indisponível, oferta expirada e reatribuição incluem o nome do lead na mensagem livre enviada ao corretor. O template Meta preserva a quantidade de parâmetros da versão sincronizada e o `{{nome}}` aprovado continua recebendo o nome do corretor. Registro: `docs/implementations/completed/2026-10-27-nome-do-lead-em-avisos-de-oferta.md`.

## 2026-10-27 - Fila visual do plantão com arrastar

Na aba Plantão, a lista mostra a ordem automática prevista por ocorrência ativa, empates e bloqueios. Quando o diretor reordena, a ocorrência passa a rodízio manual; o primeiro elegível recebe e vai ao fim, enquanto bloqueados mantêm sua posição. A leitura e a gravação da ordem ficam sob a trava de escolha, com auditoria, e o gestor vê apenas a unidade autorizada. A data da chave segue a ocorrência em America/Sao_Paulo, inclusive em plantões noturnos. Sem migration. Registro: DEC-160 e `docs/implementations/active/2026-10-27-fila-visual-plantao.md`.

## 2026-10-27 - Correções da revisão da fila visual do plantão

O preview limita o histórico agregado de leads e tentativas a 30 dias e compartilha a regra de escopo de recebimentos com a escolha real. A distribuição remove atribuições pausadas antes de resolver a escala efetiva, preservando a linha semanal quando a linha publicada do mês está pausada. Em `round_robin`, o lock manual só é tentado se existir fila salva na ocorrência escolhida.

## 2026-10-29 - Coexistência de vários números WhatsApp

Cada número Coex pode direcionar novos contatos para sua própria fila, sem deslocar leads conhecidos. O cadastro não reutiliza números já conectados; eventos de remoção da Meta só desligam o canal identificado. Respostas a clientes usam o número da mensagem inbound mais recente e ficam bloqueadas com orientação de reconexão se esse canal estiver indisponível. IA e outbox registram o bloqueio sem fallback silencioso. A busca pela origem inbound usa o ID do lead/cliente e uma janela de 30 dias, com telefone somente para conversas sem vínculo. Avisos internos usam o canal oficial padrão. Registro: DEC-162 e `docs/implementations/active/2026-10-29-segundo-whatsapp-coex.md`.


## 2026-10-29 - Análise contextual na qualificação

Um interpretador estruturado lê o contexto recente antes da resposta e auxilia a extração/correção de fatos; a máquina determinística segue escolhendo o próximo passo e redigindo o texto. A capacidade vem ligada por padrão, pode ser desligada pelo Super-admin por empresa/fila em system_settings, e respeita filas com qualificação por IA desabilitada. Falhas/timeout usam o extrator por regras. Registro: DEC-164 e `docs/implementations/completed/2026-10-29-qualification-context-analysis.md`.
# 04/11/2026 - Permissão de corretores pendentes em escala

- A capacidade `duty_schedules_manage` fica identificada na tela de cargos como gerenciamento de plantões e corretores pendentes. Ela já protege no servidor as ações de adicionar/remover convidados sem conta; o papel continua limitado por tenant e unidade.
- Implementação: `src/features/custom-roles/catalog.ts`, `src/features/lead-distribution/duty-roster-pending-actions.ts`.

# 04/11/2026 - PDF da escala sem plantões sem tipo

- O quadro e a legenda do PDF incluem somente plantões com tipo configurado; ocorrências sem tipo deixam de aparecer no documento.
- Implementação: `src/features/lead-distribution/duty-escala-pdf.ts`.

# 04/11/2026 - Corretores pendentes na escala mensal

- A escala mensal permite reservar corretores em cadastro/convite pendente; não recebem leads até aceitar o convite, quando as ocorrências futuras válidas são promovidas para a escala ativa.
- Registro: [DEC-168](decision-log.md) e [implementação](implementations/completed/2026-11-04-corretores-pendentes-escala-mensal.md).

# 04/11/2026 - Layout do PDF de escala

- O PDF omite o código do corretor junto ao nome e a tabela de resumo por corretor. Quando o recorte contém um único tipo de plantão, usa página A4 em retrato com conteúdo ampliado; recortes com mais tipos preservam a orientação paisagem.
- Implementação: `src/features/lead-distribution/duty-escala-pdf.ts` e `src/features/lead-distribution/report-pdf-kit.ts`.

# 06/11/2026 - Camada da faixa de WhatsApp desconectado

A faixa fixa de conexão fica abaixo dos diálogos, preservando a confirmação de presença no plantão e o fluxo de obtenção do código de pareamento. Implementação em src/components/whatsapp/whatsapp-missing-banner.module.css.

# 09/11/2026 - Mensagens de pós-venda no histórico de conversas

Envios aceitos da pesquisa de pós-venda são espelhados de forma idempotente no histórico canônico do lead, que alimenta `/conversas`; recibos Meta atualizam o mesmo registro sem regredir o status. Falhas da pesquisa não disparam recovery de qualificação. O SQL `drizzle/0223_post_sale_conversation_history.sql` faz backfill das mensagens anteriores e permanece pendente de execução.

# 09/11/2026 - Corretor troca a própria unidade

Em Configurações > Minha unidade (Lite), o corretor escolhe outra unidade ativa da empresa e confirma numa folha que diz o que muda. A troca é imediata e auditada: membership e perfil mudam juntos, a supervisão anterior sai, as vagas abertas nos plantões da unidade antiga são encerradas e os gestores das duas unidades são avisados. Leads continuam com o corretor. Flag global no Super-admin. DEC-171; implementação: docs/implementations/active/2026-11-09-corretor-troca-unidade.md.

# 10/11/2026 - Recuperação conjunta dos avisos de fechamento

Na ficha do lead em fechamento, Diretor e Gestor da unidade autorizados usam um único botão para enviar parabéns ao corretor e aviso à direção. A confirmação mostra o status e horário por envio, envia apenas destinos sem registro e atualiza o resultado no próprio botão. Cada destino preserva sua chave idempotente; operação auditada. DEC-174; implementação: docs/implementations/active/2026-11-10-venda-detection-backfill.md.

# 10/11/2026 - Dados da venda na ficha do lead

O bloco aparece quando o lead entra em fechamento ou a venda é confirmada. Reúne titular, CPF conforme papel, dependentes e idades, operadora, plano, valores, forma/data de pagamento, proposta, entrevista, corretor, marcos e evidências. Fontes do CRM/proposta/venda são identificadas; dados de IA exigem citação literal encontrada na conversa e ficam “a confirmar”. Diretor vê CPF completo; Gestor da unidade e corretor do lead veem o CPF mascarado. Arquivos recebidos da conversa e documentos do CRM usam links autenticados. A consulta é escopada e auditada; a flag global `feature_conversation_intelligence_enabled` controla o bloco e sua atualização por IA. DEC-175; implementação: docs/implementations/active/2026-11-10-venda-detection-backfill.md.
## 11/11/2026 - Carteira Lite do corretor, C1

`/clientes` no corretor Lite usa consulta paginada no servidor, escopo pelo tenant e corretor autenticados, recortes Todos/Precisa de atenção/Renovações condicionais a contrato ativo, elegível e não expirado, busca por nome/telefone e filtros por origem, contrato e prazo do retorno. A URL preserva os parâmetros, view=renewals sem dados elegíveis normaliza para all e próxima ação fica visível na lista. A flag global `feature_broker_client_wallet_lite_enabled` protege a nova superfície e, em falha de leitura, mantém a lista antiga. SQL do índice `active_customers_tenant_client_idx` está em `drizzle/0227_active_customers_tenant_client_idx.sql`, não executado. Registro: `docs/implementations/active/2026-11-11-carteira-corretor-lite.md`.

## 14/11/2026 - Feedback padrão em todo o app (começando pelo Lite)

A resposta a ações e eventos passa a seguir um padrão único em `docs/design-system/FEEDBACK.md`. Ela tem camadas (visual, texto, som, vibração e mascote) em ritmo fixo e quatro níveis: 0 silencioso, 1 confirmação, 2 marco no contexto e 3 celebração. O botão de ação tem os estados enviando, confirmado e falhou, e o usuário ganha interruptores de som, vibração, animações e celebrações. Regra obrigatória em `CLAUDE.md`. Só documentação nesta etapa: o plano por rota e fase está em `docs/implementations/active/2026-11-14-feedback-padrao.md`, e o relatório, o protótipo do aceite e o mapa estão em `reports/design/feedback-duolingo-2026-11-14/`.

## 14/11/2026 - Feedback padrão, fase 0 (fundação)

Base técnica do padrão `docs/design-system/FEEDBACK.md`. Inclui os tokens de ritmo, shake, limites de celebração e humor do mascote; `src/lib/feedback` (`useFeedback` e `fireFeedback`, que passam a ser os únicos a tocar som e vibrar; o normalizador de erro de ação; o limite diário de celebrações); o som de marco; o `LiteActionButton`, com os estados enviando, confirmado e falhou; e o `mood` do mascote. Configurações > Acessibilidade ganhou "Som e vibração": Sons, Vibração e Comemorações, guardados no aparelho. O lead novo agora também vibra no celular. Nenhuma tela usa o botão novo ainda. Plano: `docs/implementations/active/2026-11-14-feedback-padrao.md`.

## 14/11/2026 - Feedback padrão, fase 1 (aceite e eventos do corretor)

O botão "Aceitar lead" mostra "Aceitando…" e só desenha o check depois que o servidor confirma. Se falhar, fica vermelho com X, balança, mostra a causa logo abaixo e volta como "Tentar de novo" depois de 1,4 s, sem toast de erro duplicado. Ganhou também a base sólida verde, que afunda ao tocar. O aceite pela ficha não abre mais o overlay. O aviso de lead novo traz o mascote atento e títulos que variam. As celebrações da jornada seguem os níveis 2 e 3, com limite por dia, e o confete fica só para conquista e nível. A vitrine `/dev/feedback`, só em desenvolvimento, testa o botão, o mascote, o aviso, as celebrações, os sons e as preferências. Plano: `docs/implementations/active/2026-11-14-feedback-padrao.md`.

## 14/11/2026 - Mascote da Âncora Saúde e splash branca

Novo componente `Mascot` (`src/components/mascot`), com os estados idle, welcome, loading, lead_accepted, lead_converted, success e error. Ele usa uma arte de reserva local, recortada das pranchas aprovadas, e fica pronto para o personagem articulado da Rive (runtime `@rive-app/react-canvas`, MIT, carregado só quando houver `.riv`). A splash do PWA passa a ser fundo branco com o mascote: vem no HTML do servidor, some quando o app fica pronto (sem a espera fixa de 1,5 s) e respeita movimento reduzido. O rig ainda depende do redesenho em camadas vetoriais. Prévia em `/dev/mascote`; manutenção em `docs/design-system/MASCOTE.md`.

## 14/11/2026 - Feedback padrão, fase 2 (ações do chat)

As respostas sugeridas do chat seguem os níveis do padrão, numa tabela única (`src/components/chat/chat-feedback.ts`). A resposta escolhida aparece como "Enviando" até o servidor confirmar. Se falhar, vira "Não enviada · Tentar de novo", balança uma vez e as opções voltam a valer. O mascote do cabeçalho fica pensando enquanto a ação roda. Tocam som: pausar ou retomar o plantão, falhas e acertos parciais. Nota, etapa, retorno e aceite ficam em silêncio, só com vibração no celular. Plano: `docs/implementations/active/2026-11-14-feedback-padrao.md`.

## 14/11/2026 - Egress de conversas, F1 incremental

`/conversas` recebe deltas autenticados por cursor `sent_at + id`; a lista inicial usa prévia compacta e agregados por conversa, e o corpo completo só é enviado para o chat aberto. O delta limita o escopo por lead visível, associa por telefone apenas mensagens sem `lead_id`, soma contadores posteriores ao cursor e carrega apenas o status da IA. O resumo usa contagens sem corpo e `distinct on` para a última prévia. Com realtime ativo, refresh integral só ocorre após 10 minutos sem sinais ou em fallback; com realtime fora, o provider preserva o refresh para todos os domínios. Plano e limitações: `docs/implementations/active/2026-11-14-conversas-incremental-f1.md`.

## 15/11/2026 - Egress de conversas, ajustes da segunda revisão

O cursor inicial agora é calculado na mesma consulta dos agregados e representa a última tupla realmente incluída; comparações e ordenação usam milissegundos mais `id` para não repetir mensagens com microssegundos. O delta também detecta mudanças em `ai_conversations.updated_at` sem mensagem nova. Erros de rede limitam o refresh integral a um por minuto. Detalhes e limitações: `docs/implementations/active/2026-11-14-conversas-incremental-f1.md`.

## 15/11/2026 - Egress de conversas, ajustes da terceira revisão

F1 foi rebaseado sobre F0/F5. Em `/conversas`, sinais de conversa chamam só o delta; respostas inválidas e erros não OK respeitam o limite de refresh, exceto `409 requiresFullRefresh`. Mantida a limitação de status da IA sem sinal próprio até o refresh completo, no máximo em 10 minutos sem sinais. Plano: `docs/implementations/active/2026-11-14-conversas-incremental-f1.md`.

## 14/11/2026 - Feedback padrão em todo o modo Lite (fases 2 a 5)

O Lite inteiro (corretor, supervisor, gestor e Diretor Lite) responde no padrão de `docs/design-system/FEEDBACK.md`: estados de envio, sucesso só depois do servidor, erro com a causa, o que continua valendo e "Tentar de novo", e som e vibração por nível. As ações do chat ganham nível e "Não enviada · Tentar de novo". A ficha, a agenda, os clientes, o plantão, a meta do dia (nível 2), as configurações, o supervisor, o gestor e as telas do diretor deixam de usar toast para o que cabe no objeto. A venda registrada comemora em tela cheia com o capitão (nível 3). O que ficou de fora está no plano: `docs/implementations/active/2026-11-14-feedback-padrao.md`.
## 15/11/2026 - Ilustrações contextuais próprias por rota

Revisão das imagens decorativas dos assistentes do Lite: dez assets WebP transparentes, sem Jack ou outros personagens, passam a usar objetos distintos que identificam Leads, Carteira, Plantão, Agenda, Cotação, Desempenho, Dicas, Jornada, Equipe e Mensagens. Também acompanham o cabeçalho de conversa; no mesmo controle global auditado, desligado ou com erro de carregamento, retornam os avatares abstratos. O controle não amplia as ilustrações de seção/vazio para gestor e supervisor. Jack/Notificações, leads individuais, conteúdo e sinais de estado permanecem inalterados. Plano e evidências: `docs/implementations/active/2026-11-15-assets-visuais-por-rota.md`.
## 19/11/2026 - Call Âncora: prova do discador Android (etapa 1)

Novo app Android nativo em `apps/call-ancora-android/`, separado do Next.js: vira discador padrão do aparelho, liga para um número digitado sem toque extra e registra ao vivo cada estado da ligação (discando, chamando, ativa, encerrada com a causa), com horário e milissegundos desde o pedido. O registro pode ser copiado ou enviado para medir como a operadora real informa o atendimento. Tem tela de chamada mínima (atender, desligar, mudo, viva-voz). Ainda sem integração com o CRM. Plano e roteiro de teste: `docs/implementations/active/2026-11-19-call-ancora.md` e `apps/call-ancora-android/README.md`.
## 19/11/2026 - Call Âncora Android: visual do Lite

O app da prova do discador ganha o visual do AncoraHub Lite: mascote e ícone do Call Âncora, selo de discador padrão, número formatado, cenário do teste em pílulas, linha do tempo da última ligação em português (Discando, Em ligação, Encerrada por você...) e tela de chamada azul com anéis, cronômetro, mudo e viva-voz redondos, resumo ao encerrar e Recusar/Atender. O registro técnico enviado continua igual. Detalhes: `apps/call-ancora-android/README.md`.
## 19/11/2026 - Call Âncora Android: acesso garantido e fila automática

O app confere, ao abrir e ao voltar, tudo o que precisa do sistema de ligações (discador padrão, permissões, notificação, tela cheia e serviço de chamadas) e só libera Ligar com tudo marcado. Durante a ligação há notificação fixa, e a ligação recebida abre com o celular bloqueado. Nova fila de teste com discagem automática: quando a ligação cai, conta 3 s (com Pausar e Pular) e liga para o próximo sozinho, com limites para proteger o chip e resumo de fila concluída. Cada passo vai para o registro técnico. Detalhes: `apps/call-ancora-android/README.md`.
## 19/11/2026 - Call Âncora: celular pareado com a sessão do CRM (etapa 2)

O app Android lê o QR da tela Call Âncora, conecta à conta do corretor e disca a fila da sessão sozinho, mandando cada etapa da ligação para a web em tempo real (discando, em ligação, encerrada com o motivo). A web classifica (Com interesse / Sem interesse) e, com a discagem automática ligada, a próxima ligação começa sem toque. Ligação não atendida é marcada sozinha. Por segurança, os contatos de demonstração continuam fictícios e nunca são discados; ligação real só com a "Lista de teste" que administradores da plataforma montam na web. Detalhes: `docs/implementations/active/2026-11-19-call-ancora.md`.
## 19/11/2026 - Call Âncora: caixa postal automática e sincronia estrita com a tela

O celular desliga sozinho quando ninguém atende (22 s) e quando a ligação provavelmente caiu na caixa postal (atendeu rápido demais ou tarde demais), sempre como estimativa e com os tempos ajustáveis. A web ganha Não atendeu e Caixa postal, correção da classificação durante a contagem e os botões Pausar sessão, Encerrar sessão, Caixa postal (desligar) e Desligar ligação. Pausar na tela impede o celular de começar outra ligação (ele confere o estado na hora de discar), encerrar em qualquer lado desconecta o celular, e a web mostra quando o celular está sem sinal com o AncoraHub.
## 19/11/2026 - Call Âncora deixa de ser demonstração

O Call Âncora não usa mais contatos fictícios. A fila de cada sessão virá da base geral de frios da Âncora; enquanto ela não está ligada, a tela mostra "Ainda não há frios na sua fila" e só administradores da plataforma carregam números pela Lista de teste. O app e a página do celular perderam os textos de demonstração, e o celular continua discando só números que o servidor libera.

## 30/11/2026 - Chat interno da equipe administrativa

Nova área /chat-interno abaixo de Equipe, com contatos administrativos do tenant, conversa direta, grupos criados e gerenciados pela direção, mensagens de texto, arquivos e áudio gravado. A lista de arquivos e os downloads privados ficam limitados aos participantes; push não revela o conteúdo da mensagem. A chave global do Super-admin pode desligar a área e cada ação relevante é auditada. Regras e decisão: BR-101, DEC-195 e `docs/implementations/active/2026-11-30-chat-interno.md`.


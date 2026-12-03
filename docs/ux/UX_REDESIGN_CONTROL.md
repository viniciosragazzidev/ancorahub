## 2026-11-30: Chat interno da equipe administrativa

Papéis: Diretor, Gestor, Supervisor e membros administrativos em Marketing, Financeiro, Operações e Suporte com acesso efetivo; corretores ficam fora. Rota `/chat-interno`, dentro de Equipe, logo abaixo dela. Ação principal: abrir conversa direta, responder por texto/arquivo/áudio e consultar os arquivos da conversa; Diretor também cria e gerencia grupos. Estados: carregando, sem conversas/contatos, busca vazia, mensagens, não lida, envio/sucesso/erro, áudio sem suporte/permissão, arquivo indisponível, painel de arquivos aberto/fechado e módulo desligado. Disclosure por abas Conversas/Pessoas, composer fixo, diálogo de grupos e painel de arquivos.

Usa Button, Input, Avatar, Dialog, toast, tokens semânticos e a linguagem Lite atual, sem nova primitive/token/animação. Desktop organiza lista, conversa e arquivos; viewport estreito empilha os painéis. A chave global auditada do Super-admin controla a exposição. Esta entrada documenta a rota e não avança a etapa UX-M1.10; a revisão visual autenticada em desktop e 390 px fica pendente. Registro: `docs/implementations/active/2026-11-30-chat-interno.md`.

## 2026-11-25: controle operacional do Supervisor Lite

Pedido explicito de Vinicios para `/equipe/controle` e `/equipe/observacoes`, com supervisao restrita a equipe ativa e unidade efetiva. Acao principal: localizar pendencias com motivo e abrir o lead; observacoes completas ficam numa lista separada e no detalhe. A lista de corretores mostra disponibilidade atual, plantao/presenca, leads em atendimento, aceites e primeiros contatos de hoje. Pendencias agrupam somente oferta sem aceite ha mais de cinco minutos, primeiro contato vencido e retorno vencido. Atualizacao por polling visivel de 60 segundos, sem refresh da pagina.

Composicao segue PeoplePage/PeopleSection/PeopleStats, Badge, Button e tokens Lite existentes. Sem token, primitive, variante ou movimento novo. O pedido e especifico ao papel Supervisor e nao reativa a proposta rejeitada de painel do Corretor de 13/11. A disponibilidade usa o campo existente (`available`, `paused`, `offline`); o sistema nao tem heartbeat de presenca do navegador. Nao avanca UX-M1.10.

## 2026-11-18: Capitão maior no banner mobile de Plantões

Papel: corretor Lite em `/plantoes`. Objetivo: dar mais presença ao Capitão na dica
de escala e manter legível a ação contextual de informar horários. O banner continua
mostrando os estados sem plantão, plantão atual e próximo plantão; link e destino não
mudam. No breakpoint mobile, a arte compacta passa de 116 px para 144 px e recebe uma
coluna própria da mesma largura, sem sobrepor o texto. Nenhum token, primitive, rota,
regra ou movimento novo; UX-M1.10 permanece pendente. Registro:
`docs/implementations/active/2026-11-18-identidade-capitao-ancora.md`.

## 2026-11-15: assets próprios por rota nos assistentes

Revisão pedida por Vinicios. Papel inicial: corretor Lite; mesmas associações visuais
são reutilizadas nas áreas de equipe do gestor e supervisor. A ação continua sendo
abrir o assistente ou módulo pela linha. Dez objetos 3D decorativos identificam Leads,
Carteira, Plantão, Agenda, Cotação, Desempenho, Dicas, Jornada, Equipe e Mensagens;
a arte correspondente acompanha o cabeçalho da conversa quando existe. A conversa de
avisos usa Sasá, assistente de convés; o mascote principal é o Capitão Âncora, conforme
DEC-189. A marca verificada e avatares individuais permanecem; texto e indicadores
atuais comunicam conteúdo e estado.

Na lista lateral, os objetos das áreas usam 35 × 35 px centralizados no slot de 44 × 44 px, cerca de 20% menores para reduzir o peso visual sem diminuir a área de toque da linha. A troca de identidade não altera o tamanho da marca verificada nem dos avatares de leads.

Usa o provider e a flag global auditada existentes. A flag desligada e erro de imagem
restauram as formas abstratas. Sem mudança de rota, hierarquia, ação, permissão, token,
primitive ou movimento; UX-M1.10 permanece pendente. Registro e evidências:
`docs/implementations/active/2026-11-15-assets-visuais-por-rota.md`.

## 2026-11-13: conversa como foco, ícones e dados pelo olho

Vinicios refinou explicitamente o escopo nesta sessão: limpar a tela; conversa ocupa a área principal; informações do lead somente no painel deslizante aberto pelo olho junto do nome; WhatsApp/Ligar/Etapa como ícones no topo, centralizados e com espaçamento consistente; retirar faixa de conectar WhatsApp de todas as rotas e Cotações da ficha do corretor; compactar campos. Cancelou a redução geral de fonte antes de ela ser aplicada. Registrar venda fica com Claude, sem alterações diretas remanescentes nos arquivos do seu formulário.

Gaps registrados e decisões: Arc Button primário passa a ler os tokens existentes `--primary`/`--primary-foreground`, atendendo à orientação de não usar botões pretos. `page.iconButton` compartilha área de 44 px, padding zero e glifo de 18 px, inclusive no botão Arc; variante semântica `data-tone="primary"` da base marca a ação WhatsApp. Densidade compartilhada `data-form-density="compact"` no host de dados do cliente reduz somente dimensões/raio/espaçamento dos campos, com tokens existentes e fonte mobile de input 16 px. Nenhum token/primitive novo. Modal e movimento permanecem no BottomSheet Arc e controle administrativo já existentes; nenhum CSS de transição paralelo.

Estados: tela principal, detalhes abertos, nenhum contexto, nome longo, pendência/empty do Agora, oferta vencida, próximo fluxo ativo e retorno ao olho. Guardas e mutações canônicas preservadas. A passagem do painel para outro fluxo desmonta o painel anterior, sem empilhar bloqueios de foco. QA local mediu ícones de 44 x 44, glifos centralizados, ausência de overflow em 320/390/430 px e cerca de 86% da altura para mensagens. Autenticação real e publicação não realizadas. Registro: `docs/implementations/active/2026-11-13-agora-flutuante-lite.md`. UX-M1.10 continua pendente.

## 2026-11-13: Agora em painel flutuante, preservando o Lite

Pedido e confirmação explícitos de Vinicios: retirar o bloco “Agora” da Home e abrir os mesmos dados em flutuante melhor organizado/animado. Papel: corretor. Ação principal: abrir Agora e executar a ação do item. Entrada no botão flutuante inferior existente com contagem real, sem novo painel de dashboard ou alteração do cabeçalho. Disclosure sob demanda no BottomSheet Arc, lista sem card aninhado, nomes completos e prazos junto do objeto. Sem variante/token novo; spring e controle global de movimento já existentes. Rollback por flag global auditada no Super-admin. Registro: `docs/implementations/active/2026-11-13-agora-flutuante-lite.md`. UX-M1.10 permanece pendente.

## 2026-11-13: proposta de Home rejeitada; preservar o Lite atual

Vinicios rejeitou o print por considerar a composição confusa e determinou manter o estilo e a metodologia atuais do modo Lite. A aprovação anterior de implementação não vale como aprovação visual. Retirados os pontos de entrada da proposta no layout do dashboard, na prévia `/dev/inicio` e no detalhe administrativo da empresa. A tela volta a usar o renderer atual; não houve publicação nem alteração de dados ou configuração em produção.

Próxima revisão: partir da interface Lite existente e refinar uma interação por vez, preservando organização, navegação, linguagem de conversa, componentes, densidade e movimentos. Não retomar o novo painel de métricas/pendências/ferramentas como composição aprovada. Calen serve somente como referência de clareza e acabamento. UX-M1.10 continua pendente. O código exploratório isolado e os prints anteriores ficam como histórico rejeitado, sem entrada de produto.

## Histórico: fase 2 do Corretor, lote Home + Aceite + Ferramentas

Autorizado pelo Vinicios nesta sessão: “Faça a 1 e me de um prind de como ficou real”. Papel: corretor Lite. Ação principal: próximo passo canônico, inclusive aceite. Divulgação progressiva: ação prioritária, pendências secundárias, números, ferramentas e acompanhamento recolhível. G01 resolvido no lote pela reutilização das primárias e tokens atuais, sem mudança de marca, cor global ou variante. Movimento dos controles e painéis continua nas bases existentes; nenhuma transição nova criada.

Piloto por tenant e corretores explícitos, desativado por padrão, configuração validada e auditada pelo Super-admin. Legado e demais papéis preservados. Baseline e capturas usam componentes reais com dados sintéticos em `/dev/inicio`; QA autenticado global UX-M1.10 permanece pendente. Estado do lote: implementado localmente, 37 testes dirigidos, lint dirigido e typecheck aprovados; build e QA autenticado/foco pendentes, sem publicação ou habilitação. Registro: `docs/implementations/active/2026-11-13-broker-home-phase2.md`.

## 2026-11-11: planejamento do cotador real do Corretor Lite

Papel: corretor no Lite, rota canônica `/cotacao`, com saída contextual `?completo=1`. Objetivo: simular ofertas reais, comparar preço/condições/rede e gerar cotação versionada quando comercialmente pronta. Ação principal por contexto: responder o perfil, ver planos, escolher oferta e revisar. Estados incluem catálogo em pausa, carregamento, vazio, erro recuperável, ausência de preço, regra pendente, incompatibilidade, pronto e histórico. Disclosure: Conversa primeiro, preferências/condições/rede e edição densa sob demanda, com o mesmo motor nas duas vistas.

Somente plano documental: `docs/implementations/active/2026-11-11-cotador-corretor-catalogo-real.md`. Preserva Conversa/Arc e tokens existentes; gaps candidatos de busca remota, vidas por faixa e comparação responsiva exigem levantamento do componente-base antes de variante nova. Nenhum token, primitiva ou animação foi criado. Novas transições seguirão `transitions-dev`, os tokens compartilhados e reduced motion. Não avança UX-M1.10 nem altera a pausa atual do cotador. Pendência comercial segue a decisão do usuário em DEC-169.

## 2026-11-12: ERP operacional em implementação

Papéis: Diretor, Operações com cargo, Financeiro com cargos de preparação/aprovação, e consultas escopadas de Gestor, Supervisor e Corretor. Rotas iniciais: `/administracao/erp`, `/implantacoes`, `/administracao/importacoes` e `/financeiro`. Ação principal por área: governar módulos, conferir implantação, revisar lote e conferir um lançamento. Listas operacionais paginadas permanecem o foco; Sheet para criação e conferência; detalhes financeiros em rota própria; evidências e revisão aparecem junto ao fato. Estados: desativado, acesso negado, carregamento, vazio, erro recuperável, conflito de versão, pendência de evidência, revisão independente e sucesso. Reutiliza Button, Input, AppSelect, Field, Card, Badge, Table e Sheet compartilhados, com transições existentes. Nenhum token, primitive, variante ou movimento novo. A navegação ERP usa somente caminhos autorizados no servidor, sem ampliar a lista geral do Gestor. A validação visual/responsiva continua pendente; não avança UX-M1.10. Registro: `docs/implementations/active/2026-11-12-erp-operacional-execucao.md`.

## 2026-11-12: registro de venda no detalhe Lite do lead

Papel: corretor Lite em `/leads/[id]`; objetivo: concluir o registro da venda sem repetir dados do cadastro. Ação principal: avançar pelo fluxo Quem, Plano e valor, Documentos, Revisar e confirmar. Estados: titular automático, vidas faltando, venda detectada pela IA, documento ausente/aguardando/aprovado/rejeitado, erro de validação, salvando e sucesso. Disclosure: beneficiários ficam na ficha do lead; dados do contrato entram no segundo passo; pendências documentais aparecem junto ao envio; revisão mostra o resumo final. Reutiliza Button, Input, AppSelect/LiteSelect, Card, Sheet/Dialog e tokens Lite/Arc existentes; sem token, primitive, variante ou movimento novo. A confirmação aprovada da operadora permanece obrigatória. O rollout reversível pela flag global fica a confirmar. Não avança UX-M1.10. Registro: `docs/implementations/active/2026-11-12-registrar-venda-v2.md`.

## 2026-11-10: prévia e envio do Resultado do Plantão

Papel: Diretor, em `/settings/resultado-plantao`. Ação principal: conferir a prévia e enviar agora; ação secundária: ativar/desativar o envio diário. Estados: recurso global desligado, agendamento do tenant desligado, prévia indisponível, tentativa em andamento, enviado hoje, falha e tentativa diária já registrada. Reutiliza Card e Button compartilhados, sem novo token, primitive ou animação. Não avança UX-M1.10.

## 2026-11-10: recuperação do aviso à direção em lead no fechamento

Papéis: Diretor ou Gestor autorizado na ficha `/leads/[id]`; o gestor atua só na unidade vinculada. Ação contextual secundária, ao lado do reenvio de parabéns ao corretor, com confirmação antes de enviar aos números configurados. Estados: ação disponível, confirmação, enviado/em fila, já registrado e erro. Reutiliza Button e Dialog compartilhados, sem token, primitive ou movimento novo. Não avança UX-M1.10. Registro: DEC-173.

## 2026-11-10: bloco Dados da venda na ficha

Papéis: Diretor, Gestor da unidade efetiva e corretor atual do lead em `/leads/[id]`. Objetivo: consultar rapidamente cadastro, proposta, venda, marcos e evidências; a ação principal contextual é copiar o resumo. Disclosure: dados consolidados primeiro, evidências e arquivos em grupos próprios; CPF completo somente para diretor e mascarado para os demais papéis. Estados: dados registrados, campos ausentes, campos de IA “a confirmar”, sem evidências e flag global desligada. Reutiliza Card e Button compartilhados, sem tokens, primitives ou animação novos. Não avança UX-M1.10. Registro: DEC-175.

## 2026-11-04: disparo manual de aviso de fechamento

Papel: Direção na ficha `/leads/[id]`. Objetivo: recuperar o aviso de parabéns ao corretor responsável quando o lead já está em fechamento e o envio automático não foi registrado. Ação contextual secundária, com confirmação antes de disparar. Estados: ação disponível, confirmação, envio, enviado/em fila e erro. Reutiliza botão e diálogo compartilhados; sem novos tokens, primitives ou movimento. Não avança a etapa global do redesign.

## 2026-11-04: corretores pendentes na escala mensal

Papel: Direção em `/leads/distribuicao`, modal da escala mensal. Objetivo: permitir pesquisar e reservar perfis pendentes para as ocorrências da escala. Estados: cadastro ativo, convite pendente identificado no resultado e na escala, e ausência de resultados. O rótulo de pendência esclarece que a reserva ainda não distribui leads; reutiliza a busca e os componentes existentes, sem novo token, primitiva ou movimento. Não avança a etapa global do redesign.

## 2026-11-04: exportação PDF da escala

Papel: Direção ao exportar a escala mensal. O documento omite o código antes do
nome do corretor e a tabela de resumo; recortes com um único tipo usam A4 em
retrato e conteúdo ampliado, enquanto recortes com vários tipos mantêm paisagem.
Reutiliza tipografia, paleta e kit de PDF existentes; sem novos tokens ou
primitives. Não avança a etapa global do redesign.

## 2026-10-27: corretor exclusivamente no Lite

Papel: corretor. Objetivo: atender no Lite. Retirada da alternância para o modo
normal aposentado; cookie/preferência antiga não selecionam o shell legado.
Reutiliza navegação, estados e bloqueios de rota existentes. Sem novos tokens,
primitives, variantes ou transições; não avança a etapa global do redesign.
Registro: `docs/implementations/active/2026-10-27-broker-lite-only.md`.

## 2026-10-22: identificação de plantões simultâneos

Papel: corretor em Início, conversa Plantão, link público de confirmação e
`/plantoes/agora`. Ação principal: saber a qual escala pertence cada lembrete,
confirmar a escala certa e enviar a foto do plantão presencial correspondente.
Estados: nenhum pedido, uma escala, múltiplas escalas, confirmação pendente,
foto aguardando liberação e presença confirmada. Com várias escalas, cada item
mostra nome e unidade e mantém o próprio `assignmentId`; o link presencial abre
a ocorrência solicitada. Reutiliza `PresenceCallout`, `LiteList`, `LiteListItem`,
tokens Arc e movimento/redução de movimento existentes. Sem novo token, primitive,
variante ou regra visual de domínio. Não avança a etapa global do redesign.
Registro: `docs/implementations/active/2026-10-22-duty-presence-multi-shift.md`.

## 2026-10-21: dados completos do lead e painel no celular

Papel: corretor em `/leads/[id]`, inclusive na visualização do super-admin.
Ação principal: consultar o cadastro e a qualificação disponíveis durante o atendimento.
Disclosure: mesmos dados na coluna do desktop e no sheet "Ver dados" do celular,
incluindo beneficiários. Estados: antes do aceite com contato protegido, após aceite
com contato autorizado, dados parciais e observações longas. O portal reutiliza o
tema Arc e a altura disponível abaixo dos avisos, com rolagem e fechamento existentes.
Sem token, primitive, variante ou movimento novo. Não avança a etapa global UX-M1.10.

## 2026-10-21: busca da unidade e enviados versus aceitos

Refinamento funcional do Lite autorizado pelo Vinicios. Na aba Unidade de Minha
equipe, a ação principal é encontrar o corretor pelo nome e usar Adicionar ou
Convidar. SearchField Arc existente, com lupa, limpar, rótulo acessível, resultados
e vazio de busca; somente dados já autorizados da própria unidade. No perfil
compartilhado de gestor/supervisor, enviados e aceitos ficam lado a lado com taxa
e escopo histórico explícito. Reutiliza tokens e composições existentes, sem
primitive, variante ou animação nova. SearchField recebe apenas clearLabel opcional
para localizar o rótulo de limpar. Preserva flags, auditoria, erro, loading e
negação existentes. Não avança o gate global do redesign.
Registro: `docs/implementations/active/2026-10-21-team-search-lead-acceptance.md`.

## 2026-10-17: Lite 2 D, Agora e menos passos

Papeis: corretor na fila e no inicio; supervisor na equipe. O corretor ve no
topo o que requer acao agora: aceite com prazo e plantao de origem, resposta do
cliente e retorno vencido, ate tres itens. A chegada mostrada e a distribuicao ao
corretor (`offeredAt` ou `assignedAt`); `createdAt` continua oculto. Aceitar abre a
ficha do lead em seguida. `/plantoes/agora` lista somente distribuicoes dentro da
janela do plantao atual. O supervisor ve chegadas de hoje, primeiro contato atrasado
e escala/confirmacoes de hoje, com acao direta. Estados vazios e carregamento usam
copy clara e skeletons Arc existentes. Entradas usam tokens de movimento Arc e
`motion/react`, com `prefers-reduced-motion`, foco visivel e alvos de toque de 44px.
Sem novo token, primitive ou regra de dominio. Registro:
`docs/implementations/active/2026-10-17-lite2-agora.md`.
Vitest focado e `tsc --noEmit` passaram; QA visual ficou pendente porque o ambiente
local nao compilou o proxy do Next com a junction de `node_modules`.

## 2026-10-16: P11, ficha de lead completa no Lite de supervisão

Papéis: supervisor na própria equipe e gestor na própria unidade. A ação principal
é consultar a qualificação, as informações e a conversa do WhatsApp no mesmo
detalhe; as ações atuais de repasse, cobrança, etapa e reatribuição permanecem nos
seus papéis. Conversa, qualificação, tarefas e documentos do gestor são somente
leitura; não há envio de mensagem ou formulário de corretor. Reutiliza o detalhe
Arc do corretor, o ChatScreen e o leitor escopado de conversas da equipe, sem token,
primitive ou animação nova. Registro:
`docs/implementations/active/2026-10-16-supervisor-lead-detail.md`. Tsc e testes
focados passaram; prévia Webpack não respondeu para capturar QA visual, pendente.

## 2026-10-14: T124, Gestor Lite com Leads como primeira etapa

Papel: Gestor (`manager`); objetivo: acompanhar e repassar leads da própria unidade.
Ação principal: abrir um lead e repassá-lo pelo fluxo existente para um corretor
ativo da unidade. Estados: unidade vinculada, unidade ausente com vazio explícito,
lead atribuído/sem corretor, sucesso e erro do repasse. Início apresenta uma conversa
"Leads da unidade"; Leads reutiliza o radar e o detalhe Lite do supervisor com
variante de gestão. A allowlist limita a experiência a Dashboard, Leads,
Notificações, Configurações e Primeiro acesso. Sem token ou primitive nova; nenhuma
transição nova. Drawers de feedback/agente e loaders de onboarding por rota/agenda
ficam ocultos como no Lite do corretor; onboarding geral de tenant e wizard existentes
permanecem. Registro: DEC-141 e
`docs/implementations/active/2026-10-14-manager-lite-leads.md`.

Adendo desktop T125: a coluna lateral do gestor usa os cinco destinos persistentes
Início, Leads, Equipe, Notificações e Configurações; abaixo de 1024px ela segue
oculta, preservando a navegação mobile existente. Reutiliza a coluna e os tokens
compartilhados do Lite, sem nova primitive, token ou regra de domínio.

## 2026-10-14: E4, Equipe e unidade no Lite

Papel: Gestor (`manager`) administra somente membros da unidade autenticada e o
Supervisor (`supervisor`) administra somente corretores da própria equipe. Em
`/equipe`, o gestor consulta corretores e convites da unidade, adiciona corretor
ou supervisor, revisa pedidos de transferência e abre perfis. Em
`/unidades/<branchId>`, consulta métricas, membros e ranking sem controles de
distribuição. Em `/equipe/minha`, o supervisor mantém suas abas e ganha convite
para criar corretor novo já vinculado à equipe. Ações principais: convidar,
aprovar ou recusar transferência, abrir perfil e consultar a unidade. Estados:
unidade ausente, listas vazias, convites pendentes, pedidos pendentes, envio,
sucesso, erro e carregamento. Disclosure: convites e decisões ficam em sheets ou
cards de ação; dados de operação e ranking permanecem em leitura. Reutiliza
primitivas Arc e tokens Lite existentes, com entrada da página, listas em
stagger, toque leve e reduced motion. Sem novo token ou primitive.

## 2026-10-14: T122, refinamento visual do aviso de WhatsApp

### T127 mobile follow-up

The daily WhatsApp modal gives the tilted phone illustration additional vertical space and a top inset, keeping the full device visible inside the existing art panel. No new token or component.

Papel: corretor sem WhatsApp conectado; ação principal: iniciar a conexão no
computador. O cartão diário usa um tile à esquerda e uma coluna de conteúdo à
direita, com a linha do computador e o CTA alinhados na mesma linha. O aviso de
Sasá permanece em uma linha sticky de 60px no fluxo da conversa. Reutiliza o card,
tipografia, botão, tokens e entrada animada do tour Lite; ícone do WhatsApp verde,
foco visível e reduced motion respeitado. No celular, ambos ocultam o CTA e mostram
a orientação de computador; o daily mantém texto completo e X. Não altera
elegibilidade, flag, auditoria, armazenamento ou diálogo de conexão. Registro:
`docs/implementations/completed/2026-10-14-whatsapp-plantao-notice-lite-redesign.md`.

## 2026-10-13: T120, aviso de conexão do WhatsApp para o plantão

Papel: corretor (`broker`); objetivo: conectar o WhatsApp pessoal antes de 20/10;
ação principal: abrir o pareamento por QR no computador. Estados: conexão ausente,
aviso diário, aviso fechado até amanhã, orientação no celular, QR aberto e conectado.
O lembrete fixo fica no topo da conversa com Sasá e não tem fechamento. O aviso diário
fica no topo do conteúdo do dashboard. A flag global do Super-admin controla ambos;
desativá-la não muda a distribuição. O refinamento visual T122 reutiliza card e
tipografia do tour Lite, `Button` e o diálogo de conexão existentes. Gap: o token
Deep Sapphire `#1e40af` descrito em
`docs/design-system.md` ainda não estava ligado à primitiva `Button`. Decisão: expor o
token documentado por uma variante compartilhada `deep-sapphire` e usá-la neste único
CTA. Registro:
`docs/implementations/completed/2026-10-13-whatsapp-plantao-notice.md`.

## 2026-10-10: T54, ligações da Jornada no corretor Lite

Papel: corretor no Lite; escopo autorizado pela Onda B do plano de Jornada. Ação principal em Configurações, Placar: escolher presença no placar da unidade. Switch Arc instalado, finalidade da exposição, estados pendente/sucesso/erro/indisponibilidade, confirmação no controle e foco de teclado compartilhado. Divulgação progressiva: seção no índice de Configurações, conversa Jornada e detalhes em `/jornada`. Sem token ou primitive nova. A missão de etapa reutiliza a barra e os tokens de movimento existentes, com reduced motion. Diretor/Gestor mantêm suas configurações normais. Registro: `docs/implementations/active/2026-10-10-jornada-ranking-v2-onda-b-ligacoes.md`.

## 2026-10-06 — Simulador demonstrativo de cotação do Corretor Lite

## 2026-10-10 - Pedido de transferencia entre equipes do supervisor

Papel: supervisor no Lite. Objetivo: pedir a transferencia de um corretor ativo de outra equipe na mesma unidade. Acao principal: escolher o corretor e explicar o motivo. A gestao decide em `/equipe`; estados: lista vazia, envio, confirmacao e erro. A equipe so muda apos aprovacao autorizada, com auditoria e limite de 30. Reutiliza Button, Textarea e tokens Lite existentes; sem nova primitive ou movimento. Registro: `docs/implementations/active/2026-10-10-lite-supervisor.md`, pacote P9.

## 2026-10-10 — Feedback 1 a 1 na ficha Lite do supervisor

Papel: supervisor; objetivo: registrar orientação, elogio ou alerta para um corretor da própria equipe e consultar o histórico. Ação principal: salvar um feedback curto; estados: formulário, envio, sucesso, erro e histórico vazio/preenchido. Diretor e Gestor consultam o histórico em cartão somente leitura, com autorização de equipe/unidade no servidor. Reutiliza Button, Textarea e tokens Lite existentes; sem nova primitive, token ou animação. Auditoria registra ator, tipo e alvo, sem copiar o texto pessoal para o log. Registro: `docs/implementations/active/2026-10-10-lite-supervisor.md`, pacote P3.

## 2026-10-07 — Reatribuição pelo drawer dentro do plantão

Correção funcional do drawer compartilhado de leads. Papel: Diretor/Gestor;
ação: escolher um corretor escalado na fila do lead; estado: consulta da escala,
roster disponível, vazio e erro. Com plantão ativo, o drawer esconde a seleção
de unidade e restringe a lista ao roster elegível da fila; sem plantão ativo,
preserva o fluxo genérico de transferência por unidade. Reutiliza Select, Label,
Button e auditoria existentes, sem novo token, primitiva ou animação. Regra já
aprovada em BR-024C/DEC-116. Registro:
`docs/implementations/completed/2026-10-07-lead-drawer-duty-reassignment.md`.

## 2026-10-06 — Transferência manual entre unidades

Refinamento funcional no drawer compartilhado de leads, sem avançar UX-M1.10.
Papel: Diretor/Gestor; ação principal: escolher unidade ativa de destino e um
corretor ativo daquela unidade. Estados: seleção, envio, sucesso e erro. Os dados
de origem/campanha permanecem visíveis como contexto; nenhuma nova primitive,
token ou animação é necessária. O servidor conserva o escopo e a permissão, e a
mudança segue auditável e governada pelo Super-admin. Contrato: DEC-133.

## 2026-10-02 — Inclusão de corretores desativados em plantões

DEC-130 aprovada: gestão pode selecionar cadastros desativados para a escala,
sem reativar acesso ou elegibilidade para leads. Papel: Diretor/Gestor na seleção;
Super-admin no controle reversível. Mantidos estados e componentes das listas;
o card existente de planejamento recebe formulário independente de política,
com checkbox/label e Button existentes. Sem novo token, variante ou movimento.
Preserva UX-M1.10 e a separação entre planejamento e prontidão operacional.
Registro: `docs/implementations/completed/2026-10-02-inactive-brokers-duty-roster.md`.

## 2026-10-02 — WhatsApp conectado no celular

Correção autorizada do diálogo compartilhado de conexão, sem avançar a etapa
global UX-M1.10. Papel: corretor; objetivo: usar a sessão já conectada e abrir o
WhatsApp do próprio aparelho. Estados: desconectado, pareando, conectado e erro.
O computador é necessário para o pareamento por QR, não para administrar uma
sessão pronta nem para abrir o app. Reutiliza Dialog, Button e PairingCallout;
sem nova primitive, token, animação ou alteração no escopo/autorização das ações.
Teste de regressão reproduziu o erro antes da correção. A auditoria legada
`docs/ux-audit-2026-07-13.md` está ausente; contrato e controle vigentes são a
referência deste ajuste.
Registro: `docs/implementations/completed/2026-10-02-whatsapp-connected-mobile.md`.

## 2026-10-02 — Confirmação de atribuição em verde

Hardening pontual autorizado pelo pedido do usuário, sem mudar a etapa global
UX-M1.10. Papel: gestão autorizada no drawer compartilhado de leads/plantão;
ação principal: confirmar a reatribuição após escolher o corretor. Mantém o
disclosure, dimensões, teclado/foco e estados sem seleção, disponível e pendente.
Gap: Button não possui variante afirmativa verde. Decisão: adicionar `success`
na base compartilhada usando os tokens semânticos existentes, escurecendo o fundo
no tema claro para contraste do texto, e aplicá-la apenas nesse CTA. Sem nova
animação, token, regra, permissão ou controle administrativo; auditoria e governança
da atribuição existente são preservadas. A referência legada
`docs/ux-audit-2026-07-13.md` não está presente; contrato e controle vigentes foram
usados para este refinamento exclusivamente visual.
Registro e evidências: `docs/implementations/completed/2026-10-02-lead-assignment-green.md`.

## 2026-10-01 — Movimento da biblioteca reutilizável

Hardening transversal UX-H1 autorizado pelo pedido atual, para operação, corretores
e gestão. Objetivo: reconhecer ações, seleção, carregamento e disclosure com feedback
rápido. Aplicação nas primitivas UI/DS/Unlumen e motion compartilhado; tabelas, filas,
métricas e estruturas permanecem estáticas. Estados: foco, pressionado, desabilitado,
pendência, confirmação, aberto/fechado, movimento reduzido e controle administrativo
desligado. Reutiliza a escala `transitions-dev` já instalada, sem nova biblioteca ou
token visual. Gap: tempos conflitantes, movimento JS sem controle uniforme e flag do
Super-admin ignorada na raiz. Decisão: consolidar os estados nas bases e reconectar a
flag existente sem bloquear o HTML por uma consulta ao banco. Registro:
`docs/implementations/completed/2026-10-01-shared-interface-motion.md`. Biblioteca
validada com harness full e QA sintético em 02/10/2026. QA transversal
autenticado UX-M1.10 continua sendo a etapa global pendente.

## 2026-10-01 — Central de qualidade de leads

Refinamento coeso do Dashboard gerencial: a aba “Qualidade” ajuda Diretor, Gestor,
Supervisor e Marketing autorizado a entender temperatura persistida, origem Meta,
perfil e resposta operacional. A ação principal é comparar recortes e abrir a
população de leads que os explica. A visão usa `/dashboard?tab=quality`, o período
na URL e o escopo já autorizado pelo servidor; o modo Lite permanece preservado.
Estados: loading, dados, período vazio, erro recuperável, capacidade desativada e
drill-down. Reutiliza `PageTabs`, `PeriodSelect`, Card, Badge e DataTable; sem nova
rota paralela, token ou primitive. A classificação não é recalculada; idade aparece
por faixa e o gasto Meta não é inferido. Registro:
`docs/implementations/completed/2026-10-01-lead-quality-center.md`. QA mobile UX-M1.10
permanece pendente.

## 2026-09-30 — Agenda de plantões do Corretor Lite

Nova rota `/plantoes`, mantendo o papel de corretor e a identidade visual Lite
protegida pela DEC-015. A ação principal é consultar a escala própria: calendário
mensal com dias escalados e agenda filtrada pela data; no desktop os painéis ficam
lado a lado e, no mobile, em fluxo vertical. Um plantão em foco recebe destaque
leve; detalhes são somente leitura em Sheet compartilhado. Estados: escala ativa,
plantão atual/em andamento, pausado, data sem escala e período vazio. Reutiliza
Calendar, Card, Badge, Button e Sheet; não cria primitiva, variante ou token global.
A transição local da agenda segue `transitions-dev/07-panel-reveal`, com movimento
reduzido. Sem nova regra de domínio; consulta limitada ao corretor autenticado e à
escala publicada. Controle global e horizonte configurável pelo Super-admin.
Registro: `docs/implementations/completed/2026-09-30-broker-lite-duty-calendar.md`.
O QA visual autenticado nas larguras UX-M1.10 permanece pendente.

## 2026-09-29 — Exportação estruturada do plantão

Refinamento pontual da operação de distribuição: Diretor/Gestor exportam a lista
do plantão em `.xlsx` usando a estrutura da planilha de referência. A ação fica
ao lado do PDF, preserva o escopo e registra auditoria. Registro:
`docs/implementations/completed/2026-09-29-plantao-export-spreadsheet.md`.

## 2026-09-29 — Anotações privadas por conversa

Correção de sincronização no painel contextual de `/conversas`: ao trocar o lead
selecionado, o campo recarrega a anotação daquele lead. Papel: operador de
atendimento; ação principal: consultar/editar contexto privado; estados: anotação
existente ou vazio. Sem alteração visual, de persistência ou de etapa UX. Registro:
`docs/implementations/completed/2026-09-29-conversation-private-notes-selection-sync.md`.

## 2026-09-29 — Linha inteira da lista de leads abre o sheet

Refinamento pontual da etapa UX-1E: o papel é operação comercial, a ação
principal é inspecionar um lead e os controles internos permanecem independentes.
Toda a linha da tabela de `/leads` abre o sheet compartilhado; checkbox, botões e
links não propagam a ação da linha. Registro:
`docs/implementations/completed/2026-09-29-leads-row-click-sheet.md`.

## 2026-09-29 — Drawer de lead no plantão

Refinamento pontual do detalhe do plantão: o papel é operação de distribuição,
a ação principal é inspecionar e agir sobre um lead da tabela, e os estados são
detalhe, carregamento/fechamento e atualizações otimistas. O drawer reutiliza o
mesmo componente de `/leads`, sem novo token, primitiva, rota ou regra de
negócio. Registro: `docs/implementations/completed/2026-09-29-plantao-lead-details-drawer.md`.

## 2026-09-29 — Funil do dashboard

Refinamento pontual em `/dashboard`: o papel é gestão/corretor em leitura da
operação, a ação principal é interpretar o fluxo de leads e os estados são
dados, vazio e saída terminal. A área de funil agora usa o componente
compartilhado `src/components/dashboard/funnel-chart.tsx`, sem novo token ou
mudança de etapa. Registro: `docs/implementations/completed/2026-09-29-dashboard-funnel-chart.md`.

## 2026-09-30 — Observação de investigação no sheet do lead

Refinamento pontual do detalhe compartilhado de `/leads` e do plantão: Diretor e
Gestor podem consultar, no resumo operacional, o motivo já registrado ao assumir
um lead para investigação. A leitura é sob demanda, restrita ao tenant e
auditada; corretores não recebem esse dado. Reutiliza o componente e tokens
existentes, sem nova primitive ou campo de persistência. QA mobile UX-M1.10
permanece pendente.

**Atualizado em:** 2026-09-25
**Fonte de verdade:** este documento e `UX_REDESIGN_CONTRACT.md`.

Refinamento pontual no workspace de Leads (2026-09-29): leads em investigação
atribuídos à gestão recebem o estado visual `Investigação da gestão` na tabela e
no kanban, com destaque de superfície e badge, preservando o disclosure e as
ações existentes. Sem novo token ou primitiva; a regra de domínio é resolvida
no servidor. Registro: `docs/implementations/completed/2026-09-29-management-investigation-statistics.md`.

## 2026-12-03: ilustrações natalinas do Capitão e da Sasá

Papel: corretor Lite. Splash, banner inicial e carregamentos apresentam o Capitão Âncora nas novas poses natalinas, conservando rosto e uniforme. A animação existente respeita a preferência por movimento reduzido. As artes PNG permanecem no design e as versões WebP são distribuídas por URL versionada. Nenhuma etapa UX-M1.10 muda.

## Estado atual

Consolidação operacional da Meta (2026-10-07): Diretor/Gestor/Marketing autorizado
configura captura e fila somente no detalhe da campanha; a ação principal é
salvar destino e estado de captura. Estados: ativa com fila ativa, pausada,
salvando e falha; anúncios sincronizados e formulários com atribuição real são
listados e exibem herança da campanha, sem ações locais. A lista e a Central de Filas são leitura com link para a campanha; o
hub Meta mantém conexão/sincronização e o controle mestre de segurança fica
identificado como global. Foram reutilizados Card, Switch, AppSelect e Badge;
nenhum token/primitive foi criado e a etapa UX-M1.10 não avançou. Evidências:
`src/features/meta-ads/components/campaign-detail-view.tsx`,
`src/features/meta-ads/components/campaigns-dashboard-view.tsx`,
`src/app/(dashboard)/leads/distribuicao/_components/queues/meta-entries.tsx`.

Hardening pontual da navegação mobile (2026-09-28): no Sheet da sidebar gerencial, Diretor/Gestor e demais papéis autorizados encontram a mesma lista de destinos em área rolável; marca e usuário ficam em uma linha, controles contextuais abaixo e Agente IA/perfil empilhados no rodapé. A ação principal é escolher uma rota. Abertura, fechamento, foco e alvos de toque seguem as primitivas compartilhadas. Não há novo token, rota ou regra de domínio; UX-M1.10 segue pendente em viewports autenticados. Registro: `docs/implementations/active/2026-09-28-mobile-sidebar-responsiveness.md`.

Hardening pontual de feedback (2026-09-27): o botão compartilhado e a confirmação pública de presença exibem estado inicial, pendência, sucesso confirmado e retry após erro. Toast e badge animados passam a respeitar o controle de movimento já auditado do Super Admin e `prefers-reduced-motion`. Papel: corretor escalado; ação principal: confirmar presença; estados: pendente, confirmado e falha recuperável. Não há novo token, primitiva, rota ou regra de domínio. Plano e validação de viabilidade: `docs/ux/INTERACTION_FEEDBACK_GAMIFICATION_PLAN.md`; registro de implementação: `docs/implementations/active/2026-09-27-feedback-interaction-pilot.md`. UX-M1.10 continua pendente.

Correção pontual em `/distribuicao?view=plantao` (2026-09-27): Diretor/Gestor consultam o mês e veem total de dias com plantão, próximos/encerrados e dias sem cobertura por data distinta. A ação principal “Novo plantão” e a escala mensal permanecem; estado vazio mostra zero. Sem novo token, primitiva ou mudança de etapa. Registro em `docs/implementations/completed/2026-09-27-contagem-dias-plantao.md`.

Refinamento pontual em `/primeiro-acesso` (2026-09-26): papel membro convidado; ação principal confirmar identidade; data via calendário compartilhado e e-mail com borda visível. Estados vazio, escolhido, data futura desabilitada e e-mail fixado pelo convite preservados. Sem novo token, primitive ou mudança na etapa UX-M1.10. Registro em `docs/implementations/completed/2026-09-26-primeiro-acesso-calendario.md`.

| Campo | Valor |
|---|---|
| Etapa atual | UX-M1.10 — Mobile QA transversal |
| Estado | `IMPLEMENTATION_COMPLETE_QA_PENDING` |
| Protocolo de Governança | UX-GOV-1 (`UX_FOUNDATIONS.md`, `UX_DECISIONS.md`, `UX_CHANGELOG.md`, `UX_FUNCTIONALITY_MATRIX.md`) |
| Mudança visual autorizada | Hardening transversal UX-H1, centralização de mensagens em `/qualificacao` e piloto visual Efferd restrito ao dashboard gerencial; biblioteca única, sidebar preta, tabelas claras e auditoria por rota |
| Próxima ação obrigatória | Executar a matriz visual/interacional autenticada de M1.10 nas larguras 320, 360, 375, 390, 412 e 430px. O Corretor Lite permanece preservado pela DEC-015 |
| Bloqueios conhecidos | QA autenticado em dispositivos/viewports reais ainda pendente; roteamento Lite e navegação lateral mobile estão protegidos por regressão automatizada |

## Registro de etapas

| Etapa | Estado | Evidência | Próxima decisão |
|---|---|---|---|
| UX-1A — Auditoria | `COMPLETE` | `docs/ux/UI_SIMPLIFICATION_AUDIT.md`<br>`docs/ux/audits/ROUTE_SIMPLIFICATION_AUDIT.md`<br>`docs/ux/NAVIGATION_MAP.md`<br>`docs/ux/UX_FUNCTIONALITY_MATRIX.md`<br>`docs/ux/ACTION_MAP.md`<br>`docs/ux/FILTER_MAP.md`<br>`docs/ux/CONFIGURATION_AUTHORITY_MAP.md`<br>`docs/ux/COMPONENT_INVENTORY.md` | Iniciar UX-1B para refinamento e criação das fundações canônicas |
| UX-1B — Foundations/componentes | `COMPLETE` | `src/components/foundations/` (13 componentes)<br>`src/components/foundations/foundations.test.tsx` (11 testes 100% pass)<br>`docs/ux/UX_FOUNDATIONS.md`<br>Piloto: `src/features/branches/components/branches-manager.tsx` | Iniciar UX-1C (Sidebar & Navigation Restructure) |
| UX-1C — Sidebar & Navigation | `COMPLETE` | `src/components/corretop-sidebar.tsx` (Rail vertical com alto contraste e tiles canônicos)<br>`docs/ux/UX_DECISIONS.md` (DEC-001)<br>`docs/ux/UX_CHANGELOG.md` | Iniciar UX-1D (Dashboard Unificado) |
| UX-1D — Dashboard unificado | `COMPLETE` | `src/app/(dashboard)/dashboard/_components/executive-dashboard.tsx`<br>`src/app/(dashboard)/relatorios/_components/`<br>`docs/ux/UX_CHANGELOG.md` | Iniciar UX-1E (Workspace de Leads & Kanbans) |
| UX-1E — Leads workspace | `COMPLETE` | `src/app/(dashboard)/leads/`<br>`src/app/(dashboard)/leads/_components/leads-filters.tsx`<br>`src/app/(dashboard)/leads/leads-workspace.tsx`<br>`docs/ux/UX_CHANGELOG.md` | Iniciar UX-1F (Detalhe do Lead) |
| UX-1F — Detalhe do lead | `COMPLETE` | `src/app/(dashboard)/leads/[id]/page.tsx`<br>`docs/ux/UX_CHANGELOG.md` | Iniciar UX-1G (Documentos) |
| UX-1G a UX-1J | `NOT_STARTED` | — | Seguir a ordem estrita do contrato |
| UX-H1 — Padronização transversal | `CRM_CODE_COMPLETE_WITH_LITE_EXCEPTION` | `docs/ux/DESIGN_SYSTEM_MANUAL.md`<br>`docs/ux/COMPONENT_STANDARDIZATION_PLAN.md`<br>`docs/ux/audits/ROUTE_COMPONENT_CATALOG.json`<br>`scripts/ui/audit-ui-components.ts`<br>DEC-015 preserva o visual clássico do Corretor Lite | Executar QA visual/funcional autenticado; abrir ondas separadas para Corretor Lite, Super Admin, dev, auth e público |
| UX-M1 — Mobile Experience | `CODE_COMPLETE_QA_PENDING` | `docs/ux/mobile/MOBILE_UX_AUDIT.md`<br>`docs/ux/mobile/MOBILE_PATTERNS.md`<br>`docs/ux/mobile/MOBILE_FUNCTIONALITY_MATRIX.md`<br>`src/features/broker-workspace/broker-lite-experience.test.tsx`<br>`docs/implementations/active/2026-09-05-mobile-experience-m1.md`<br>DEC-016 | Executar M1.10 e só então marcar funcionalidades como `PRESERVED` |

## Etapa complementar: fundação do Diretor Lite

Autorizada pelo Vinicios em 2026-10-24, conforme DEC-149 e plano `docs/implementations/active/2026-10-24-diretor-lite-redesign.md`. O papel alvo é Diretor; a ação principal continua sendo operar cada tela nas rotas e funções atuais. A F0a entrega o controle reversível por empresa, a pele isolada do chrome e dos portais e opt-out para todas as páginas ainda não revisadas. Estados: chave desligada preserva a experiência existente; chave ligada aplica a pele somente ao Diretor; rota em opt-out preserva o conteúdo da página; camada flutuante usa o escopo Lite. Não altera a estratégia de disclosure das telas nem avança UX-M1.10.

## 2026-09-26 — Refinamento das integrações

- Etapa UX-H1. Em WhatsApp, Diretor navega entre Oficial e Diretoria; a segunda visão amplia e centraliza os cartões sem alterar as ações. O aviso de proteção removido era apenas texto da aba Oficial.
- Em `/integrations/meta`, o painel operacional torna-se o primeiro conteúdo. Os cards editoriais removidos não tinham controles; conexão, autorização, estados e ativos permanecem. Sem novos tokens ou primitives. Evidência: `docs/implementations/active/2026-09-26-whatsapp-integration-tabs.md`.
- QA mobile transversal UX-M1.10 continua pendente.

## 2026-09-26 — Refinamento de Qualificação

- Refinamento UX-H1 em `/qualificacao`, para Diretor e demais perfis já autorizados. Ação principal: salvar configurações; estados existentes de IA ativa/pausada e painéis preservados.
- Disclosure: abas horizontais com rolagem no mobile, indicadores apenas na aba inicial e conteúdo das demais abas sob demanda. Cards com a variante neutra compartilhada, sem novos tokens ou primitives.
- Evidência: `src/app/(dashboard)/qualificacao/_components/qualification-hub-client.tsx`, painéis de roteiros/permissões, `docs/implementations/active/2026-09-26-qualificacao-distribuicao-visual.md`. QA mobile UX-M1.10 transversal permanece pendente.

## 2026-09-26 — Histórico de ocorrências encerradas

- Refinamento transversal UX-H1: a integração WhatsApp agora organiza Meta e Diretoria em abas na mesma rota, preservando papel e controles existentes; o título grande duplicado saiu do conteúdo. A Distribuição abre em Resumo. O detalhe do plantão ativo/encerrado padroniza hierarquia e badges. Registro em `docs/ux/UX_CHANGELOG.md` e `docs/implementations/active/2026-09-26-whatsapp-integration-tabs.md`; QA mobile UX-M1.10 continua pendente.

- Refinamento pontual de UX-H1 no detalhe do plantão: datas encerradas em navegação compacta e consulta em leitura por data. Diretor vê o tenant; Gestor fica no escopo da unidade. O estado “Terminado” identifica a ocorrência, sem mudar o status da regra recorrente.
- Estados: sem ocorrências, data inválida, histórico vazio, vínculo estimado ou confirmado, e capacidade desativada pelo Super-admin. Sem novo token ou primitiva; QA M1.10 continua pendente.

## 2026-09-26 — Planejamento mensal de plantão em sheet

- Refinamento pontual da etapa UX-H1 em `/distribuicao?view=plantao`: resumo compacto na página e cotas/revisão por mês no sheet compartilhado, sem novo token ou primitiva.
- Papel: Diretor e Gestor; ação principal: planejar e publicar escala mensal; estados: sem proposta, carregamento, erro, rascunho, parcial, publicada e desativada. Detalhes dos corretores ficam sob demanda.
- Evidências: `src/app/(dashboard)/leads/distribuicao/plantao/_components/monthly-duty-planner.tsx`, `docs/implementations/active/2026-09-26-duty-scheduling-quotas.md` e `docs/ux/UX_CHANGELOG.md`. A matriz autenticada UX-M1.10 ainda é obrigatória.

## 2026-09-25 — Unificação da gestão de equipe e unidades

- Implementação visual limitada à reorganização das listas e navegação existentes; permissões e fluxos de negócio seguem os contratos atuais.
- Evidências: `docs/implementations/active/2026-09-25-unificacao-equipe-unidades-ui-plan.md`, `src/app/(dashboard)/equipe/`, `/dev/component-preview`.
- O QA autenticado em larguras M1.10 continua sendo a próxima etapa global obrigatória; esta mudança não encerra UX-M1.

## 2026-09-07 — piloto Efferd no dashboard gerencial

- O bloco `@efferd/dashboard-2` foi instalado como referência e curado para a
  arquitetura existente: o shell, a sidebar e os dados fictícios do exemplo não
  entram no produto.
- `DashboardGrid` e `DashboardCard` concentram a linguagem visual do piloto:
  superfícies contínuas, divisores de 1 px, ausência de sombra e maior densidade.
- KPIs de Visão geral, Comercial e Financeiro, além de Funil e Atenção, adotam
  a composição sem alterar métricas, escopo, permissões, URL ou consultas.
- A experiência do Corretor Lite permanece fora do piloto conforme DEC-015.
## 2026-10-13: T121, retenção de leads frios por fila

Papel: Diretor/Gestor na configuração da fila e no plantão; objetivo: manter
leads frios sem proprietário para decisão manual. Ação principal: ligar ou
desligar a retenção por fila. Estados: ligado/desligado, lead frio retido,
simulação com retenção e atribuição manual permitida. Reutiliza Checkbox, Badge,
simulador e relatório existentes; sem token, primitive ou movimento novo. A
leitura e a gravação da política permanecem escopadas pelo tenant. Registro:
`docs/implementations/completed/2026-10-13-cold-leads-per-queue.md`.
## 2026-10-14: T125, Lista e perfil Lite de equipe

Papel e rotas: gestor em `/equipe` e `/equipe/<id>`, limitado aos corretores da
unidade; supervisor permanece em `/equipe/minha` e no perfil dos corretores com
`supervisorId` próprio. Ações principais: abrir perfil, enviar recado e executar
operações básicas explicitamente autorizadas. Estados: lista com busca/contadores,
sem unidade, sem resultados, convite pendente, perfil fora do escopo e ação com
confirmação/sucesso/erro. Disclosure por menu do card e por seções do perfil; os dias
de plantão ficam somente para leitura. Reutiliza as peças Arc/Lite e o perfil atual;
sem novo token, primitive ou animação. Decisão de produto: DEC-142. A revisão não
avança a etapa global UX-M1.10.


## 2026-10-14: T126 Manager Lite chat rail

Desktop manager home uses the shared conversation rail on the left and the unit summary at center. Primary actions open Leads da unidade and Minha unidade. Mobile navigation stays as before. Reuses ChatHome styles, tokens, and components without adding a primitive, token, or animation.

### T126b: desktop parity with broker Lite

The manager desktop now uses the broker's existing header controls, Assistentes/Leads tabs, count badge, and conversation row components. The list and four home metrics use only the authenticated manager's tenant and unit scope. Mobile behavior is unchanged. No new token or primitive.

## 2026-10-14: T127, aviso diário de WhatsApp em modal

Papel: corretor; objetivo: conectar o WhatsApp para receber leads do plantão.
O aviso diário usa o `Dialog` compartilhado, com foco e fechamento por Escape;
o CTA “Agora não” mantém o fechamento diário e a auditoria existentes. Desktop:
texto e ilustração em duas colunas. Celular: ilustração acima, orientação de
conexão e “Entendi”. O aviso compacto da Sasá, a audiência, a flag, a conexão e
o armazenamento local permanecem iguais. Nenhum token, componente-base,
variante ou movimento novo; sem avanço da etapa global UX-M1.10. Registro:
`docs/implementations/completed/2026-10-14-whatsapp-plantao-notice-modal.md`.

## 2026-10-14: E2, Clientes no Lite do gestor e supervisor

Papel: gestor e supervisor; objetivo: ver clientes da unidade ou da equipe no Lite.
Lista com título grande, dois blocos de contagem e entrada escalonada; ficha do
cliente com contato, renovação (leitura), vendas, beneficiários, documentos e linha
do tempo. Gestor pela flag `MANAGER_LITE`; supervisor pela `SUPERVISOR_LITE`.
Corretor sem mudança de layout: a lista compacta continua e só ganha a entrada
animada. Pendências: skeleton Lite no carregamento da rota (`loading.tsx` ainda é o
genérico), prints lado a lado com a tela do corretor e ação de renovação com escopo
de equipe (E0). Registro: DEC-143.
## 2026-10-14: E4, equipe e unidade no Lite

Papéis e rotas: gestor em `/equipe` e `/unidades/<branchId>`, limitado à unidade
autenticada; supervisor permanece em `/equipe/minha` e na equipe vinculada ao seu
`supervisorId`. Ações principais: aprovar transferências, convidar pessoas dentro
do escopo e consultar métricas da unidade. A tela da unidade é somente leitura;
configuração de filas, disponibilidade e escala ficam fora desta etapa. Estados:
carregamento com skeleton compartilhado, lista, convites pendentes, transferência,
unidade vazia, ausência de dados e erro recuperável. Disclosure por sheet de convite
e ações individuais; abas usam `SegmentedControl` compartilhado. Reutiliza Arc, Lite,
`motion/react`, `useReducedMotion` e tokens existentes, sem nova primitive ou token.
O visual Lite continua claro, sem tema escuro. Prints sintéticos desktop e celular
ficam em `tmp/e4/`; a etapa não avança a UX-M1.10.

## 2026-10-15: G6, destaques e evolucao da equipe

Papeis e rotas: gestor em `/gestao` (unidade) e supervisor em `/gestao` (equipe propria); linha do tempo no perfil Lite `/equipe/[id]`. Acoes: consultar resumo dos ultimos sete dias, abrir o perfil destacado e, somente para supervisor, reconhecer corretor com motivo. Estados: sem historico, sem destaques, timeline indisponivel antes da migration, envio/sucesso/erro no reconhecimento existente. Disclosure no card semanal e tabela mensal. Reutiliza Card, Select, Button, Avatar e RecognizeSheet existentes, sem novo token, primitive ou animacao. Escopos continuam derivados no servidor e ranking_opt_out remove o corretor dos destaques automaticos.


Registro de tela: `/conversas` recebeu a pele Arc sob a chave do Diretor e foi validada no AppShell real com fixtures. A acao principal segue consultar e responder conversas; os estados e o disclosure de lista, conversa e perfil permanecem. Sem token ou primitiva nova. A rota continua em opt-out ate a base ter `useDirectorLitePage`; este trabalho nao avanca UX-M1. Evidencia: `docs/implementations/active/2026-10-25-diretor-lite-conversas.md`.

## 2026-10-28: ilustrações contextuais no Diretor e Corretor

Pedido de Vinicios: aplicar os assets da Âncora em locais estratégicos. Diretor no
visual Lite reconhece filas, plantões e conversas; Corretor Lite recebe apoio no
Início, no estado sem pendência e nos vazios da fila, clientes e cotação. Documentos
reutiliza a ilustração vazia existente. Busca sem resultado não recebe celebração.
Ações e estados continuam em texto, com os mesmos destinos e permissões. PeopleEmpty
recebe apenas um slot opcional de ilustração; tamanhos da escala existente 48/64/80,
sem novo token, primitive de layout ou movimento. Componente decorativo compartilhado
com alpha, dimensões reservadas e fallback. Controle global editável e auditado no
Super-admin, exposição visual limitada pelo papel e modo no servidor. Não avança o
gate global do redesign. Registro: docs/implementations/active/2026-10-28-contextual-illustrations.md.
## 2026-11-05: exportação da carteira do corretor

Papel: Diretor ou Gestor autorizado no perfil do corretor em `/equipe/[id]`.
Ação secundária: baixar a carteira atual, podendo remover convertidos/perdidos.
Estados: opção marcada por padrão, geração, sucesso com contagem, arquivo vazio e erro.
Reutiliza Button, Checkbox e tokens existentes; sem novas primitives, tokens ou movimento.
Não avança a etapa global do redesign. Registro: `docs/implementations/completed/2026-11-05-exportar-leads-corretor.md`.

## 2026-11-06: pós-venda, relatório, alertas e seleção em lote

Papéis e rotas: diretor e gestor com flag ativa em `/equipe/pos-venda`, `/equipe/[id]`, `/leads` e `/leads/[id]`; gestor limitado à unidade efetiva. Ações: consultar relatório por corretor, abrir lead, marcar alerta como tratado e levar até 300 leads selecionados à prévia da campanha manual. Estados: sem respostas, alerta aberto/tratado, carregamento, erro de consulta/ação, prévia elegível ou com exclusões. Disclosure nas seções do relatório e alertas e nos cartões de lead/perfil. Reutiliza Card, Button, AppSelect, Checkbox e tokens Lite existentes; sem token, primitive ou animação nova. Não avança a etapa global UX-M1.10. Registro: `docs/implementations/active/2026-11-06-pos-venda-regua-automatica.md`.

## 2026-11-10: recuperação conjunta dos avisos de fechamento

Na ficha `/leads/[id]`, Diretor e Gestor da unidade veem uma única ação contextual para recuperar parabéns ao corretor e aviso à direção. A confirmação revela o status e o horário de cada destino; o envio considera somente o que falta, e a resposta fica no próprio botão. Estados: carregando, enviado ou na fila por destino, falha parcial e já registrado com botão desabilitado. Reutiliza Button e Dialog; sem novo token, primitive ou animação. Gestor permanece na unidade efetiva. Não avança o gate global do redesign. Registro: DEC-174 e `docs/implementations/active/2026-11-10-venda-detection-backfill.md`.

## 2026-11-11: cotador real, piloto do corretor Vinicios

Rota `/cotacao`, papel corretor e liberação exclusiva no servidor. Ação principal: buscar planos após informar modalidade, município e idades. Refinamentos aparecem sob disclosure; resultados mostram o preço total e por vida, motivos de pendência, comparação até três alternativas e sheets de condições/rede. Estados: perfil vazio, carregamento, erro recuperável, ausência de planos/rede, incompatibilidade, pendência, produto oculto e acesso desativado. Super-admin pode revogar o piloto, revisar e ocultar produtos com motivo auditado. Reutiliza Arc Input/Button/Badge e Card/AppSelect/Sheet compartilhados, inclusive suas transições existentes e reduced motion. Sem token, primitive ou animação nova; não avança o gate global UX-M1.10. Registro: DEC-178 e plano do cotador real.

## 2026-11-11: Carteira Lite do corretor, C0

Rota de prévia: `/dev/carteira-corretor-lite` (somente desenvolvimento, fixtures sintéticas e sem gravação). Papel: corretor; ação principal: localizar cliente e resolver a próxima ação. Estados demonstrados: carteira, ficha, agendar retorno, vazio de base, busca sem resultado, carregamento, erro e movimento reduzido. Disclosure: busca e recortes na lista; detalhes e tarefa junto à ficha. Reutiliza `PeoplePage`, `PeopleRow`, `PeopleEmpty`, `LightClientsList`, `LightClientDetail` e botões Arc existentes, sem token, primitive ou animação nova. Decisão adotada pelo recomendado em DEC-180; capacidade controlada por flag global auditada. UX-M1.10 continua pendente e não é avançada por esta prévia.
## 2026-11-11: Carteira Lite do corretor, C1

Papel: corretor Lite. Rota `/clientes`, carteira pessoal com busca por nome/telefone, recortes Todos, Precisa de atenção e Renovações condicional a contrato ativo com janela persistida. Filtros em sheet para origem, situação contratual e prazo de retorno; paginação e filtros ficam na URL. Cada linha mostra a próxima tarefa e o motivo persistido de atenção. Reutiliza `PeoplePage`, `PeopleSection`, `PeopleRow`, `PeopleEmpty`, `Badge`, `SearchField`, `SegmentedControl`, `BottomSheet`, `AppSelect` e `Button`; sem novo token, primitive ou movimento. Alvos de toque de 44 px e reduced motion preservados pela base. Capturas sintéticas C1 em `reports/agent/carteira-corretor-lite/`; UX-M1.10 permanece pendente.

## 2026-11-12: Registrar venda v2 no Corretor Lite

Papel: corretor dono do lead com flag global ativa. Ação principal: concluir o registro de venda em quatro passos compactos, Pessoas, Plano, Documentos e Revisão. Estados: venda detectada pela IA, titular e dependentes, requisito documental pendente, confirmação da operadora aguardando/aprovada e bloqueio por dados incompletos. Disclosure por progresso e blocos da etapa; sem cartões aninhados nos passos Pessoas e Documentos obrigatórios. Reutiliza `DatePicker`, `Calendar` e `BottomSheet` Arc, controles Lite e tokens atuais. Upload fica disponível no próprio passo Documentos; cada pendência tem ação Enviar/Corrigir. Calendário usa rótulos pt-BR e abre como BottomSheet abaixo de 768 px; em telas maiores permanece ancorado. Datas são exibidas em dd/mm/aaaa; sem input nativo de data. Sem token, primitive ou variante nova. Capturas sintéticas 390×844 e 1440×1000 em `reports/agent/registrar-venda-v2/`. Não avança o gate global UX-M1.10. Registro: `docs/implementations/active/2026-11-12-registrar-venda-v2.md`.
## 2026-11-19: Call Âncora, MVP visual do corretor

Papel: corretor Lite quando a flag global estiver ativa; admin da plataforma e desenvolvimento local também podem validar a demonstração. Rota `/call-ancora`, acessada pelo menu Mais no Lite ou pela navegação normal quando autorizada. Ação principal: iniciar e parear o celular por QR de uso único. A tela revela sessão, contato fictício, estado/cronômetro, próximo contato e interessados; `/call-ancora/celular` apresenta `Ligar` (`tel:`) e `Simular`. Estados: inicial, QR aguardando/expirado, conectado, ligação em andamento/encerrada, contagem pausada/concluída e erro. O laboratório demonstra o mesmo fluxo com celular simulado. Reutiliza Button Arc, tokens existentes, `LiteListPresence` e `useFeedback`, sem token, primitive ou movimento novo. Sessão em memória, isolada por tenant/corretor, sem lead, chamada real ou escrita no CRM. `CALL_ANCORA_VISUAL` inicia desligada, é reversível e auditada pelo Super-admin. Não avança UX-M1.10. Registro: `docs/implementations/active/2026-11-19-call-ancora.md`.

## 2026-11-19: sessão encerrada do Call Âncora

No celular, HTTP 401/403 encerra a consulta e orienta parear de novo. No modo `Ver como`, o estado temporário pertence ao admin autenticado, preservando a sessão do corretor observado. As leituras limpam sessões e tickets vencidos; sem novo token ou componente visual.

## 2026-11-19: rail e discagem automática do Call Âncora

Papel: corretor Lite. O rail Assistentes usa o mesmo gate já aplicado à rota e abre `/call-ancora`; o celular mantém a entrada em Mais. A nova chave usa o `Switch` Arc compartilhado, e o celular mostra o estado da preferência, o número destacado, o botão `Ligar para o próximo` e o feedback háptico. Com a chave ligada, classificar a ligação inicia contagem de três segundos com Pausar e a simulação avança sozinha; desligada, o próximo contato espera um toque. Reutiliza tokens e feedback existentes, sem nova primitive, token ou movimento. A limitação do navegador para abrir `tel:` sem gesto fica explícita; discagem real sem toque requer Android. Sem migration e sem escrita no banco. UX-M1.10 continua pendente.

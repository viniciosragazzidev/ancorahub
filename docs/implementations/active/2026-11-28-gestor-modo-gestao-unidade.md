# Gestor de unidade no modo de gestão do diretor (28/11/2026)

Branch `feat/gestor-unidade-completo` (worktree `C:/Users/kyper/Desktop/Kyper/ancorahub-gestor-unidade`), base `origin/feat/diretor-visual-lite`.

Visual: o gestor sai da "versão antiga" e entra no visual Lite do diretor (`shouldUseDirectorLiteStyle`), mesma sidebar
(`nav-registry.ts`) filtrada por `MANAGER_ALLOWED_ROUTES` (fail closed no servidor).

## O que o gestor passa a ver (tudo filtrado pela unidade no servidor)

| Área | Aba | Rota | Escopo no servidor |
|---|---|---|---|
| Início | Painel (+ /relatorios, drill) | /dashboard | `resolveReportDataScope` (já era) |
| Início | Ao vivo | /noc | `noc/role-scope.ts` (já era) |
| Conversas | Conversas | /conversas | leads por `buildConversationLeadScope`; NOVO: sem mensagens soltas da empresa (sem lead) e sem abrir conversa "unassigned-<telefone>" |
| Leads | Leads | /leads | `buildLeadScopeWhere` (só tirar o redirect) |
| Leads | Arquivados | /leads/arquivados | NOVO filtro pela unidade (era a empresa toda, só diretor) |
| Leads | Tarefas, Ligações | /tarefas, /tarefas/ligacoes | já era |
| Distribuição | Resumo da unidade | /distribuicao | só a aba Resumo, só leitura (atribuir segue com o diretor); NOVO: contagem de arquivados e "última distribuição" pela unidade |
| Comercial | Vendas, Propostas | /vendas, /propostas | `sales-page-scope.ts`, `proposals/queries.ts` (já era) |
| Comercial | Negociações (com a chave) | /negociacoes | `negotiations/queries.ts` (já era) |
| Comercial | Clientes, Documentos | /clientes, /documentos | `buildClientScopeWhere`, `buildDocumentLeadScope`; NOVO: seletor de unidade de /clientes só com a unidade dele |
| Equipe | Pessoas, Plantões da unidade, Pós-venda | (já era) | já era |
| Atendimento IA | Perguntas para a direção | /ia/perguntas | já era |
| Configurações | Ajustes (conta e segurança) | /settings | já era |

## O que fica de fora e por quê
- Distribuição: Entradas e regras, Filas, Saúde e a tela de plantão do diretor: são regras e saúde da empresa toda
  (consultas sem unidade: regras, filas, jobs, outbox) e as ações recusam o gestor desde 10/11.
- Financeiro e Operação ERP: livro da empresa (o acesso ERP por módulo continua como estava, já escopado).
- Comissões (regras por operadora), Ferramentas, Venda Automatizada: configuração da empresa / piloto do diretor.
- Marketing, Integrações, WhatsApp da empresa, Cargos, Recuperações de acesso, configuração da IA: gestão da empresa.
- Agente IA: ferramentas MCP aceitam qualquer unidade (vazamento nº 1 de 10/11).
- Desempenho (/equipe/desempenho): tela do supervisor, modelo de dados por equipe.

## Como o servidor garante a unidade
1. Layout do painel: gestor fora de `MANAGER_ALLOWED_ROUTES` volta para `/equipe` (carga completa).
2. Layout de cada área aberta: `redirectManagerOutsideAllowedRoutes()` (navegação por link). Subáreas fora da lista
   (`/vendas/automatizada`, `/leads/distribuicao/plantao/*`) têm layout próprio com `redirectManagerAway()`.
3. Consultas: `src/features/manager-scope/unit-scope.ts` (`managerUnitLeadScope`, `managerBranchListScope`,
   `canSeeUnlinkedConversations`) e `resolveBrokerSummaryBranch` (Resumo, o gestor não troca a unidade pela query).
4. Ações de distribuição seguem recusando o gestor; no Resumo o botão Atribuir não aparece para ele.

## Testes
- `manager-scope/manager-routes.test.ts`: rotas liberadas e bloqueadas, menu do gestor, toda aba visível é rota liberada.
- `manager-scope/unit-scope.test.ts`: SQL do recorte por consulta (unidade, sem unidade = nada) e as telas que o usam.
- `director-lite/style-flag.test.ts`: gestor no visual Lite.

## Pendências conhecidas
- Ações em lote da lista de leads continuam recusando o gestor (status-actions.ts, 10/11): os botões aparecem e
  respondem com recusa.
- Telas aprovadas em artifact: nenhuma tela nova foi desenhada; são as telas do diretor com o recorte da unidade.

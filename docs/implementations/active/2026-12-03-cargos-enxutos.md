# Cargos enxutos: Diretor, Gestor, Marketing, Plantão, Financeiro e Adm

Plano de 03/12/2026. Pedido: limpar os cargos e deixar só Gestor, Diretor, Marketing, Plantão, Financeiro e Adm (Keila).
O Financeiro vê no início só os cards que importam e, no menu, Adiantamentos e Comissões. A Adm também: sistema limpo,
só o importante e as rotas do que ela aprova.

## Como está hoje (levantamento)

- **Perfil de acesso** (`tenant_memberships.role`, enum): diretor, gestor, supervisor, corretor.
- **Cargo da pessoa** (`tenant_memberships.job_title`, texto livre): director, manager, supervisor, broker, marketing,
  finance, admin_manager, operations, support. Lista repetida em 6 lugares (schema, equipe/actions, create-user,
  member-actions, team-invite-lite, invite-1a1).
- **Cargos personalizados** (`/equipe/cargos`, tabela `custom_roles`): só tiram acesso do perfil. Há 4 modelos
  ("Operações ERP", "Financeiro: preparação", "Financeiro: aprovação", "Plantões") e 1 cargo criado sozinho ("Marketing").
- **Plantão** hoje é um remendo: a Tainá é Diretora com o cargo personalizado "Plantões" por cima, que tira acessos do diretor.
- **Problemas encontrados:**
  - Solicitações e Pagamentos do financeiro estão no menu, mas nunca aparecem (faltam na lista de rotas do ERP).
  - `/autorizacoes` está no menu só para o diretor; gestor e Adm não veem.
  - Adm (`admin_manager`) não tem permissões próprias e é tratada como gestora de unidade.
  - Financeiro com perfil corretor cai no visual de corretor e é mandado para fora de `/financeiro/solicitacoes`.
  - Não existe início próprio do Financeiro nem da Adm.

## Proposta

### 1. Seis cargos do mesmo tipo do Diretor
Decisão de 03/12/2026: cada cargo é um cargo de verdade, no mesmo nível do Diretor, com o próprio conjunto de acessos.
Nada de "Diretor com cargo personalizado por cima". A Tainá passa a ser **Plantão**, não Diretora.

| Cargo | O que faz |
|---|---|
| Diretor | Tudo |
| Gestor | Tudo o que já tem hoje, mais a aprovação de pagamentos (Autorizações) |
| Marketing | Campanhas e importações |
| Plantão (Tainá) | Os mesmos acessos que ela tem hoje com o "Plantões": escala, plantões, distribuição |
| Financeiro | Adiantamentos e Comissões: aprova solicitações, lança e dá baixa no ERP |
| Adm (Keila) | Autoriza pagamentos e confere lançamentos do ERP |

Corretor e Supervisor continuam existindo para quem vende e lidera.

**Como fica por dentro:**
- O cargo escolhido em Equipe é o que manda. Cada um tem a sua lista de permissões e de telas, num lugar só
  (`CARGOS`: rótulo, permissões, menu e início), no lugar de perfil de acesso + cargo personalizado.
- O perfil de acesso do banco (`role`: diretor, gestor, supervisor, corretor) vira detalhe interno, definido
  pelo cargo, e some da tela. Plantão, Financeiro, Adm e Marketing ficam com a base de gestor, sem escopo de unidade.
- Novo cargo `plantao` com exatamente os acessos que o "Plantões" deixa hoje para a Tainá (lidos do banco antes da
  troca, para ela não perder nem ganhar nada).
- Migração da Tainá: cargo Plantão, sai o cargo personalizado. Conferir antes e depois o que ela vê.
- Cargos personalizados (`/equipe/cargos`): deixam de ser o caminho para esses cargos. A tela fica só para exceção
  rara ou sai do menu (a decidir depois da migração).

- Uma constante só (`TEAM_JOB_TITLES` com rótulo) usada pelos 6 lugares que hoje repetem a lista.
- Saem `operations` e `support`. Antes de tirar, listar quem tem esses cargos em produção e decidir o destino de cada um
  (sugestão: operations vira Adm, support vira Gestor).
- Adm: ver financeiro, aprovar no ERP, autorizar solicitações; não é gestora de unidade.

### 2. Financeiro: início com cards e menu com 2 rotas
- **Menu:** Início, Adiantamentos, Comissões.
- **Adiantamentos** (`/financeiro/adiantamentos`), em abas: Solicitações (fila do financeiro, só adiantamentos),
  Pagamentos (só adiantamentos), Lançamentos e Regras (o que a tela já tem).
- **Comissões** (`/financeiro/comissoes`): as mesmas abas, só comissões.
- Solicitações e Pagamentos deixam de ser rotas soltas: viram abas dessas duas. Os links antigos redirecionam.
- **Início (cards):**
  - Para aprovar (quantas e valor)
  - Marcados para hoje
  - Próximos 7 dias
  - Aguardando conferência no ERP
  - Atrasados
  - Pagos no mês

  Cada card abre a aba certa. Nada mais fixo na tela.
- Corrige o acesso: Financeiro com perfil gestor entra no visual do diretor Lite com o menu reduzido.

### 3. Adm (Keila): início e o que aprovar
- **Menu:** Início, Autorizações, Conferência do ERP.
- **Autorizações** (`/autorizacoes`): pedidos que o financeiro mandou para ela. Passa a aparecer no menu dela.

### 3b. Gestor: o que já tem, mais aprovar pagamentos
- Menu e início do Gestor não mudam.
- Entra a área "Aprovação de pagamentos" (`/autorizacoes`) no menu, com o número de pedidos esperando por ele.
- **Conferência do ERP:** lançamentos e baixas aguardando a segunda aprovação (ela confere o que o financeiro preparou).
- **Início (cards):**
  - Esperando sua autorização (quantas e valor)
  - Lançamentos para conferir
  - Autorizados no mês
  - Recusados no mês

### 4. Ordem de execução
1. Desenhar no artifact o início do Financeiro e o da Adm, nas duas larguras (regra 1:1), para você aprovar.
2. Lista única de cargos (`CARGOS`), cargo Plantão e migração da Tainá conferida antes e depois.
3. Menu do Financeiro e da Adm; Solicitações e Pagamentos como abas; Aprovação de pagamentos no menu do Gestor.
4. Inícios aprovados, ligados aos dados reais.
5. Saída de operations e support (depois de ver quem usa) e destino da tela de cargos personalizados.
6. Testes de acesso por cargo (cada um vê só o que deve) e conferência das telas com o artifact.

## Pontos para decidir
- O destino de quem hoje tem operations ou support.

## Implementado (03/12/2026, branch feat/erp-solicitacoes)
- Cargos embutidos em `src/shared/auth/cargos.ts`: Plantão (perfil diretor), Financeiro e Adm (perfil gestor). Valem só com o perfil base, então nada muda antes da migração.
- Escolher o cargo em /equipe (editar ou convidar) define o perfil de acesso.
- Menu por cargo (`cargoMenuOf` em `nav-registry.ts`) e inícios próprios em `/dashboard` (`features/erp/requests/ui/role-home*.tsx`).
- Gestor: aba "Aprovação de pagamentos" (/autorizacoes) na área Financeiro.
- Migração das pessoas: `npx tsx scripts/migrar-cargos.ts` (só mostra) e depois `--apply`. O Plantão só troca se o "Plantões" do banco der os mesmos acessos (ou com `--force`).
- Para a Adm abrir a Conferência do ERP, o módulo Financeiro do ERP precisa liberar "Adm" em /administracao/erp.
- Ficou de fora: contadores no menu (21, 27...).

## Correção do diretor (03/12/2026)
- O Financeiro não tem mais tela, estilo nem menu próprios. Usa o mesmo menu lateral do diretor (SalteSidebar, filtrado pelo nav-registry), só com o grupo Comercial: as abas da área Financeiro que o acesso dele libera (Lançamentos, Comissões, Solicitações, Pagamentos e Adiantamentos).
- `/dashboard` leva o Financeiro direto às Solicitações. O início próprio do Financeiro, as áreas "Adiantamentos" e "Comissões" do menu e a prévia `/dev/financeiro-inicio-preview` saíram.
- As abas Solicitações e Pagamentos da área Financeiro valem pelo ERP do `/financeiro` (`accessPath`), então o diretor também passa a vê-las quando o ERP está ligado.
- A Adm continua com início e menu próprios até o diretor decidir o mesmo para ela.

## Gerente Financeiro (03/12/2026)
- Cargo novo e embutido (`finance_manager`), com perfil diretor e acima do Financeiro. Fica com tudo de gestão da empresa e sem a parte técnica.
- Entra: Início e relatórios, Conversas e Chat interno, Leads, Plantões (só a escala), Comercial com o Financeiro inteiro, Equipe (todas as unidades e pessoas, com edição) e Autorizações.
- Sai: filas e regras de distribuição, Marketing e campanhas, IA e agente (inclusive Perguntas para a direção e Materiais das operadoras), integrações, WhatsApp, extensão, bots, importações, Cargos e Governança do ERP.
- Na fila, o Financeiro pode pedir autorização ao "Gerente financeiro" (nova etapa, `authorizer_role = 'finance_manager'`). Sem ninguém no cargo, a direção recebe.
- Regra para tela nova: gestão da empresa entra, técnica sai (`FINANCE_MANAGER_TECHNICAL_*` em `src/shared/auth/cargos.ts`).

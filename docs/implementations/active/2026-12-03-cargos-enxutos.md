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
- **Plantão** já existe como cargo personalizado "Plantões" (perfil diretor, escala de plantão), usado pela Tainá. Fica como está.
- **Problemas encontrados:**
  - Solicitações e Pagamentos do financeiro estão no menu, mas nunca aparecem (faltam na lista de rotas do ERP).
  - `/autorizacoes` está no menu só para o diretor; gestor e Adm não veem.
  - Adm (`admin_manager`) não tem permissões próprias e é tratada como gestora de unidade.
  - Financeiro com perfil corretor cai no visual de corretor e é mandado para fora de `/financeiro/solicitacoes`.
  - Não existe início próprio do Financeiro nem da Adm.

## Proposta

### 1. Seis cargos, uma lista só
| Cargo | Perfil de acesso | O que faz |
|---|---|---|
| Diretor | diretor | Tudo |
| Gestor | gestor | Tudo o que já tem hoje, mais a aprovação de pagamentos (Autorizações) |
| Marketing | gestor | Campanhas e importações |
| Plantão (Tainá) | diretor + cargo "Plantões" | Já existe e fica igual |
| Financeiro | gestor | Adiantamentos e Comissões: aprova solicitações, lança e dá baixa no ERP |
| Adm (Keila) | gestor | Autoriza pagamentos e confere lançamentos do ERP |

Corretor e Supervisor seguem como perfil de acesso de quem vende e lidera (não entram na lista de cargos).
- Uma constante só (`TEAM_JOB_TITLES` com rótulo) usada pelos 6 lugares que hoje repetem a lista.
- Saem `operations` e `support`. Antes de tirar, listar quem tem esses cargos em produção e decidir o destino de cada um
  (sugestão: operations vira Adm, support vira Gestor).
- Adm ganha permissões próprias (`JOB_TITLE_CAPABILITIES`): ver financeiro, aprovar no ERP, autorizar solicitações.
  Entra em `NON_UNIT_MANAGER_JOB_TITLES` (não é gestora de unidade).
- `/equipe/cargos`: os modelos ficam Financeiro, Adm, Marketing e Plantões (o que a Tainá já usa); sai "Operações ERP".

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
2. Lista única de cargos e permissões da Adm; o cargo Adm fora do escopo de unidade.
3. Menu do Financeiro e da Adm; Solicitações e Pagamentos como abas; Aprovação de pagamentos no menu do Gestor.
4. Inícios aprovados, ligados aos dados reais.
5. Cargos padrão por empresa em `/equipe/cargos` e saída de operations e support (depois de ver quem usa).
6. Testes de acesso por cargo (cada um vê só o que deve) e conferência das telas com o artifact.

## Pontos para decidir
- O destino de quem hoje tem operations ou support.

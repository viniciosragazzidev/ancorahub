# Supervisor na versão completa (visual de gestão, só a equipe)

Pedido do diretor em 1/12/2026: o supervisor ganha o mesmo visual do sistema que a gestão e a direção usam, sem o que
não é da permissão dele, com toda a operação limitada à equipe. A versão de hoje (app, Lite do supervisor) continua: o
supervisor alterna por um botão.

Telas desenhadas no artifact "Equipe do supervisor viva" (https://claude.ai/artifact/UXyX7pjgYTqrSjWqQYFcsP): Menu do
supervisor, Editar equipe (gaveta), Listas da equipe, Distribuir lista (gaveta) e Plantão da equipe.

## Como funciona

- Versão completa = supervisor no modo normal (`preferredExperienceMode = NORMAL`); versão simples = modo Lite.
  Botões: "Abrir a versão completa" no menu Mais do app e "Voltar para a versão simples" no rodapé do menu lateral.
- Chave `feature_supervisor_management_shell_enabled` (padrão ligada): desligada, o modo normal volta ao visual antigo.
  Ligada, também liga o escopo da equipe (`supervisorTeamScope`) para todo supervisor.
- `isSupervisorManagementShell` (versão completa) e `isSupervisorWorkspace` (telas e ações próprias do supervisor, no
  Lite ou na versão completa) em `src/features/broker-workspace/lite-audience.ts`.
- Rotas: `src/features/supervisor-scope/supervisor-routes.ts` (fail closed no layout e no menu).

## O que fica

Início (só a visão geral da equipe, sem Qualidade, Funil e Leads por fila), Leads, Sem resposta, Conversas, Chat
interno, Tarefas, Ligações, Minha equipe, Listas da equipe, Plantão da equipe, WhatsApp da equipe, Relatórios, Vendas,
Propostas, Negociações, Clientes, Documentos, Notificações e Ajustes. Os dados vêm filtrados pela equipe.

## O que sai

Distribuição (regras, filas, saúde, resumo), escala e plantões da unidade, arquivados, pós-venda, IA e qualificação,
marketing, integrações, financeiro e ERP, comissões, cargos, configurações da unidade e super-admin.

## Telas novas

- `/equipe/minha`: a tela da equipe (TeamDetailViva) com "Editar equipe" (`team-edit-drawer.tsx`).
- `/equipe/listas`: `team-lists-board.tsx` (importar pelo fluxo de hoje, distribuir pela gaveta, renomear no ⋯).
- `/equipe/plantao`: `team-duty-view.tsx` (só leitura; a escala é da gestão).

## Pendente

- Ajustes do supervisor só com conta e segurança (`SUPERVISOR_SETTINGS_TABS` definido, falta aplicar na página).
- Conferir lado a lado artifact e tela em 1440x900 e 375x812 depois do deploy.

# Chat interno da equipe administrativa

**Estado:** implementação concluída no worktree; type-check e checagens estáticas aprovados; revisão visual autenticada pendente.
**Data:** 2026-11-30
**Decisão:** DEC-195; regra: BR-101.

## Objetivo

Adicionar /chat-interno logo abaixo de Equipe. O fluxo reúne conversas diretas, grupos criados por Diretor, envio de texto/arquivos/áudio, lista de arquivos da conversa e avisos in-app, toast e push. A tela segue o design Lite atual: layout de conversas em três painéis, superfícies brancas, borda discreta, componentes compartilhados e adaptação a viewport estreito.

## Domínio e segurança

- Diretório: vínculos administrativos ativos do tenant atual (Direção, Gestão, Supervisão, Marketing, Financeiro, Operações e Suporte), excluindo corretores; identidade, papel e tenant sempre vêm da sessão/consulta do servidor.
- Conversa direta: um único thread para o par; cada participante pode iniciar.
- Grupo: criação exclusiva de director; participantes administrativos ativos do mesmo tenant.
- Mensagem: texto, anexo ou áudio persistido; auditoria registra o evento e os IDs, nunca o corpo.
- Anexo: prefixo próprio no R2 privado; upload valida conversa, tipo e tamanho no servidor; download confere membro atual e gera auditoria.
- Notificação: linha in-app, toast enquanto o app está aberto e Web Push pelo serviço existente; payload do push não contém o texto da mensagem.
- Governança: kill switch global feature_internal_team_chat_enabled, editável e auditado pelo Super-admin. A desativação bloqueia o módulo e preserva dados.

## Superfícies previstas

- Navegação: área Chat interno dentro do grupo Equipe, abaixo da área Equipe.
- Páginas: /chat-interno (lista/diretório) e /chat-interno/[conversationId] (conversa).
- APIs: iniciar conversa direta; criar/gerenciar grupo; enviar texto/arquivo/áudio; listar arquivos; marcar conversa lida; baixar arquivo privado.
- Administração: chave global na página de configurações do Super-admin.
- Banco: conversas, participantes, mensagens e anexos com tenant explícito e restrições de integridade.
- Notificações: categoria interna com preferência do canal push já usada pelo usuário.

## Estados e responsividade

Carregando/revalidação; diretório vazio; lista vazia; filtro sem resultado; conversa selecionada e não selecionada; envio pendente, concluído e erro com nova tentativa; arquivo em upload/indisponível; microfone sem suporte ou permissão; módulo desligado; acesso negado; painel de arquivos aberto/fechado. Em viewport estreito, lista, conversa e arquivos ocupam superfícies sequenciais sem overflow horizontal.

## Validação

A instalação de dependências não foi alterada. `npm run type-check`, `npm run agent:docs`, `npm run db:check`, `npm run check:motion` e ESLint direcionado passaram. Os diagnósticos arquitetural, de segurança e desempenho não identificaram bloqueios; o scanner de segurança não reconhece o `safeParse` Zod nos quatro handlers JSON e registrou falsos positivos, e os limites de tamanho reportam o módulo novo para avaliação futura. `npm run lint:encoding` encontrou mojibake preexistente em `docs/business-rules.md` e em dois testes fora desta mudança. `next build --webpack` compilou, mas o worker esgotou o heap de 4 GB durante a verificação final de tipos; o build Turbopack também não aceita o junction de `node_modules` deste worktree. Testes automatizados não foram executados. A revisão visual deve conferir desktop e 390 px sem avançar o gate global UX-M1.10. Evidência: `reports/agent/verification/2026-11-30-chat-interno.md`.

## Integração no Diretor Lite

Em 2026-11-30, envio solicitado por Vinicios para `feat/diretor-visual-lite`. O commit do chat foi aplicado sobre a ponta remota em worktree próprio. A migration `0248_broker_profiles_vinculo` foi preservada; o chat entra depois dela no journal, com índice 184 e timestamp original, sem modificar SQL já publicado. A revisão visual continua pendente pela indisponibilidade da porta 3005 registrada anteriormente.

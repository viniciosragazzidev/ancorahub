# Adiantamento por e-mail (04/12/2026)

Os pedidos que chegam em `adiantamentos@ancorasaude.com.br` viram solicitações de adiantamento no AncoraHub,
já na fila do Financeiro. Quando o financeiro decide, o sistema responde no mesmo e-mail.
Decisões: `docs/decision-log.md` (2026-12-04 - Adiantamento por e-mail).

## O que a tarefa faz

A cada 5 minutos, `/api/internal/jobs/advance-email` (Scheduled Task do Coolify):

1. Busca na caixa as mensagens da Entrada dos últimos 14 dias (`in:inbox newer_than:14d -from:me`).
2. Cada mensagem entra uma vez só na tabela `advance_email_imports` (chave: empresa + id da mensagem). Rodar de novo não duplica.
3. Lê o assunto e o corpo: código do corretor (o número junto de "corretor"/"corretora"; o número junto do supervisor não conta), nome e faixa de parcelas ("total", "1ª parcela", "1 a 3").
4. Separa os anexos (PDF ou foto; foto vira PDF): proposta, comprovante e boleto, pelo nome e depois pelo texto.
5. Acha o corretor pelo código (perfil, número no nome ou código ligado na produção importada) e, sem código, pelo nome.
6. Cria a solicitação pelo mesmo serviço do corretor: a IA lê a proposta e o comprovante, procura o lead e guarda o boleto.
   - Com a faixa de parcelas: entra em "Com o financeiro", aprovada pelo supervisor em nome de quem mandou o e-mail.
   - Sem a faixa: vai ao supervisor no sistema.
   - Faltou anexo, leitura ou dado: entra com "Precisa revisar" e o motivo.
   - Sem corretor: fica em "E-mails sem corretor", no topo de Financeiro › Solicitações; o financeiro escolhe e cria.
7. Quando o financeiro ou quem autoriza aprova (com a data), recusa ou devolve, a resposta sai na mesma conversa para quem mandou, com cópia para quem estava copiado.

## Ativar (nesta ordem)

1. **Banco:** rodar `drizzle/0256_advance_email_imports.sql` no `ancorahub-db`. Sem ela a tarefa responde `skipped: "table_missing"`.
2. **Google (TI):** criar a conta de serviço e liberar a delegação (abaixo). Guardar o JSON da chave.
3. **Coolify:** no serviço do CRM, criar a variável `GMAIL_SERVICE_ACCOUNT_JSON` com o JSON da chave (pode ser o texto puro ou em base64) e reimplantar.
4. **Super-admin:** em Configurações do sistema, editar `feature_advance_email_import`:
   ```json
   {"enabled":true,"tenantId":"<id da empresa Âncora>","mailbox":"adiantamentos@ancorasaude.com.br","reply":true,"query":"in:inbox newer_than:14d -from:me"}
   ```
   `reply:false` desliga só a resposta. `enabled:false` desliga tudo (a tarefa responde `skipped: "disabled"`).
5. **Coolify:** criar a Scheduled Task `*/5 * * * *` com o comando base de `coolify-scheduled-tasks.md` e o caminho `/api/internal/jobs/advance-email`.
6. **Teste:** mandar um e-mail real de teste para a caixa (3 PDFs, "antecipar total, corretor: <código>"). Em até 5 minutos ele aparece em Financeiro › Solicitações › "Para analisar", com o selo "Por e-mail". Chamar a rota de novo à mão deve responder `seen: 0` (não duplica).

## Passo a passo para a TI (Google Workspace)

Quem faz: administrador do Google Workspace de `ancorasaude.com.br`. Versão curta para enviar à TI, com a nota de segurança: `ti-liberar-gmail-adiantamentos.md`.

1. **Google Cloud Console** (console.cloud.google.com), num projeto da empresa:
   - APIs e serviços › Biblioteca › ativar **Gmail API**.
   - IAM e administrador › Contas de serviço › **Criar conta de serviço** (nome sugerido: `ancorahub-adiantamentos`). Sem papéis no projeto.
   - Na conta criada: Chaves › Adicionar chave › JSON. Baixar e entregar o arquivo por canal seguro (não por e-mail aberto).
   - Anotar o **ID do cliente** (número em "Detalhes" da conta de serviço).
2. **Admin Console** (admin.google.com) › Segurança › Controles de acesso e de dados › Controles de API › **Gerenciar delegação em todo o domínio** › Adicionar novo:
   - ID do cliente: o número anotado.
   - Escopos (exatamente estes dois, separados por vírgula):
     `https://www.googleapis.com/auth/gmail.readonly,https://www.googleapis.com/auth/gmail.send`
3. A caixa `adiantamentos@ancorasaude.com.br` precisa ser um usuário do Workspace (não só um grupo/alias). Se for grupo, criar o usuário ou indicar a caixa que recebe de fato e ajustar `mailbox` no passo 4.

A delegação pode levar alguns minutos para valer. Erro `unauthorized_client` na resposta da tarefa = a delegação ainda não está ativa ou os escopos não batem.

## Conferir

- Resposta da rota: `{"success":true,"seen":N,"imported":N,"needsReview":N,"ignored":N,"failed":N}`.
- `advance_email_imports`: uma linha por mensagem; `status` = `imported`, `needs_review`, `ignored` ou `failed` (3 tentativas; depois vai para "E-mails sem corretor").
- `erp_events`: `erp.request.email_imported` e `erp.request.email_replied`.
- `reply_status` na linha: `approved`, `refused`, `returned`, `off`, `no_credentials` ou `failed`.

## Rollback

`enabled:false` em `feature_advance_email_import` e desativar a tarefa no Coolify. As solicitações já criadas seguem no fluxo normal. A tabela pode ficar.

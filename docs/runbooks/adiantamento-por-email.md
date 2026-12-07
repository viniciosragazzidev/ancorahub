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
2. **Google (TI):** criar o cliente OAuth do AncoraHub (abaixo). Receber o ID do cliente e a chave secreta.
3. **Coolify:** no serviço do CRM, criar `GOOGLE_OAUTH_CLIENT_ID` e `GOOGLE_OAUTH_CLIENT_SECRET` e reimplantar. O token da conta conectada é guardado criptografado com `META_WHATSAPP_TOKEN_ENCRYPTION_KEY` (já existe; `GMAIL_TOKEN_ENCRYPTION_KEY` tem preferência se for criada).
4. **Super-admin:** em Configurações do sistema, editar `feature_advance_email_import`:
   ```json
   {"enabled":true,"tenantId":"<id da empresa Âncora>","mailbox":"adiantamentos@ancorasaude.com.br","reply":true,"query":"in:inbox newer_than:14d -from:me"}
   ```
   `reply:false` desliga só a resposta. `enabled:false` desliga tudo (a tarefa responde `skipped: "disabled"`).
5. **Coolify:** criar a Scheduled Task `*/5 * * * *` com o comando base de `coolify-scheduled-tasks.md` e o caminho `/api/internal/jobs/advance-email`.
6. **Financeiro:** em [Financeiro › Solicitações](https://crm.ancorasaude.cloud/financeiro/solicitacoes), clicar em **Conectar conta Google**, entrar com `adiantamentos@ancorasaude.com.br` e clicar em **Permitir** nas duas permissões. A linha passa a dizer "Caixa de adiantamentos conectada". A conta conectada vale no lugar do `mailbox` da configuração.
7. **Teste:** mandar um e-mail real de teste para a caixa (3 PDFs, "antecipar total, corretor: <código>"). Em até 5 minutos ele aparece em Financeiro › Solicitações › "Para analisar", com o selo "Por e-mail". Chamar a rota de novo à mão deve responder `seen: 0` (não duplica).

## Passo a passo para a TI (cliente OAuth)

Quem faz: alguém com acesso ao Google Cloud da organização `ancorasaude.com.br`. Versão para enviar à TI, com a nota de segurança: `ti-liberar-gmail-adiantamentos.md`.

1. **Google Cloud Console**, num projeto da organização: ativar a **Gmail API**.
2. **Google Auth Platform**: branding `AncoraHub`, público **Interno** (só contas da empresa; sem revisão do Google e sem expirar em 7 dias).
3. **Clientes › Criar cliente › Aplicativo da Web**, com o URI de redirecionamento `https://crm.ancorasaude.cloud/api/integrations/google/gmail/callback`.

Se o Google cortar o acesso (senha trocada, acesso removido na conta), a tarefa marca a conexão como cortada e a linha em Financeiro › Solicitações pede **Reconectar**. Os e-mails continuam na caixa e são lidos depois da reconexão.

**Reserva (versão de 04/12):** se `GMAIL_SERVICE_ACCOUNT_JSON` estiver configurada e nenhuma conta estiver conectada pelo botão, a tarefa usa a conta de serviço com delegação, como antes. Com a conta conectada, a delegação pode ser apagada no Admin Console.

## Conferir

- Resposta da rota: `{"success":true,"seen":N,"imported":N,"needsReview":N,"ignored":N,"failed":N}`.
- `advance_email_imports`: uma linha por mensagem; `status` = `imported`, `needs_review`, `ignored` ou `failed` (3 tentativas; depois vai para "E-mails sem corretor").
- `erp_events`: `erp.request.email_imported` e `erp.request.email_replied`.
- `reply_status` na linha: `approved`, `refused`, `returned`, `off`, `no_credentials` ou `failed`.
- Conexão: chave `advance_email_gmail_connection` em `system_settings` (e-mail, quem conectou, quando, `status` `active` ou `revoked`; o token vai criptografado).

## Rollback

`enabled:false` em `feature_advance_email_import` e desativar a tarefa no Coolify. As solicitações já criadas seguem no fluxo normal. A tabela pode ficar.

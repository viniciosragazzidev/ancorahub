# Adiantamento por e-mail

Os pedidos que chegam em `adiantamentos@ancorasaude.com.br` viram solicitações de adiantamento sozinhos. A tarefa
`/api/internal/jobs/advance-email` (a cada 5 min) lê a caixa pela Gmail API (conta de serviço com delegação, JWT
assinado com `node:crypto`, sem dependência nova), lê o texto por regra (código e nome do corretor, faixa de
parcelas), separa proposta, comprovante e boleto (foto vira PDF com `pdf-lib`) e cria a solicitação por
`createRequestFromEmail`, no mesmo serviço do corretor (leitura dos PDFs pela IA, lead, boleto, eventos, avisos).

- E-mail vale como aprovação do supervisor (decisão de 04/12/2026): com a faixa, entra em "Com o financeiro".
- Nada é descartado: "Precisa revisar" com o motivo; sem corretor, "E-mails sem corretor" na fila do Financeiro.
- Resposta na mesma conversa quando o financeiro ou quem autoriza decide (`replyToEmailOrigin` em `decideRequest`).
- Controle: `feature_advance_email_import` (desligado por padrão). Auditoria: `erp_events`.
- Migração `drizzle/0256_advance_email_imports.sql` (tabela nova, fora de `schema.ts`, como o boleto).
- Lite: selo "Por e-mail" / "Por e-mail · Precisa revisar" na fila e aviso com link no painel.

Código: `src/features/erp/requests/email-import/`. Runbook: `docs/runbooks/adiantamento-por-email.md`.

Validação de 04/12/2026: 28 testes novos (`email-import/*.test.ts`) e 127 testes de `erp/requests` e `live-status`
passaram, incluindo a comparação da tabela de tarefas com o runbook. ESLint sem avisos nos arquivos alterados.
TypeScript (8 GB) sem erros fora do cache antigo `.next/dev/types`. Não validado aqui: leitura real da caixa (falta a
conta de serviço da TI e a migração 0256 no banco de produção); o teste "e-mail real vira solicitação" fica para depois
da ativação, pelo passo 6 do runbook.

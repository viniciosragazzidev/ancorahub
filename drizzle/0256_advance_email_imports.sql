-- ERP › Solicitações (04/12/2026): adiantamento por e-mail. Cada mensagem lida da caixa adiantamentos@ vira uma
-- linha aqui, uma vez só (chave: empresa + id da mensagem no Gmail). Só aditiva: tabela nova.
-- Sem ela a tarefa responde `skipped: "table_missing"` e o resto das solicitações segue igual.
CREATE TABLE IF NOT EXISTS "advance_email_imports" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "gmail_message_id" text NOT NULL,
  "thread_id" text,
  "message_id_header" text,
  "references_header" text,
  "mailbox" text NOT NULL,
  "subject" text NOT NULL DEFAULT '',
  "from_email" text,
  "cc" text,
  "received_at" timestamptz,
  -- processing | imported | needs_review | failed
  "status" text NOT NULL DEFAULT 'processing',
  "review_reason" text,
  "request_id" text REFERENCES "commission_requests"("id") ON DELETE SET NULL,
  "broker_code" text,
  "attempts" integer NOT NULL DEFAULT 0,
  "last_error" text,
  "replied_at" timestamptz,
  "reply_status" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "advance_email_imports_message_unique" ON "advance_email_imports" ("tenant_id", "gmail_message_id");
CREATE INDEX IF NOT EXISTS "advance_email_imports_request_idx" ON "advance_email_imports" ("request_id") WHERE "request_id" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "advance_email_imports_review_idx" ON "advance_email_imports" ("tenant_id", "status", "created_at") WHERE "request_id" IS NULL;

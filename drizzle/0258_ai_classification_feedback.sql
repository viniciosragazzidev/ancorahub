-- Treinamento ativo da IA de atendimento, fase 1 (07/12/2026): correções das pessoas sobre a IA
-- (desfez, recusou, aceitou), com o que a IA disse e o motivo. Só aditiva: tabela nova.
-- Sem ela, Desfazer/Recusar/Mover seguem funcionando e a correção só vai para o log.
CREATE TABLE IF NOT EXISTS "ai_classification_feedback" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "lead_id" text NOT NULL REFERENCES "leads"("id") ON DELETE CASCADE,
  -- undone | rejected | accepted
  "decision" text NOT NULL,
  "reason_code" text,
  "reason_note" text,
  "ai_from_status" text,
  "ai_target_status" text,
  "ai_confidence" real,
  "ai_reason" text,
  "ai_evidence" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "ai_stage" text,
  "ai_summary" text,
  "ai_analyzed_at" timestamptz,
  "second_opinion" jsonb,
  "used_as_example" boolean NOT NULL DEFAULT false,
  "created_by" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "ai_classification_feedback_tenant_idx" ON "ai_classification_feedback" ("tenant_id", "created_at");
CREATE INDEX IF NOT EXISTS "ai_classification_feedback_lead_idx" ON "ai_classification_feedback" ("lead_id");

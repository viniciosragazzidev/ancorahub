-- Treinamento ativo da IA de atendimento, fase 2 (07/12/2026): fila de revisão e etapa certa nas correções.
-- Só aditiva. Sem ela a análise segue igual; a fila fica vazia e os exemplos não entram.
ALTER TABLE "ai_classification_feedback" ADD COLUMN IF NOT EXISTS "correct_status" text;

CREATE TABLE IF NOT EXISTS "ai_review_cases" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "lead_id" text NOT NULL REFERENCES "leads"("id") ON DELETE CASCADE,
  -- high_stakes_move | second_opinion_disagreed | routine_audit
  "trigger" text NOT NULL,
  -- pending | resolved
  "status" text NOT NULL DEFAULT 'pending',
  "auto_moved" boolean NOT NULL DEFAULT false,
  "ai_from_status" text,
  "ai_target_status" text,
  "ai_confidence" real,
  "ai_reason" text,
  "ai_evidence" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "ai_stage" text,
  "ai_summary" text,
  "second_opinion" jsonb,
  -- right | wrong
  "verdict" text,
  "correct_status" text,
  "reason_code" text,
  "reason_note" text,
  "resolved_by" text,
  "resolved_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "ai_review_cases_queue_idx" ON "ai_review_cases" ("tenant_id", "status", "created_at");
CREATE UNIQUE INDEX IF NOT EXISTS "ai_review_cases_one_open_per_lead" ON "ai_review_cases" ("lead_id") WHERE "status" = 'pending';

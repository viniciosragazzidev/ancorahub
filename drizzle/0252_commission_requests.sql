-- ERP › Solicitações (03/12/2026): o corretor pede comissão ou adiantamento com a proposta e o comprovante em PDF.
-- Supervisor aprova ou devolve; financeiro aprova com previsão de pagamento, devolve ou pede autorização ao gerente.
-- Só aditiva: duas tabelas novas. Sem elas as telas avisam que falta rodar esta migração e o resto segue igual.
CREATE TABLE IF NOT EXISTS "commission_requests" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "broker_id" text NOT NULL REFERENCES "user"("id"),
  "supervisor_id" text REFERENCES "user"("id") ON DELETE SET NULL,
  "branch_id" text REFERENCES "branches"("id") ON DELETE SET NULL,
  "kind" text NOT NULL DEFAULT 'advance',
  "status" text NOT NULL DEFAULT 'draft',
  "lead_id" text REFERENCES "leads"("id") ON DELETE SET NULL,
  "client_id" text REFERENCES "clients"("id") ON DELETE SET NULL,
  "sale_id" text REFERENCES "sales"("id") ON DELETE SET NULL,
  "lead_link" text,
  "client_name" text NOT NULL DEFAULT '',
  "proposal_key" text,
  "proposal_name" text,
  "proof_key" text,
  "proof_name" text,
  "extracted" jsonb,
  "reviewed" jsonb,
  "amount_cents" bigint NOT NULL DEFAULT 0,
  "payment_due_date" date,
  "paid_at" timestamptz,
  "authorizer_role" text,
  "returned_category" text,
  "returned_reason" text,
  "returned_stage" text,
  "sale_error" text,
  "version" integer NOT NULL DEFAULT 1,
  "submitted_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "commission_requests_kind_check" CHECK ("kind" IN ('advance', 'commission')),
  CONSTRAINT "commission_requests_status_check" CHECK ("status" IN ('draft', 'supervisor_review', 'finance_review', 'manager_review', 'approved', 'paid', 'returned', 'cancelled')),
  CONSTRAINT "commission_requests_amount_check" CHECK ("amount_cents" >= 0 AND "amount_cents" <= 100000000000)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "commission_requests_tenant_status_idx" ON "commission_requests" ("tenant_id", "status", "submitted_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "commission_requests_tenant_due_idx" ON "commission_requests" ("tenant_id", "payment_due_date") WHERE "payment_due_date" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "commission_requests_supervisor_idx" ON "commission_requests" ("tenant_id", "supervisor_id", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "commission_requests_broker_idx" ON "commission_requests" ("tenant_id", "broker_id", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "commission_request_events" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "request_id" text NOT NULL REFERENCES "commission_requests"("id") ON DELETE CASCADE,
  "actor_id" text NOT NULL REFERENCES "user"("id"),
  "stage" text NOT NULL,
  "action" text NOT NULL,
  "category" text,
  "reason" text,
  "payment_due_date" date,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "commission_request_events_request_idx" ON "commission_request_events" ("request_id", "created_at");

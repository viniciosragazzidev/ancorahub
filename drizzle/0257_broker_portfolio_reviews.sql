-- Carteira do corretor (07/12/2026): "Marcar como conferido" em Em análise do supervisor.
-- Uma linha por lead e motivo; a conferência vale até aparecer um sinal mais novo.
CREATE TABLE IF NOT EXISTS "broker_portfolio_reviews" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL,
  "lead_id" text NOT NULL,
  "broker_id" text NOT NULL,
  "reason" text NOT NULL,
  "checked_by" text NOT NULL,
  "checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "broker_portfolio_reviews_lead_reason_idx" ON "broker_portfolio_reviews" ("tenant_id", "lead_id", "reason");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "broker_portfolio_reviews_broker_idx" ON "broker_portfolio_reviews" ("tenant_id", "broker_id");

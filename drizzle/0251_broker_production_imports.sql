-- Financeiro › Produção (02/12/2026): produção mensal por corretor importada de planilha (CSV), sem lead.
-- Só aditiva: três tabelas novas. Sem elas a tela avisa que falta rodar esta migração e o resto segue igual.
CREATE TABLE IF NOT EXISTS "broker_production_imports" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "competence" text NOT NULL,
  "file_name" text NOT NULL,
  "sha256" text NOT NULL,
  "row_count" integer NOT NULL DEFAULT 0,
  "linked_count" integer NOT NULL DEFAULT 0,
  "monthly_cents" bigint NOT NULL DEFAULT 0,
  "contracts" integer NOT NULL DEFAULT 0,
  "lives" integer NOT NULL DEFAULT 0,
  "status" text NOT NULL DEFAULT 'active',
  "created_by" text NOT NULL REFERENCES "user"("id"),
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "broker_production_imports_tenant_competence_idx" ON "broker_production_imports" ("tenant_id", "competence", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "broker_production_entries" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "import_id" text NOT NULL REFERENCES "broker_production_imports"("id") ON DELETE CASCADE,
  "competence" text NOT NULL,
  "external_code" text NOT NULL,
  "external_name" text NOT NULL,
  "supervisor_code" text,
  "supervisor_name" text,
  "broker_id" text REFERENCES "user"("id") ON DELETE SET NULL,
  "monthly_cents" bigint NOT NULL DEFAULT 0,
  "taxes_cents" bigint NOT NULL DEFAULT 0,
  "contracts" integer NOT NULL DEFAULT 0,
  "lives" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "broker_production_entries_tenant_competence_code_unique" ON "broker_production_entries" ("tenant_id", "competence", "external_code");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "broker_production_entries_tenant_broker_idx" ON "broker_production_entries" ("tenant_id", "broker_id", "competence");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "broker_external_codes" (
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "code" text NOT NULL,
  "broker_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "updated_by" text REFERENCES "user"("id") ON DELETE SET NULL,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("tenant_id", "code")
);

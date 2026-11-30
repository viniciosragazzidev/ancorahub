-- IA › Agentes (30/11/2026): agentes personalizados por função, versões, atribuições com regra de entrada, a versão
-- de cada conversa do Atendimento e os eventos de uso e falha (volta automática e vigia de silêncio).
-- Só aditiva: cria tabelas novas e não altera nenhuma existente. O código funciona antes desta migration (a tela
-- avisa "Falta atualizar o banco" e a IA segue o padrão atual).
CREATE TABLE IF NOT EXISTS "ai_agent_models" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "function_key" text NOT NULL,
  "name" text NOT NULL,
  "color" text NOT NULL DEFAULT 'blue',
  "description" text,
  "based_on" text,
  "status" text NOT NULL DEFAULT 'active',
  "created_by" text REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ai_agent_models_status_check" CHECK ("status" IN ('active', 'archived')),
  CONSTRAINT "ai_agent_models_name_check" CHECK (char_length(trim("name")) BETWEEN 1 AND 60)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_agent_models_tenant_idx" ON "ai_agent_models" ("tenant_id", "status", "function_key");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ai_agent_model_versions" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "model_id" text NOT NULL REFERENCES "ai_agent_models"("id") ON DELETE CASCADE,
  "version_number" integer NOT NULL,
  "status" text NOT NULL DEFAULT 'DRAFT',
  "config" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "test_report" jsonb,
  "created_by" text REFERENCES "user"("id") ON DELETE SET NULL,
  "published_by" text REFERENCES "user"("id") ON DELETE SET NULL,
  "published_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ai_agent_model_versions_status_check" CHECK ("status" IN ('DRAFT', 'PUBLISHED', 'SUPERSEDED', 'DISCARDED')),
  CONSTRAINT "ai_agent_model_versions_number_unique" UNIQUE ("model_id", "version_number")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_agent_model_versions_tenant_model_idx" ON "ai_agent_model_versions" ("tenant_id", "model_id", "status");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ai_agent_model_versions_one_published" ON "ai_agent_model_versions" ("model_id") WHERE "status" = 'PUBLISHED';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ai_agent_model_versions_one_draft" ON "ai_agent_model_versions" ("model_id") WHERE "status" = 'DRAFT';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ai_agent_assignments" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "function_key" text NOT NULL,
  "model_id" text NOT NULL REFERENCES "ai_agent_models"("id") ON DELETE CASCADE,
  "rules" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "priority" integer NOT NULL DEFAULT 10,
  "active" boolean NOT NULL DEFAULT true,
  "updated_by" text REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_agent_assignments_lookup_idx" ON "ai_agent_assignments" ("tenant_id", "function_key", "active");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ai_agent_conversation_pins" (
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "function_key" text NOT NULL,
  "conversation_key" text NOT NULL,
  "version_id" text NOT NULL REFERENCES "ai_agent_model_versions"("id") ON DELETE CASCADE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("tenant_id", "function_key", "conversation_key")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_agent_conversation_pins_version_idx" ON "ai_agent_conversation_pins" ("tenant_id", "version_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ai_agent_events" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "function_key" text NOT NULL,
  "model_id" text,
  "version_id" text,
  "kind" text NOT NULL,
  "detail" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_agent_events_version_idx" ON "ai_agent_events" ("tenant_id", "version_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_agent_events_kind_idx" ON "ai_agent_events" ("tenant_id", "kind", "created_at");

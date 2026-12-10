-- Prospecção ativa de empresas para plano PME (10/12/2026). Só aditiva: sem ela a tela /marketing/prospeccao
-- mostra que falta a migração e nada mais muda.
CREATE TABLE IF NOT EXISTS "prospecting_campaigns" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "prompt" text NOT NULL DEFAULT '',
  -- { ramos: string[], bairros: string[], size: "up_to_9" | "5_to_49" | "all", onlyEligible: boolean }
  "filters" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "credit_limit" integer NOT NULL DEFAULT 200,
  "credits_spent" integer NOT NULL DEFAULT 0,
  -- searching | ready | paused | failed | closed
  "status" text NOT NULL DEFAULT 'searching',
  -- { queries: string[], queriesDone: string[], failures: number, sitesTotal: number, sitesDone: number }
  "progress" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "error" text,
  "paused_at" timestamptz,
  "created_by" text,
  "closed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "prospecting_campaigns_tenant_idx" ON "prospecting_campaigns" ("tenant_id", "created_at");
CREATE INDEX IF NOT EXISTS "prospecting_campaigns_status_idx" ON "prospecting_campaigns" ("status");

CREATE TABLE IF NOT EXISTS "prospecting_targets" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "campaign_id" text NOT NULL REFERENCES "prospecting_campaigns"("id") ON DELETE CASCADE,
  "place_id" text NOT NULL,
  "name" text NOT NULL,
  "bairro" text,
  "ramo" text,
  "address" text,
  "phone" text,
  "whatsapp" text,
  "email" text,
  "website" text,
  "review_count" integer,
  -- pending | done
  "enrichment" text NOT NULL DEFAULT 'pending',
  "site_read" boolean NOT NULL DEFAULT false,
  "cnpj" text,
  "cnpj_source" text,
  "company" jsonb,
  "hiring" boolean NOT NULL DEFAULT false,
  "plan_benefit" boolean NOT NULL DEFAULT false,
  "score" integer NOT NULL DEFAULT 0,
  -- abordar | revisar | descartar
  "band" text NOT NULL DEFAULT 'revisar',
  "reasons" jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- to_approve | approved | in_conversation | interested | closed
  "stage" text NOT NULL DEFAULT 'to_approve',
  -- discarded | opt_out | ineligible | already_lead | remind_later | out_of_profile
  "closed_reason" text,
  "remind_at" timestamptz,
  "lead_id" text,
  "decided_by" text,
  "decided_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "prospecting_targets_campaign_place" ON "prospecting_targets" ("campaign_id", "place_id");
CREATE INDEX IF NOT EXISTS "prospecting_targets_stage_idx" ON "prospecting_targets" ("tenant_id", "campaign_id", "stage");
CREATE INDEX IF NOT EXISTS "prospecting_targets_enrichment_idx" ON "prospecting_targets" ("campaign_id", "enrichment");

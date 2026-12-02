-- Marketing › Desempenho (02/12/2026): gasto diário de cada anúncio da Meta, lido do /insights na sincronização.
-- Só aditiva: cria uma tabela nova. Sem ela a tela mostra "Sem dado" no investimento e o resto segue funcionando.
CREATE TABLE IF NOT EXISTS "meta_ad_spend_daily" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "ad_account_id" text NOT NULL,
  "campaign_id" text NOT NULL,
  "ad_set_id" text,
  "ad_id" text NOT NULL,
  "date" date NOT NULL,
  "spend" numeric(14, 2) NOT NULL DEFAULT 0,
  "impressions" integer NOT NULL DEFAULT 0,
  "clicks" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "meta_ad_spend_daily_tenant_ad_date_unique" ON "meta_ad_spend_daily" ("tenant_id", "ad_id", "date");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "meta_ad_spend_daily_tenant_date_idx" ON "meta_ad_spend_daily" ("tenant_id", "date", "campaign_id");

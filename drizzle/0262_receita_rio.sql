-- Base da Receita Federal da cidade do Rio (10/12/2026) para a Prospecção achar o CNPJ pelo CEP e pelo nome,
-- ou pelo telefone, como no piloto. Só estabelecimentos ativos. Dado público, sem empresa (tenant):
-- é a mesma base para todos. Recarregada por scripts/prospeccao/importar-receita.mjs a cada mês.
CREATE TABLE IF NOT EXISTS "receita_rio_establishments" (
  "cnpj" text PRIMARY KEY NOT NULL,
  "trade_name" text,
  "cep" text,
  -- últimos 10 dígitos dos telefones cadastrados (DDD + número)
  "phone1" text,
  "phone2" text,
  "opened_at" date,
  "cnae" text,
  "loaded_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "receita_rio_cep_idx" ON "receita_rio_establishments" ("cep");
CREATE INDEX IF NOT EXISTS "receita_rio_phone1_idx" ON "receita_rio_establishments" ("phone1") WHERE "phone1" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "receita_rio_phone2_idx" ON "receita_rio_establishments" ("phone2") WHERE "phone2" IS NOT NULL;

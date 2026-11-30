-- Vínculo do corretor (30/11/2026, regras de adiantamento): interno ou externo decide quais regras valem para ele.
-- Aditiva: só cria a coluna, sem valor padrão. Sem ela, o código trata todo corretor como sem vínculo
-- (só valem as regras para todos os corretores) e nada quebra (confere em information_schema antes de usar).
ALTER TABLE broker_profiles ADD COLUMN IF NOT EXISTS vinculo text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'broker_profiles_vinculo_check') THEN
    ALTER TABLE broker_profiles ADD CONSTRAINT broker_profiles_vinculo_check CHECK (vinculo IS NULL OR vinculo IN ('interno', 'externo'));
  END IF;
END $$;

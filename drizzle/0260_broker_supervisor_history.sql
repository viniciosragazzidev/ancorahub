-- Histórico de supervisores do corretor (10/12/2026): cada troca de tenant_memberships.supervisor_id vira um
-- período (supervisor, início, fim). Quem grava é o próprio banco, para nenhum caminho de troca ficar de fora
-- (convite, link de cadastro, transferência, definição da equipe, troca de unidade, remoção).
-- Só aditiva. Sem ela, o perfil do corretor mostra só o supervisor atual, como antes.
CREATE TABLE IF NOT EXISTS "broker_supervisor_history" (
  "id" text PRIMARY KEY NOT NULL DEFAULT gen_random_uuid()::text,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "broker_user_id" text NOT NULL,
  "supervisor_id" text NOT NULL,
  "started_at" timestamptz NOT NULL DEFAULT now(),
  "ended_at" timestamptz,
  -- Quem fez a troca, quando o app informa (set_config('app.actor_user_id', ..., true)); null quando não informa.
  "changed_by" text,
  -- true: período aberto na criação desta tabela; o início real é anterior e não é conhecido.
  "backfilled" boolean NOT NULL DEFAULT false
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "broker_supervisor_history_broker_idx" ON "broker_supervisor_history" ("tenant_id", "broker_user_id", "started_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "broker_supervisor_history_one_open" ON "broker_supervisor_history" ("tenant_id", "broker_user_id") WHERE "ended_at" IS NULL;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION broker_supervisor_history_track() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  previous_supervisor text;
  next_supervisor text;
  actor text := NULLIF(current_setting('app.actor_user_id', true), '');
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.role = 'broker' THEN previous_supervisor := OLD.supervisor_id; END IF;
  IF NEW.role = 'broker' THEN next_supervisor := NEW.supervisor_id; END IF;
  IF previous_supervisor IS NOT DISTINCT FROM next_supervisor THEN RETURN NEW; END IF;
  UPDATE broker_supervisor_history SET ended_at = now()
    WHERE tenant_id = NEW.tenant_id AND broker_user_id = NEW.user_id AND ended_at IS NULL;
  IF next_supervisor IS NOT NULL THEN
    INSERT INTO broker_supervisor_history (tenant_id, broker_user_id, supervisor_id, started_at, changed_by)
      VALUES (NEW.tenant_id, NEW.user_id, next_supervisor, now(), actor);
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS broker_supervisor_history_track ON tenant_memberships;
--> statement-breakpoint
CREATE TRIGGER broker_supervisor_history_track
  AFTER INSERT OR UPDATE OF supervisor_id, role ON tenant_memberships
  FOR EACH ROW EXECUTE FUNCTION broker_supervisor_history_track();
--> statement-breakpoint
INSERT INTO broker_supervisor_history (tenant_id, broker_user_id, supervisor_id, started_at, backfilled)
  SELECT m.tenant_id, m.user_id, m.supervisor_id, now(), true
  FROM tenant_memberships m
  WHERE m.role = 'broker' AND m.supervisor_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM broker_supervisor_history h WHERE h.tenant_id = m.tenant_id AND h.broker_user_id = m.user_id AND h.ended_at IS NULL);

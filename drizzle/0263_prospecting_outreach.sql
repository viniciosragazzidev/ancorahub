-- Abordagem da Sasá na Prospecção (11/12/2026): a Sasá escreve pelo WhatsApp da empresa (WAHA) para as
-- empresas aprovadas, conversa com IA e marca reunião; o diretor escolhe quem atende.
ALTER TABLE "prospecting_campaigns" ADD COLUMN IF NOT EXISTS "outreach" jsonb;

ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "contact_phone" text;
-- queued | sent | reminded | replied | failed
ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "outreach_status" text;
ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "outreach_error" text;
ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "first_sent_at" timestamptz;
ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "reminded_at" timestamptz;
ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "last_message_at" timestamptz;
ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "last_message_preview" text;
ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "last_inbound_at" timestamptz;
ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "reply_due_at" timestamptz;
-- wants_person | reschedule | ai_down
ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "alert" text;
ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "alert_at" timestamptz;
ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "taken_over_by" text;
ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "taken_over_at" timestamptz;
ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "meeting" jsonb;
ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "meeting_owner_id" text;
ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "meeting_confirmed_by" text;
ALTER TABLE "prospecting_targets" ADD COLUMN IF NOT EXISTS "meeting_confirmed_at" timestamptz;
CREATE INDEX IF NOT EXISTS "prospecting_targets_reply_due_idx" ON "prospecting_targets" ("reply_due_at") WHERE "reply_due_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "prospecting_targets_contact_idx" ON "prospecting_targets" ("tenant_id", "contact_phone") WHERE "contact_phone" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "prospecting_messages" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id"),
  "target_id" text NOT NULL REFERENCES "prospecting_targets"("id") ON DELETE CASCADE,
  -- in | out
  "direction" text NOT NULL,
  -- sasa | empresa | user:<id>
  "author" text NOT NULL,
  -- first | reminder | reply | human | system
  "kind" text NOT NULL DEFAULT 'reply',
  "body" text NOT NULL,
  "provider_message_id" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "prospecting_messages_target_idx" ON "prospecting_messages" ("target_id", "created_at");
CREATE UNIQUE INDEX IF NOT EXISTS "prospecting_messages_provider_unique" ON "prospecting_messages" ("tenant_id", "provider_message_id") WHERE "provider_message_id" IS NOT NULL;

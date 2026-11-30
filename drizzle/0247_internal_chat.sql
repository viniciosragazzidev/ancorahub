CREATE TABLE IF NOT EXISTS "internal_chat_conversations" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "type" text NOT NULL DEFAULT 'direct',
  "name" text,
  "direct_key" text,
  "created_by" text NOT NULL REFERENCES "user"("id"),
  "last_message_at" timestamptz NOT NULL DEFAULT now(),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "internal_chat_conversations_type_check" CHECK ("type" IN ('direct', 'group')),
  CONSTRAINT "internal_chat_conversations_name_check" CHECK ("name" IS NULL OR char_length(trim("name")) BETWEEN 1 AND 80),
  CONSTRAINT "internal_chat_conversation_tenant_id_unique" UNIQUE ("id", "tenant_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "internal_chat_conversation_direct_key_unique" ON "internal_chat_conversations" ("tenant_id", "direct_key") WHERE "direct_key" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "internal_chat_conversation_recent_idx" ON "internal_chat_conversations" ("tenant_id", "last_message_at" DESC);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "internal_chat_members" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL,
  "conversation_id" text NOT NULL,
  "user_id" text NOT NULL,
  "added_by" text NOT NULL,
  "joined_at" timestamptz NOT NULL DEFAULT now(),
  "removed_at" timestamptz,
  "last_read_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "internal_chat_member_conversation_tenant_fk" FOREIGN KEY ("conversation_id", "tenant_id") REFERENCES "internal_chat_conversations"("id", "tenant_id") ON DELETE CASCADE,
  CONSTRAINT "internal_chat_member_membership_fk" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "tenant_memberships"("tenant_id", "user_id") ON DELETE CASCADE,
  CONSTRAINT "internal_chat_member_added_by_membership_fk" FOREIGN KEY ("tenant_id", "added_by") REFERENCES "tenant_memberships"("tenant_id", "user_id") ON DELETE CASCADE,
  CONSTRAINT "internal_chat_member_unique" UNIQUE ("tenant_id", "conversation_id", "user_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "internal_chat_member_user_idx" ON "internal_chat_members" ("tenant_id", "user_id", "removed_at");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "internal_chat_messages" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL,
  "conversation_id" text NOT NULL,
  "sender_user_id" text NOT NULL,
  "kind" text NOT NULL DEFAULT 'text',
  "body" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "internal_chat_message_kind_check" CHECK ("kind" IN ('text', 'file', 'audio')),
  CONSTRAINT "internal_chat_message_body_length_check" CHECK ("body" IS NULL OR char_length("body") <= 10000),
  CONSTRAINT "internal_chat_message_tenant_id_unique" UNIQUE ("id", "tenant_id"),
  CONSTRAINT "internal_chat_message_conversation_tenant_fk" FOREIGN KEY ("conversation_id", "tenant_id") REFERENCES "internal_chat_conversations"("id", "tenant_id") ON DELETE CASCADE,
  CONSTRAINT "internal_chat_message_sender_membership_fk" FOREIGN KEY ("tenant_id", "sender_user_id") REFERENCES "tenant_memberships"("tenant_id", "user_id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "internal_chat_message_conversation_created_idx" ON "internal_chat_messages" ("tenant_id", "conversation_id", "created_at");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "internal_chat_attachments" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL,
  "conversation_id" text NOT NULL,
  "message_id" text NOT NULL,
  "uploaded_by" text NOT NULL,
  "storage_key" text NOT NULL UNIQUE,
  "filename" text NOT NULL,
  "mime_type" text NOT NULL,
  "size_bytes" bigint NOT NULL,
  "checksum_sha256" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "internal_chat_attachment_size_check" CHECK ("size_bytes" BETWEEN 1 AND 26214400),
  CONSTRAINT "internal_chat_attachment_conversation_tenant_fk" FOREIGN KEY ("conversation_id", "tenant_id") REFERENCES "internal_chat_conversations"("id", "tenant_id") ON DELETE CASCADE,
  CONSTRAINT "internal_chat_attachment_message_tenant_fk" FOREIGN KEY ("message_id", "tenant_id") REFERENCES "internal_chat_messages"("id", "tenant_id") ON DELETE CASCADE,
  CONSTRAINT "internal_chat_attachment_uploader_membership_fk" FOREIGN KEY ("tenant_id", "uploaded_by") REFERENCES "tenant_memberships"("tenant_id", "user_id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "internal_chat_attachment_conversation_idx" ON "internal_chat_attachments" ("tenant_id", "conversation_id", "created_at" DESC);

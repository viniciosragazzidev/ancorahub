import "server-only";

import { and, count, eq, gt, isNull, ne, or } from "drizzle-orm";

import { getFeatureFlag } from "@/features/system-settings/queries";
import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";
import { FEATURE_FLAGS } from "@/shared/feature-flags/catalog";

import { isInternalChatReady } from "./readiness";

const CHAT_ROLES = new Set(["director", "manager", "supervisor"]);
const CHAT_JOB_TITLES = new Set(["marketing", "finance", "operations", "support"]);

/**
 * Mensagens do chat interno ainda não lidas por quem pede (contador do rail, 30/11/2026). Barato e seguro: sem a
 * chave, sem as tabelas (SQL 0247) ou fora da equipe administrativa, zero sem consultar as tabelas do chat.
 * A permissão fina (`acessar_chat_interno`) segue na tela; aqui só conta o que a pessoa já recebe como membro ativo.
 */
export async function countInternalChatUnread(context: Pick<TenantContext, "tenantId" | "userId" | "role" | "jobTitle" | "viewAs">) {
  if (context.viewAs) return 0;
  if (!CHAT_ROLES.has(context.role) && !CHAT_JOB_TITLES.has(context.jobTitle ?? "")) return 0;
  if ((await getFeatureFlag(FEATURE_FLAGS.INTERNAL_TEAM_CHAT).catch(() => "false")) !== "true") return 0;
  if (!(await isInternalChatReady())) return 0;
  const [row] = await getDatabase()
    .select({ value: count() })
    .from(schema.internalChatMessages)
    .innerJoin(schema.internalChatMembers, and(
      eq(schema.internalChatMembers.tenantId, schema.internalChatMessages.tenantId),
      eq(schema.internalChatMembers.conversationId, schema.internalChatMessages.conversationId),
    ))
    .where(and(
      eq(schema.internalChatMessages.tenantId, context.tenantId),
      eq(schema.internalChatMembers.userId, context.userId),
      isNull(schema.internalChatMembers.removedAt),
      ne(schema.internalChatMessages.senderUserId, context.userId),
      or(
        isNull(schema.internalChatMembers.lastReadAt),
        gt(schema.internalChatMessages.createdAt, schema.internalChatMembers.lastReadAt),
      ),
    ));
  return Number(row?.value ?? 0);
}

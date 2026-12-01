import "server-only";

import { randomUUID } from "node:crypto";
import { and, count, desc, eq, gt, inArray, isNull, ne, or } from "drizzle-orm";

import { getEffectiveAccess } from "@/features/custom-roles/service";
import { getFeatureFlag } from "@/features/system-settings/queries";
import { FEATURE_FLAGS } from "@/shared/feature-flags/catalog";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { AuthorizationError } from "@/shared/auth/errors";
import { getDatabase, schema } from "@/shared/db";
import type { TenantRole } from "@/shared/db/schema";
import { publishInAppNotification, sendNotificationToUser } from "@/features/notifications/send-push-helper";
import { publishDomainInvalidation } from "@/features/notifications/realtime-sync";

import { isInternalChatReady } from "./readiness";

/** Por que o chat está fora: pausado pela chave da plataforma ou sem as tabelas no banco (SQL 0247 ainda não aplicado). */
export type InternalChatUnavailableReason = "paused" | "not_ready" | "view_as";

export class InternalChatError extends Error {
  constructor(message: string, readonly status: number = 400, readonly reason?: InternalChatUnavailableReason) {
    super(message);
    this.name = "InternalChatError";
  }
}

const INTERNAL_CHAT_ROLES = ["director", "manager", "supervisor"] as const;
const INTERNAL_CHAT_JOB_TITLES = ["marketing", "finance", "operations", "support"] as const;

function isInternalChatCandidate(role: TenantRole, jobTitle: string) {
  return INTERNAL_CHAT_ROLES.some((candidate) => candidate === role)
    || INTERNAL_CHAT_JOB_TITLES.some((candidate) => candidate === jobTitle);
}

async function canAccessInternalChatMember(input: { tenantId: string; role: TenantRole; jobTitle: string; customRoleId: string | null }) {
  if (!isInternalChatCandidate(input.role, input.jobTitle)) return false;
  // Supervisor (1/12/2026, pedido do diretor): o Chat interno vale para todo supervisor, com ou sem cargo.
  if (input.role === "supervisor") return true;
  return (await getEffectiveAccess(input)).capabilities.has("acessar_chat_interno");
}

function isPresent<T>(value: T | null): value is T {
  return value !== null;
}

export async function requireInternalChatAccess(options?: { directorOnly?: boolean }) {
  const context = await getRequiredTenantContext();
  if (context.viewAs) throw new AuthorizationError("O chat interno não está disponível ao visualizar como outra pessoa.");
  if (options?.directorOnly && context.role !== "director") throw new AuthorizationError("Somente a direção pode gerenciar grupos.");
  const flag = await getFeatureFlag(FEATURE_FLAGS.INTERNAL_TEAM_CHAT).catch(() => "false");
  if (flag !== "true") throw new InternalChatError("O chat interno está temporariamente indisponível.", 503, "paused");
  // Antes do SQL 0247 no banco, nenhuma consulta às tabelas do chat roda (30/11/2026).
  if (!(await isInternalChatReady())) throw new InternalChatError("O chat interno ainda está sendo preparado.", 503, "not_ready");
  if (!await canAccessInternalChatMember({ ...context, customRoleId: context.customRoleId ?? null })) throw new AuthorizationError("O chat interno é exclusivo da equipe administrativa.");
  const [membership] = await getDatabase()
    .select({ id: schema.tenantMemberships.id })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
    .where(and(
      eq(schema.tenantMemberships.tenantId, context.tenantId),
      eq(schema.tenantMemberships.userId, context.userId),
      eq(schema.tenantMemberships.status, "active"),
      eq(schema.user.status, "active"),
      or(
        inArray(schema.tenantMemberships.role, INTERNAL_CHAT_ROLES),
        inArray(schema.tenantMemberships.jobTitle, INTERNAL_CHAT_JOB_TITLES),
      ),
    ))
    .limit(1);
  if (!membership) throw new AuthorizationError("Sua participação administrativa não está ativa.");
  return context;
}

export async function requireConversationMember(conversationId: string) {
  const context = await requireInternalChatAccess();
  const [membership] = await getDatabase()
    .select({
      memberId: schema.internalChatMembers.id,
      conversationId: schema.internalChatConversations.id,
      type: schema.internalChatConversations.type,
      name: schema.internalChatConversations.name,
      lastReadAt: schema.internalChatMembers.lastReadAt,
    })
    .from(schema.internalChatMembers)
    .innerJoin(
      schema.internalChatConversations,
      and(
        eq(schema.internalChatConversations.id, schema.internalChatMembers.conversationId),
        eq(schema.internalChatConversations.tenantId, schema.internalChatMembers.tenantId),
      ),
    )
    .where(and(
      eq(schema.internalChatMembers.tenantId, context.tenantId),
      eq(schema.internalChatMembers.conversationId, conversationId),
      eq(schema.internalChatMembers.userId, context.userId),
      isNull(schema.internalChatMembers.removedAt),
    ))
    .limit(1);
  if (!membership) throw new InternalChatError("Conversa não encontrada.", 404);
  return { context, membership };
}

export async function getInternalChatHome() {
  const context = await requireInternalChatAccess();
  const db = getDatabase();
  const contacts = await db
    .select({
      userId: schema.tenantMemberships.userId,
      name: schema.user.name,
      email: schema.user.email,
      image: schema.user.image,
      role: schema.tenantMemberships.role,
      jobTitle: schema.tenantMemberships.jobTitle,
      customRoleId: schema.tenantMemberships.customRoleId,
      availabilityStatus: schema.tenantMemberships.availabilityStatus,
    })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
    .where(and(
      eq(schema.tenantMemberships.tenantId, context.tenantId),
      eq(schema.tenantMemberships.status, "active"),
      eq(schema.user.status, "active"),
      or(
        inArray(schema.tenantMemberships.role, INTERNAL_CHAT_ROLES),
        inArray(schema.tenantMemberships.jobTitle, INTERNAL_CHAT_JOB_TITLES),
      ),
    ))
    .orderBy(schema.user.name);
  const authorizedContacts = (await Promise.all(contacts.map(async ({ customRoleId, ...contact }) => (
    await canAccessInternalChatMember({ ...contact, tenantId: context.tenantId, customRoleId }) ? contact : null
  )))).filter(isPresent);
  await db.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "internal_chat_directory", entidadeId: context.userId, acao: "directory.viewed", metadata: { tenantId: context.tenantId } });

  const memberships = await db
    .select({
      conversationId: schema.internalChatConversations.id,
      type: schema.internalChatConversations.type,
      name: schema.internalChatConversations.name,
      lastMessageAt: schema.internalChatConversations.lastMessageAt,
      lastReadAt: schema.internalChatMembers.lastReadAt,
    })
    .from(schema.internalChatMembers)
    .innerJoin(
      schema.internalChatConversations,
      and(
        eq(schema.internalChatConversations.id, schema.internalChatMembers.conversationId),
        eq(schema.internalChatConversations.tenantId, schema.internalChatMembers.tenantId),
      ),
    )
    .where(and(
      eq(schema.internalChatMembers.tenantId, context.tenantId),
      eq(schema.internalChatMembers.userId, context.userId),
      isNull(schema.internalChatMembers.removedAt),
    ))
    .orderBy(desc(schema.internalChatConversations.lastMessageAt));

  const ids = memberships.map((item) => item.conversationId);
  const [otherMemberRows, latestMessages, unreadRows] = ids.length
    ? await Promise.all([
        db.select({
          conversationId: schema.internalChatMembers.conversationId,
          userId: schema.internalChatMembers.userId,
          name: schema.user.name,
          image: schema.user.image,
          role: schema.tenantMemberships.role,
          jobTitle: schema.tenantMemberships.jobTitle,
          customRoleId: schema.tenantMemberships.customRoleId,
        })
          .from(schema.internalChatMembers)
          .innerJoin(schema.tenantMemberships, and(
            eq(schema.tenantMemberships.tenantId, schema.internalChatMembers.tenantId),
            eq(schema.tenantMemberships.userId, schema.internalChatMembers.userId),
            eq(schema.tenantMemberships.status, "active"),
          ))
          .innerJoin(schema.user, and(
            eq(schema.user.id, schema.internalChatMembers.userId),
            eq(schema.user.status, "active"),
          ))
          .where(and(
            eq(schema.internalChatMembers.tenantId, context.tenantId),
            inArray(schema.internalChatMembers.conversationId, ids),
            isNull(schema.internalChatMembers.removedAt),
            or(
              inArray(schema.tenantMemberships.role, INTERNAL_CHAT_ROLES),
              inArray(schema.tenantMemberships.jobTitle, INTERNAL_CHAT_JOB_TITLES),
            ),
          )),
        db.select({
          id: schema.internalChatMessages.id,
          conversationId: schema.internalChatMessages.conversationId,
          kind: schema.internalChatMessages.kind,
          body: schema.internalChatMessages.body,
          senderUserId: schema.internalChatMessages.senderUserId,
          createdAt: schema.internalChatMessages.createdAt,
        })
          .from(schema.internalChatMessages)
          .where(and(
            eq(schema.internalChatMessages.tenantId, context.tenantId),
            inArray(schema.internalChatMessages.conversationId, ids),
          ))
          .orderBy(desc(schema.internalChatMessages.createdAt))
          .limit(500),
        db.select({
          conversationId: schema.internalChatMessages.conversationId,
          count: count(),
        })
          .from(schema.internalChatMessages)
          .innerJoin(schema.internalChatMembers, and(
            eq(schema.internalChatMembers.tenantId, schema.internalChatMessages.tenantId),
            eq(schema.internalChatMembers.conversationId, schema.internalChatMessages.conversationId),
          ))
          .where(and(
            eq(schema.internalChatMessages.tenantId, context.tenantId),
            inArray(schema.internalChatMessages.conversationId, ids),
            eq(schema.internalChatMembers.userId, context.userId),
            isNull(schema.internalChatMembers.removedAt),
            ne(schema.internalChatMessages.senderUserId, context.userId),
            or(
              isNull(schema.internalChatMembers.lastReadAt),
              gt(schema.internalChatMessages.createdAt, schema.internalChatMembers.lastReadAt),
            ),
          ))
          .groupBy(schema.internalChatMessages.conversationId),
      ])
    : [[], [], []];

  const otherMembers = (await Promise.all(otherMemberRows.map(async ({ customRoleId, ...member }) => (
    await canAccessInternalChatMember({ ...member, tenantId: context.tenantId, customRoleId }) ? member : null
  )))).filter(isPresent);

  const membersByConversation = new Map<string, typeof otherMembers>();
  for (const member of otherMembers) {
    const current = membersByConversation.get(member.conversationId) ?? [];
    current.push(member);
    membersByConversation.set(member.conversationId, current);
  }
  const lastByConversation = new Map<string, (typeof latestMessages)[number]>();
  for (const message of latestMessages) if (!lastByConversation.has(message.conversationId)) lastByConversation.set(message.conversationId, message);
  const unreadByConversation = new Map(unreadRows.map((row) => [row.conversationId, Number(row.count)]));

  const conversations = memberships.map((entry) => {
    const participants = (membersByConversation.get(entry.conversationId) ?? []).filter((member) => member.userId !== context.userId);
    const primary = participants[0];
    const last = lastByConversation.get(entry.conversationId);
    return {
      id: entry.conversationId,
      type: entry.type,
      name: entry.type === "group" ? entry.name : primary?.name ?? "Conversa direta",
      image: entry.type === "direct" ? primary?.image : null,
      role: entry.type === "direct" ? primary?.role : null,
      jobTitle: entry.type === "direct" ? primary?.jobTitle : null,
      participants: membersByConversation.get(entry.conversationId) ?? [],
      lastMessage: (last?.kind === "text" ? last.body : last?.kind === "audio" ? "Áudio" : last ? "Arquivo" : "") ?? "",
      lastMessageAt: last?.createdAt ?? entry.lastMessageAt,
      unreadCount: unreadByConversation.get(entry.conversationId) ?? 0,
    };
  });

  return { contacts: authorizedContacts.filter((contact) => contact.userId !== context.userId), conversations };
}

export async function createOrGetDirectConversation(targetUserId: string) {
  const context = await requireInternalChatAccess();
  if (targetUserId === context.userId) throw new InternalChatError("Escolha outra pessoa para iniciar a conversa.");
  const db = getDatabase();
  const [target] = await db
    .select({
      userId: schema.tenantMemberships.userId,
      role: schema.tenantMemberships.role,
      jobTitle: schema.tenantMemberships.jobTitle,
      customRoleId: schema.tenantMemberships.customRoleId,
    })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
    .where(and(
      eq(schema.tenantMemberships.tenantId, context.tenantId),
      eq(schema.tenantMemberships.userId, targetUserId),
      eq(schema.tenantMemberships.status, "active"),
      eq(schema.user.status, "active"),
    ))
    .limit(1);
  if (!target || !await canAccessInternalChatMember({ ...target, tenantId: context.tenantId })) throw new InternalChatError("Membro administrativo não encontrado.", 404);
  const directKey = [context.userId, targetUserId].sort().join(":");
  let [conversation] = await db
    .select({ id: schema.internalChatConversations.id })
    .from(schema.internalChatConversations)
    .where(and(eq(schema.internalChatConversations.tenantId, context.tenantId), eq(schema.internalChatConversations.directKey, directKey)))
    .limit(1);
  if (!conversation) {
    const id = randomUUID();
    const inserted = await db.insert(schema.internalChatConversations).values({
      id, tenantId: context.tenantId, type: "direct", directKey, createdBy: context.userId,
    }).onConflictDoNothing().returning({ id: schema.internalChatConversations.id });
    conversation = inserted[0] ?? (await db
      .select({ id: schema.internalChatConversations.id })
      .from(schema.internalChatConversations)
      .where(and(eq(schema.internalChatConversations.tenantId, context.tenantId), eq(schema.internalChatConversations.directKey, directKey)))
      .limit(1))[0];
    if (!conversation) throw new InternalChatError("Não foi possível abrir a conversa.", 500);
  }
  for (const userId of [context.userId, targetUserId]) {
    await db.insert(schema.internalChatMembers).values({
      id: randomUUID(), tenantId: context.tenantId, conversationId: conversation.id, userId, addedBy: context.userId,
    }).onConflictDoNothing();
  }
  await db.insert(schema.auditLogs).values({
    id: randomUUID(), userId: context.userId, entidade: "internal_chat_conversation", entidadeId: conversation.id,
    acao: "direct.opened", metadata: { tenantId: context.tenantId },
  });
  return conversation.id;
}

export async function createInternalChatGroup(name: string, memberIds: string[]) {
  const context = await requireInternalChatAccess({ directorOnly: true });
  const uniqueIds = [...new Set([context.userId, ...memberIds])];
  if (uniqueIds.length < 3 || uniqueIds.length > 40) throw new InternalChatError("O grupo precisa ter pelo menos 3 pessoas e no máximo 40.");
  const candidates = await getDatabase()
    .select({
      userId: schema.tenantMemberships.userId,
      role: schema.tenantMemberships.role,
      jobTitle: schema.tenantMemberships.jobTitle,
      customRoleId: schema.tenantMemberships.customRoleId,
    })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
    .where(and(
      eq(schema.tenantMemberships.tenantId, context.tenantId),
      inArray(schema.tenantMemberships.userId, uniqueIds),
      eq(schema.tenantMemberships.status, "active"),
      eq(schema.user.status, "active"),
    ));
  const eligible = (await Promise.all(candidates.map(async (member) => (
    await canAccessInternalChatMember({ ...member, tenantId: context.tenantId }) ? member.userId : null
  )))).filter(isPresent);
  if (eligible.length !== uniqueIds.length) throw new InternalChatError("Todos os participantes precisam ser membros administrativos ativos.");
  const conversationId = randomUUID();
  const db = getDatabase();
  await db.transaction(async (tx) => {
    await tx.insert(schema.internalChatConversations).values({
      id: conversationId, tenantId: context.tenantId, type: "group", name: name.trim(), createdBy: context.userId,
    });
    await tx.insert(schema.internalChatMembers).values(uniqueIds.map((userId) => ({
      id: randomUUID(), tenantId: context.tenantId, conversationId, userId, addedBy: context.userId,
    })));
    await tx.insert(schema.auditLogs).values({
      id: randomUUID(), userId: context.userId, entidade: "internal_chat_conversation", entidadeId: conversationId,
      acao: "group.created", metadata: { tenantId: context.tenantId, participantCount: uniqueIds.length },
    });
  });
  return conversationId;
}

export async function manageInternalChatGroup(conversationId: string, input: { name?: string; addUserIds?: string[]; removeUserIds?: string[] }) {
  const context = await requireInternalChatAccess({ directorOnly: true });
  const db = getDatabase();
  const [conversation] = await db.select({ id: schema.internalChatConversations.id, type: schema.internalChatConversations.type })
    .from(schema.internalChatConversations)
    .where(and(eq(schema.internalChatConversations.id, conversationId), eq(schema.internalChatConversations.tenantId, context.tenantId)))
    .limit(1);
  if (!conversation || conversation.type !== "group") throw new InternalChatError("Grupo não encontrado.", 404);
  const addIds = [...new Set(input.addUserIds ?? [])];
  const removeIds = [...new Set(input.removeUserIds ?? [])];
  if (addIds.some((userId) => removeIds.includes(userId))) throw new InternalChatError("Não é possível adicionar e remover a mesma pessoa na mesma ação.");
  const currentMemberRows = await db.select({
    userId: schema.internalChatMembers.userId,
    role: schema.tenantMemberships.role,
    jobTitle: schema.tenantMemberships.jobTitle,
    customRoleId: schema.tenantMemberships.customRoleId,
  }).from(schema.internalChatMembers)
    .innerJoin(schema.tenantMemberships, and(
      eq(schema.tenantMemberships.tenantId, schema.internalChatMembers.tenantId),
      eq(schema.tenantMemberships.userId, schema.internalChatMembers.userId),
      eq(schema.tenantMemberships.status, "active"),
    ))
    .innerJoin(schema.user, and(eq(schema.user.id, schema.tenantMemberships.userId), eq(schema.user.status, "active")))
    .where(and(
      eq(schema.internalChatMembers.tenantId, context.tenantId),
      eq(schema.internalChatMembers.conversationId, conversationId),
      isNull(schema.internalChatMembers.removedAt),
      or(
        inArray(schema.tenantMemberships.role, INTERNAL_CHAT_ROLES),
        inArray(schema.tenantMemberships.jobTitle, INTERNAL_CHAT_JOB_TITLES),
      ),
    ));
  const currentMembers = (await Promise.all(currentMemberRows.map(async ({ customRoleId, ...member }) => (
    await canAccessInternalChatMember({ ...member, tenantId: context.tenantId, customRoleId }) ? member : null
  )))).filter(isPresent);
  const finalMemberIds = new Set(currentMembers.map((row) => row.userId));
  addIds.forEach((userId) => finalMemberIds.add(userId));
  removeIds.forEach((userId) => finalMemberIds.delete(userId));
  if (finalMemberIds.size < 3 || finalMemberIds.size > 40) throw new InternalChatError("O grupo deve manter pelo menos 3 pessoas e no máximo 40.");
  if (addIds.length) {
    const candidates = await db.select({
      userId: schema.tenantMemberships.userId,
      role: schema.tenantMemberships.role,
      jobTitle: schema.tenantMemberships.jobTitle,
      customRoleId: schema.tenantMemberships.customRoleId,
    })
      .from(schema.tenantMemberships)
      .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
      .where(and(
        eq(schema.tenantMemberships.tenantId, context.tenantId),
        inArray(schema.tenantMemberships.userId, addIds),
        eq(schema.tenantMemberships.status, "active"),
        eq(schema.user.status, "active"),
      ));
    const eligible = (await Promise.all(candidates.map(async (member) => (
      await canAccessInternalChatMember({ ...member, tenantId: context.tenantId }) ? member.userId : null
    )))).filter(isPresent);
    if (eligible.length !== addIds.length) throw new InternalChatError("Todos os participantes precisam ser membros administrativos ativos.");
  }
  await db.transaction(async (tx) => {
    if (input.name !== undefined) await tx.update(schema.internalChatConversations).set({ name: input.name.trim(), updatedAt: new Date() })
      .where(and(eq(schema.internalChatConversations.id, conversationId), eq(schema.internalChatConversations.tenantId, context.tenantId)));
    for (const userId of addIds) {
      await tx.insert(schema.internalChatMembers).values({
        id: randomUUID(), tenantId: context.tenantId, conversationId, userId, addedBy: context.userId,
      }).onConflictDoUpdate({
        target: [schema.internalChatMembers.tenantId, schema.internalChatMembers.conversationId, schema.internalChatMembers.userId],
        set: { removedAt: null, joinedAt: new Date(), addedBy: context.userId },
      });
    }
    if (removeIds.length) await tx.update(schema.internalChatMembers).set({ removedAt: new Date() })
      .where(and(
        eq(schema.internalChatMembers.tenantId, context.tenantId),
        eq(schema.internalChatMembers.conversationId, conversationId),
        inArray(schema.internalChatMembers.userId, removeIds),
        isNull(schema.internalChatMembers.removedAt),
      ));
    await tx.insert(schema.auditLogs).values({
      id: randomUUID(), userId: context.userId, entidade: "internal_chat_conversation", entidadeId: conversationId,
      acao: "group.updated", metadata: { tenantId: context.tenantId, addedCount: addIds.length, removedCount: removeIds.length, renamed: input.name !== undefined },
    });
  });
  const recipientIds = await activeConversationRecipientIds(context.tenantId, conversationId);
  await publishDomainInvalidation(recipientIds.map((userId) => ({ tenantId: context.tenantId, userId })), "internal_chat").catch(() => undefined);
}

export async function listConversationMessages(conversationId: string) {
  const { context } = await requireConversationMember(conversationId);
  const rows = await getDatabase()
    .select({
      id: schema.internalChatMessages.id,
      conversationId: schema.internalChatMessages.conversationId,
      senderUserId: schema.internalChatMessages.senderUserId,
      senderName: schema.user.name,
      senderImage: schema.user.image,
      kind: schema.internalChatMessages.kind,
      body: schema.internalChatMessages.body,
      createdAt: schema.internalChatMessages.createdAt,
      attachmentId: schema.internalChatAttachments.id,
      filename: schema.internalChatAttachments.filename,
      mimeType: schema.internalChatAttachments.mimeType,
      sizeBytes: schema.internalChatAttachments.sizeBytes,
    })
    .from(schema.internalChatMessages)
    .innerJoin(schema.user, eq(schema.user.id, schema.internalChatMessages.senderUserId))
    .leftJoin(schema.internalChatAttachments, and(
      eq(schema.internalChatAttachments.messageId, schema.internalChatMessages.id),
      eq(schema.internalChatAttachments.tenantId, schema.internalChatMessages.tenantId),
    ))
    .where(and(
      eq(schema.internalChatMessages.tenantId, context.tenantId),
      eq(schema.internalChatMessages.conversationId, conversationId),
    ))
    .orderBy(desc(schema.internalChatMessages.createdAt))
    .limit(500);
  await getDatabase().insert(schema.auditLogs).values({
    id: randomUUID(), userId: context.userId, entidade: "internal_chat_conversation", entidadeId: conversationId,
    acao: "conversation.viewed", metadata: { tenantId: context.tenantId, messageCount: rows.length },
  });
  return rows.reverse();
}
async function activeConversationRecipientIds(tenantId: string, conversationId: string) {
  const rows = await getDatabase()
    .select({
      userId: schema.internalChatMembers.userId,
      role: schema.tenantMemberships.role,
      jobTitle: schema.tenantMemberships.jobTitle,
      customRoleId: schema.tenantMemberships.customRoleId,
    })
    .from(schema.internalChatMembers)
    .innerJoin(schema.tenantMemberships, and(
      eq(schema.tenantMemberships.tenantId, schema.internalChatMembers.tenantId),
      eq(schema.tenantMemberships.userId, schema.internalChatMembers.userId),
      eq(schema.tenantMemberships.status, "active"),
    ))
    .innerJoin(schema.user, and(
      eq(schema.user.id, schema.internalChatMembers.userId),
      eq(schema.user.status, "active"),
    ))
    .where(and(
      eq(schema.internalChatMembers.tenantId, tenantId),
      eq(schema.internalChatMembers.conversationId, conversationId),
      isNull(schema.internalChatMembers.removedAt),
      or(
        inArray(schema.tenantMemberships.role, INTERNAL_CHAT_ROLES),
        inArray(schema.tenantMemberships.jobTitle, INTERNAL_CHAT_JOB_TITLES),
      ),
    ));
  return (await Promise.all(rows.map(async (member) => (
    await canAccessInternalChatMember({ ...member, tenantId }) ? member.userId : null
  )))).filter(isPresent);
}
export async function sendInternalChatText(conversationId: string, body: string) {
  const { context } = await requireConversationMember(conversationId);
  const db = getDatabase();
  const messageId = randomUUID();
  const now = new Date();
  const recipientIds = await activeConversationRecipientIds(context.tenantId, conversationId);
  await db.transaction(async (tx) => {
    await tx.insert(schema.internalChatMessages).values({
      id: messageId, tenantId: context.tenantId, conversationId, senderUserId: context.userId, kind: "text", body, createdAt: now,
    });
    await tx.update(schema.internalChatConversations).set({ lastMessageAt: now, updatedAt: now })
      .where(and(eq(schema.internalChatConversations.id, conversationId), eq(schema.internalChatConversations.tenantId, context.tenantId)));
    await tx.update(schema.internalChatMembers).set({ lastReadAt: now })
      .where(and(eq(schema.internalChatMembers.tenantId, context.tenantId), eq(schema.internalChatMembers.conversationId, conversationId), eq(schema.internalChatMembers.userId, context.userId)));
    await tx.insert(schema.auditLogs).values({
      id: randomUUID(), userId: context.userId, entidade: "internal_chat_message", entidadeId: messageId,
      acao: "message.sent", metadata: { tenantId: context.tenantId, conversationId, kind: "text" },
    });
  });
  await notifyChatRecipients(context.tenantId, conversationId, messageId, context.userId, recipientIds);
  return { id: messageId, createdAt: now };
}

export async function createInternalChatAttachment(input: {
  conversationId: string;
  body: string | null;
  kind: "file" | "audio";
  file: { id: string; filename: string; mimeType: string; sizeBytes: number; checksumSha256: string; storageKey: string };
}) {
  const { context } = await requireConversationMember(input.conversationId);
  const db = getDatabase();
  const messageId = randomUUID();
  const now = new Date();
  const recipientIds = await activeConversationRecipientIds(context.tenantId, input.conversationId);
  await db.transaction(async (tx) => {
    await tx.insert(schema.internalChatMessages).values({
      id: messageId, tenantId: context.tenantId, conversationId: input.conversationId,
      senderUserId: context.userId, kind: input.kind, body: input.body, createdAt: now,
    });
    await tx.insert(schema.internalChatAttachments).values({
      id: input.file.id, tenantId: context.tenantId, conversationId: input.conversationId, messageId,
      uploadedBy: context.userId, storageKey: input.file.storageKey, filename: input.file.filename,
      mimeType: input.file.mimeType, sizeBytes: input.file.sizeBytes, checksumSha256: input.file.checksumSha256,
      createdAt: now,
    });
    await tx.update(schema.internalChatConversations).set({ lastMessageAt: now, updatedAt: now })
      .where(and(eq(schema.internalChatConversations.id, input.conversationId), eq(schema.internalChatConversations.tenantId, context.tenantId)));
    await tx.update(schema.internalChatMembers).set({ lastReadAt: now })
      .where(and(eq(schema.internalChatMembers.tenantId, context.tenantId), eq(schema.internalChatMembers.conversationId, input.conversationId), eq(schema.internalChatMembers.userId, context.userId)));
    await tx.insert(schema.auditLogs).values({
      id: randomUUID(), userId: context.userId, entidade: "internal_chat_message", entidadeId: messageId,
      acao: "message.sent", metadata: { tenantId: context.tenantId, conversationId: input.conversationId, kind: input.kind, attachmentId: input.file.id },
    });
  });
  await notifyChatRecipients(context.tenantId, input.conversationId, messageId, context.userId, recipientIds);
  return { id: messageId, createdAt: now };
}

async function notifyChatRecipients(tenantId: string, conversationId: string, messageId: string, senderUserId: string, recipientIds: string[]) {
  const targets = recipientIds.filter((userId) => userId !== senderUserId);
  await Promise.allSettled(targets.map(async (recipientUserId) => {
    const created = await publishInAppNotification({
      capability: "internal_chat_message", tenantId, recipientUserId, type: "internal_chat_message",
      title: "Nova mensagem no chat interno", message: "Você recebeu uma nova mensagem da equipe.",
      idempotencyKey: "internal-chat:" + messageId + ":" + recipientUserId,
    });
    if (created) await sendNotificationToUser(recipientUserId, {
      title: "Nova mensagem no chat interno", body: "Você recebeu uma nova mensagem da equipe.",
      url: "/chat-interno/" + conversationId, tag: "internal-chat-" + conversationId, capability: "internal_chat_message",
    });
  }));
  await publishDomainInvalidation(targets.map((userId) => ({ tenantId, userId })), "internal_chat").catch(() => undefined);
}

export async function listConversationFiles(conversationId: string) {
  const { context } = await requireConversationMember(conversationId);
  const files = await getDatabase()
    .select({
      id: schema.internalChatAttachments.id,
      filename: schema.internalChatAttachments.filename,
      mimeType: schema.internalChatAttachments.mimeType,
      sizeBytes: schema.internalChatAttachments.sizeBytes,
      createdAt: schema.internalChatAttachments.createdAt,
      kind: schema.internalChatMessages.kind,
      uploadedByName: schema.user.name,
    })
    .from(schema.internalChatAttachments)
    .innerJoin(schema.internalChatMessages, and(
      eq(schema.internalChatMessages.id, schema.internalChatAttachments.messageId),
      eq(schema.internalChatMessages.tenantId, schema.internalChatAttachments.tenantId),
    ))
    .innerJoin(schema.user, eq(schema.user.id, schema.internalChatAttachments.uploadedBy))
    .where(and(
      eq(schema.internalChatAttachments.tenantId, context.tenantId),
      eq(schema.internalChatAttachments.conversationId, conversationId),
    ))
    .orderBy(desc(schema.internalChatAttachments.createdAt))
    .limit(1000);
  await getDatabase().insert(schema.auditLogs).values({
    id: randomUUID(), userId: context.userId, entidade: "internal_chat_conversation", entidadeId: conversationId,
    acao: "files.viewed", metadata: { tenantId: context.tenantId, fileCount: files.length },
  });
  return files;
}
export async function getInternalChatFile(fileId: string) {
  const context = await requireInternalChatAccess();
  const [file] = await getDatabase()
    .select({
      id: schema.internalChatAttachments.id,
      conversationId: schema.internalChatAttachments.conversationId,
      storageKey: schema.internalChatAttachments.storageKey,
      filename: schema.internalChatAttachments.filename,
      mimeType: schema.internalChatAttachments.mimeType,
      sizeBytes: schema.internalChatAttachments.sizeBytes,
    })
    .from(schema.internalChatAttachments)
    .innerJoin(schema.internalChatMembers, and(
      eq(schema.internalChatMembers.tenantId, schema.internalChatAttachments.tenantId),
      eq(schema.internalChatMembers.conversationId, schema.internalChatAttachments.conversationId),
    ))
    .where(and(
      eq(schema.internalChatAttachments.id, fileId),
      eq(schema.internalChatAttachments.tenantId, context.tenantId),
      eq(schema.internalChatMembers.userId, context.userId),
      isNull(schema.internalChatMembers.removedAt),
    ))
    .limit(1);
  if (!file) throw new InternalChatError("Arquivo não encontrado.", 404);
  await getDatabase().insert(schema.auditLogs).values({
    id: randomUUID(), userId: context.userId, entidade: "internal_chat_file", entidadeId: fileId,
    acao: "file.downloaded", metadata: { tenantId: context.tenantId, conversationId: file.conversationId },
  });
  return file;
}

export async function markInternalChatRead(conversationId: string) {
  const { context } = await requireConversationMember(conversationId);
  const now = new Date();
  await getDatabase().update(schema.internalChatMembers).set({ lastReadAt: now })
    .where(and(
      eq(schema.internalChatMembers.tenantId, context.tenantId),
      eq(schema.internalChatMembers.conversationId, conversationId),
      eq(schema.internalChatMembers.userId, context.userId),
      isNull(schema.internalChatMembers.removedAt),
    ));
  await getDatabase().insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "internal_chat_conversation", entidadeId: conversationId, acao: "conversation.read", metadata: { tenantId: context.tenantId } });
  return { readAt: now };
}

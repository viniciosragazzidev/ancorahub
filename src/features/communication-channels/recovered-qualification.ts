import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";

import { recoveredFirstTouch, templateGreetingName } from "./recovered-qualification-core";

type Db = ReturnType<typeof getDatabase>;

/** Última mensagem do cliente guardada para o lead (vem do histórico do aplicativo ou do webhook). */
async function lastIncoming(db: Db, tenantId: string, leadId: string) {
  const [row] = await db.select({
    body: schema.whatsappMessages.body,
    messageId: schema.whatsappMessages.messageId,
    channelId: schema.whatsappMessages.communicationChannelId,
    sentAt: schema.whatsappMessages.sentAt,
  }).from(schema.whatsappMessages)
    .where(and(eq(schema.whatsappMessages.tenantId, tenantId), eq(schema.whatsappMessages.leadId, leadId), inArray(schema.whatsappMessages.direction, ["incoming", "inbound"])))
    .orderBy(desc(schema.whatsappMessages.sentAt)).limit(1);
  return row ?? null;
}

/** A IA mandou alguma mensagem para o lead desde `since`? */
async function assistantSentSince(db: Db, tenantId: string, leadId: string, since: Date) {
  const [row] = await db.select({ id: schema.whatsappMessages.id }).from(schema.whatsappMessages)
    .where(and(
      eq(schema.whatsappMessages.tenantId, tenantId),
      eq(schema.whatsappMessages.leadId, leadId),
      inArray(schema.whatsappMessages.direction, ["outbound", "outgoing"]),
      gte(schema.whatsappMessages.sentAt, since),
    )).limit(1);
  return Boolean(row);
}

/**
 * Põe a IA para qualificar um lead recuperado. Quem escreveu nas últimas 24 h recebe mensagem livre (a IA responde
 * a última mensagem dele); depois disso, o template aprovado de qualificação, o único que a Meta aceita. Enquanto
 * a IA conduz, o lead fica segurado na fila (como qualquer lead em qualificação) e sai para o corretor no fim.
 * Retorna "failed" quando nada saiu: o lead volta a "ia_disabled" e quem chamou decide a distribuição.
 */
export async function startRecoveredLeadQualification(input: { tenantId: string; leadId: string; actorUserId: string; now?: Date }): Promise<"free" | "template" | "failed"> {
  const db = getDatabase();
  const now = input.now ?? new Date();
  const [lead] = await db.select({ nome: schema.leads.nome, telefone: schema.leads.telefone }).from(schema.leads)
    .where(and(eq(schema.leads.id, input.leadId), eq(schema.leads.tenantId, input.tenantId))).limit(1);
  if (!lead?.telefone) return "failed";

  const { getOrCreateAiConversation, processInboundAiResponse } = await import("@/features/ai-agent/conversation-state-machine");
  const conversation = await getOrCreateAiConversation({ tenantId: input.tenantId, leadId: input.leadId });
  const markQualifying = async () => {
    await db.update(schema.leads).set({ qualificationStatus: "qualifying", qualificationState: "IN_PROGRESS", updatedAt: new Date() })
      .where(and(eq(schema.leads.id, input.leadId), eq(schema.leads.tenantId, input.tenantId)));
    await db.update(schema.aiConversations).set({ status: "WAITING_CUSTOMER", automationState: "AI_ACTIVE", updatedAt: new Date() })
      .where(and(eq(schema.aiConversations.id, conversation.id), eq(schema.aiConversations.tenantId, input.tenantId)));
  };
  const giveUp = async () => {
    await db.update(schema.leads).set({ qualificationStatus: "ia_disabled", qualificationState: "NOT_STARTED", updatedAt: new Date() })
      .where(and(eq(schema.leads.id, input.leadId), eq(schema.leads.tenantId, input.tenantId)));
    return "failed" as const;
  };

  const incoming = await lastIncoming(db, input.tenantId, input.leadId);
  const [channel] = incoming?.channelId
    ? await db.select({ activatedAt: schema.communicationChannels.activatedAt }).from(schema.communicationChannels)
      .where(and(eq(schema.communicationChannels.id, incoming.channelId), eq(schema.communicationChannels.tenantId, input.tenantId))).limit(1)
    : [];
  const liveSince = channel?.activatedAt ? new Date(channel.activatedAt) : null;
  await markQualifying();

  if (incoming && recoveredFirstTouch(new Date(incoming.sentAt), now, liveSince) === "free") {
    const startedAt = new Date();
    await processInboundAiResponse({
      tenantId: input.tenantId,
      leadId: input.leadId,
      phone: lead.telefone,
      userMessageBody: incoming.body,
      communicationChannelId: incoming.channelId,
      providerMessageId: incoming.messageId,
      transport: "meta",
      skipDebounce: true,
    }).catch((error) => console.error("[recovered-qualification] free.failed", { error: error instanceof Error ? error.message.slice(0, 200) : "unknown_error" }));
    if (await assistantSentSince(db, input.tenantId, input.leadId, startedAt)) return "free";
    // A IA não respondeu (a equipe já tinha respondido pelo aplicativo, por exemplo): segue com o template.
    await markQualifying();
  }

  try {
    const { enqueueAndProcessMetaEventMessage } = await import("./outbound-service");
    const { getQualificationTenantSettings } = await import("@/features/ai-qualification/tenant-settings-service");
    const settings = await getQualificationTenantSettings(input.tenantId);
    const botName = settings?.assistantName?.trim() || "Assistente Âncora Saúde";
    const delivery = await enqueueAndProcessMetaEventMessage({
      tenantId: input.tenantId,
      ...(incoming?.channelId ? { channelId: incoming.channelId } : {}),
      recipientType: "lead",
      recipientId: input.leadId,
      destinationPhone: lead.telefone,
      purpose: "leadQualification",
      variables: [templateGreetingName(lead.nome), botName, "Âncora Saúde"],
      requestedBy: input.actorUserId,
      idempotencyKey: `channel-recovery:${input.leadId}:qualification:${conversation.id}`,
    });
    if (!["sent", "delivered", "read"].includes(delivery.status)) return await giveUp();
    const body = delivery.renderedBody ?? delivery.fallbackRenderedBody ?? "Convite para a qualificação.";
    await db.insert(schema.whatsappMessages).values({
      id: delivery.providerMessageId || `recovered_qualification_${randomUUID()}`,
      tenantId: input.tenantId,
      leadId: input.leadId,
      conversationId: conversation.id,
      communicationChannelId: delivery.channelId ?? undefined,
      senderRole: "assistant",
      provider: "meta",
      phone: lead.telefone,
      direction: "outbound",
      body,
      providerStatus: "sent",
      messageId: delivery.providerMessageId ?? undefined,
      sentAt: new Date(),
    }).onConflictDoNothing();
    await db.update(schema.aiConversations).set({ memory: { ...((conversation.memory as Record<string, unknown> | null) ?? {}), lastQuestionAsked: body }, updatedAt: new Date() })
      .where(and(eq(schema.aiConversations.id, conversation.id), eq(schema.aiConversations.tenantId, input.tenantId)));
    return "template";
  } catch (error) {
    console.error("[recovered-qualification] template.failed", { error: error instanceof Error ? error.message.slice(0, 200) : "unknown_error" });
    return await giveUp();
  }
}

/**
 * Os leads que a recuperação criou neste número desde `since` e que o corretor ainda não atendeu: entraram com a IA
 * desligada ("ia_disabled"), ou a IA tentou e nenhuma mensagem dela chegou (texto livre recusado com 131047, que deixa
 * o lead "disqualified" em espera manual), na fila da entrada, com mensagem guardada neste número. Desde 1/12/2026 (pedido
 * do diretor) entram também os que o corretor já aceitou: ficam de fora só os que já foram a cotação ou adiante e os
 * que têm conversa de verdade pelo CRM depois de criados.
 */
export async function recoveredLeadsAwaitingQualification(tenantId: string, channelId: string, queueId: string, since: Date) {
  const db = getDatabase();
  const linked = db.selectDistinct({ leadId: schema.whatsappMessages.leadId }).from(schema.whatsappMessages)
    .where(and(eq(schema.whatsappMessages.tenantId, tenantId), eq(schema.whatsappMessages.communicationChannelId, channelId)));
  const rows = await db.select({
    id: schema.leads.id,
    corretorId: schema.leads.corretorId,
    status: schema.leads.status,
    firstContactAt: schema.leads.firstContactAt,
    qualificationStatus: schema.leads.qualificationStatus,
    distributionStatus: schema.leads.distributionStatus,
    createdAt: schema.leads.createdAt,
  }).from(schema.leads).where(and(
    eq(schema.leads.tenantId, tenantId),
    eq(schema.leads.queueId, queueId),
    // "disqualified": a primeira mensagem da IA foi recusada (131047) e o lead ficou parado fora da distribuição.
    inArray(schema.leads.qualificationStatus, ["ia_disabled", "qualifying", "disqualified"]),
    gte(schema.leads.createdAt, since),
    isNull(schema.leads.deletedAt),
    isNull(schema.leads.archivedAt),
    inArray(schema.leads.id, linked),
  ));
  // Mensagem da empresa que chegou ao cliente depois que o lead existe: com ela, o lead já está sendo conduzido (pela
  // IA ou pela equipe). As respostas automáticas do aplicativo que vieram no histórico ("Digite sua idade…") são de
  // antes do lead e não contam (1/12/2026: elas deixavam 24 leads parados fora do botão).
  const createdAtById = new Map(rows.map((row) => [row.id, new Date(row.createdAt).getTime()]));
  const reached = rows.length ? new Set((await db.select({ leadId: schema.whatsappMessages.leadId, sentAt: schema.whatsappMessages.sentAt }).from(schema.whatsappMessages)
    .where(and(
      eq(schema.whatsappMessages.tenantId, tenantId),
      inArray(schema.whatsappMessages.leadId, rows.map((row) => row.id)),
      inArray(schema.whatsappMessages.direction, ["outbound", "outgoing"]),
      inArray(schema.whatsappMessages.providerStatus, ["sent", "delivered", "read"]),
      gte(schema.whatsappMessages.sentAt, since),
    ))).filter((row) => row.leadId && new Date(row.sentAt).getTime() > (createdAtById.get(row.leadId) ?? Infinity)).map((row) => row.leadId)) : new Set<string | null>();
  const open = (row: (typeof rows)[number]) => ["new", "distributed", "in_contact"].includes(row.status);
  // Desqualificado só entra quando foi a falha de envio (parado em espera manual), nunca uma desqualificação da conversa.
  const candidates = rows.filter((row) => !reached.has(row.id) && (row.qualificationStatus !== "disqualified" || row.distributionStatus === "manual_hold"));
  return { ready: candidates.filter(open), attended: candidates.filter((row) => !open(row)).length + rows.filter((row) => reached.has(row.id)).length };
}

/**
 * Tira o lead do corretor (mesmo o que aceitou a oferta) e o devolve a "Novo", para a IA qualificar; no fim da IA ele
 * é distribuído de novo. Só para lead em Novo, Distribuído ou Em contato: cotação em diante nunca é mexida.
 */
export async function releaseForQualification(tenantId: string, leadId: string) {
  const db = getDatabase();
  const now = new Date();
  const [before] = await db.select({ corretorId: schema.leads.corretorId }).from(schema.leads)
    .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, tenantId))).limit(1);
  const released = await db.update(schema.leads).set({
    corretorId: null,
    dutyScheduleId: null,
    status: "new",
    distributionStatus: "queued",
    assignedAt: null,
    firstContactAt: null,
    serviceStartedAt: null,
    serviceStartedBy: null,
    stageEnteredAt: now,
    distributionUpdatedAt: now,
    updatedAt: now,
  }).where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, tenantId), inArray(schema.leads.status, ["new", "distributed", "in_contact"])))
    .returning({ id: schema.leads.id });
  if (released.length && before?.corretorId) {
    const { signalLeadOwnershipChange } = await import("@/features/lead-distribution/ownership-signal");
    await signalLeadOwnershipChange({ tenantId, leadId, brokerIds: [before.corretorId] }).catch(() => undefined);
  }
}

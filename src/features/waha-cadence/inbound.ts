import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, isNull, like, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { revalidatePath } from "next/cache";
import { after } from "next/server";

import {
  publishConversationInvalidation,
  publishDomainInvalidation,
} from "@/features/notifications/realtime-sync";
import { WAHA_CONNECTIONS_FEATURE } from "@/features/waha-cadence/connection-service";
import { getDatabase, schema } from "@/shared/db";
import { getSystemSetting } from "@/features/system-settings/queries";
import { META_CLOUD_PROVIDER } from "@/features/communication-channels/types";
import { scheduleLeadConversationAnalysis } from "@/features/conversation-intelligence";
import { startServiceOnFirstMessage } from "@/features/leads/start-service-on-message";
import { lockLeadCreationByPhone } from "@/features/leads/phone-dedup-lock";
import {
  phoneHash,
  normalizePhone,
  type WahaWebhookEvent,
  WAHA_AI_FEATURE,
  WAHA_CADENCE_FEATURE,
} from "./contract";
import { brazilNinthDigitVariant, contactNumberShape, phoneSubscriberSuffix, samePhoneSubscriber } from "./phone-matching";
import { storeWahaMessageMedia, wahaFilePath } from "./message-media";
import { isContentlessMessage } from "@/features/conversations/media-kinds";
import { captureWahaGroupMessage, findActiveWahaGroupSource } from "@/features/waha-group-capture/service";
import { attributionMetadata, extractLinkRef } from "@/features/tracking-links/core";
import { findLinkForAttribution } from "@/features/tracking-links/service";

type SessionSource =
  | { kind: "number"; number: typeof schema.wahaNumbers.$inferSelect }
  | { kind: "connection"; connection: typeof schema.whatsappConnections.$inferSelect };

export function getWhatsAppMessageSourceIds(source: { kind: "connection"; sourceId: string } | { kind: "number"; sourceId: string }) {
  return source.kind === "connection"
    ? { whatsappConnectionId: source.sourceId, wahaNumberId: null }
    : { whatsappConnectionId: null, wahaNumberId: source.sourceId };
}

export function shouldStartServiceFromOutgoingLeadMessage(input: {
  isOutgoing: boolean;
  sourceKind: SessionSource["kind"];
  hasLead: boolean;
  brokerId: string | null | undefined;
}) {
  return input.isOutgoing && input.sourceKind === "connection" && input.hasLead && Boolean(input.brokerId);
}

export function shouldCreateSyntheticLead(input: {
  sourceKind: SessionSource["kind"];
  isOutgoing: boolean;
  hasLead: boolean;
  hasClient: boolean;
  isTenantOfficialNumber: boolean;
  isBrokerOrTeam?: boolean;
}) {
  // Official WhatsApp inbound is history-only. Leads enter through the
  // governed intake/integration flow; an unknown first message must never
  // manufacture a synthetic lead that can reach automatic distribution.
  return false;
}

/**
 * A broker connection is a restricted workspace, not a tenant intake channel.
 * Persist only CRM contacts (leads/clients); personal and internal chats never
 * enter the tenant database through a broker's personal connection.
 */
export function shouldPersistBrokerConnectionMessage(input: {
  hasLead: boolean;
  hasClient: boolean;
}) {
  return input.hasLead || input.hasClient;
}

/** A WhatsApp Status/story: flagged by the normalizer, or the id still carries the chat. */
export function isWahaStatusBroadcast(message: { id: string; isStatusBroadcast?: boolean }) {
  return message.isStatusBroadcast === true || /status@broadcast/i.test(message.id);
}

/**
 * A WAHA "message" with no text and no file is not something the contact
 * wrote: it is a session/protocol event (deleted message, security-code
 * notice, call log, reaction, undecrypted stub) that the normalizer fills
 * with the "[text]" placeholder. Persisting it drew a "[text]" bubble on the
 * client's side of the lead conversation. It is ignored instead.
 */
export function isContentlessWahaMessage(message: { type?: string; body: string; media?: unknown }) {
  return (message.type ?? "text") === "text" && !message.media && isContentlessMessage(message.body);
}

/**
 * The id the broker's own copy of a message has, when `messageId` is the
 * contact-side twin of it. WAHA ids are "<fromMe>_<chat>_<id>": the same
 * WhatsApp id with "false_" instead of "true_" is the same message seen from
 * the other side, not a new one.
 *
 * Some GOWS broker sessions deliver, about one second after each message the
 * broker sends, a textless event with that "false_" twin id (most likely a
 * delivery receipt the relay forwards as a message). Stored as an incoming
 * "[text]", it was ~90% of the "empty" client messages measured from 24/10 to
 * 09/11: the client never wrote it.
 */
export function ownMessageTwinId(messageId: string) {
  return /^false_./.test(messageId) ? `true_${messageId.slice("false_".length)}` : null;
}

/** A textless contact-side event whose twin is a message the broker already sent: an echo, not the client. */
export function isOwnMessageEcho(input: { contentless: boolean; isOutgoing: boolean; ownTwinExists: boolean }) {
  return input.contentless && !input.isOutgoing && input.ownTwinExists;
}



/**
 * SQL pre-filter for tolerant phone matching. Generates LIKE conditions on the
 * last 9 digits of the normalized incoming phone so candidates stored with
 * formatting, country codes or a stale DDD are retrieved; exact matching is
 * then confirmed in memory with `samePhoneSubscriber`.
 */
function phoneSuffixConditions(
  column: AnyPgColumn,
  normalizedPhone: string,
) {
  const last9 = phoneSubscriberSuffix(normalizedPhone);
  if (!last9) return eq(column, normalizedPhone);
  // Also the same Brazilian mobile with/without the 9th digit (DDD included).
  const variant = brazilNinthDigitVariant(normalizedPhone);
  return or(
    eq(column, normalizedPhone),
    like(column, `%${last9}`),
    variant ? like(column, `%${variant}`) : undefined,
  );
}


/** Observability counters for webhook processing */
interface WebhookMetrics {
  startTime: number;
  eventDedupMs?: number;
  sessionResolveMs?: number;
  leadResolveMs?: number;
  persistMs?: number;
  totalMs?: number;
}

/**
 * Ingest a validated WAHA webhook event. The function is idempotent: duplicate
 * event IDs are silently ACKed. Session resolution tries `wahaNumbers` first
 * (relay / platform sessions) and falls back to `whatsappConnections` (broker
 * sessions created via the Fastify integration).
 *
 * Inbound messages are persisted as `whatsapp_messages` with dedup by
 * `(tenantId, messageId)`. Session status events update the originating table.
 *
 * Direction is determined by `message.fromMe`: broker's own messages are
 * classified as `outgoing`, external messages as `incoming`.
 */
export async function ingestWahaWebhook(event: WahaWebhookEvent, rawPayload: string) {
  const metrics: WebhookMetrics = { startTime: Date.now() };

  const db = getDatabase();

  // ── 1. Idempotent event dedup ──────────────────────────────────────────
  const dedupStart = Date.now();
  const payloadHash = createHash("sha256").update(rawPayload).digest("hex");
  const [registered] = await db
    .insert(schema.wahaWebhookEvents)
    .values({
      id: randomUUID(),
      externalEventId: event.eventId,
      eventType: event.type,
      payloadHash,
    })
    .onConflictDoNothing()
    .returning({ id: schema.wahaWebhookEvents.id });
  metrics.eventDedupMs = Date.now() - dedupStart;
  if (!registered) return { processed: 0, ignored: "duplicate" as const };

  // ── 2. Session resolution ──────────────────────────────────────────────
  const resolveStart = Date.now();
  const source = await resolveSession(db, event.sessionId);
  metrics.sessionResolveMs = Date.now() - resolveStart;
  if (!source) {
    await markIgnored(db, registered.id, "unknown_session");
    return { processed: 0, ignored: "unknown_session" as const };
  }

  // Cadência é uma automação opt-in. Conversas Lite do corretor são
  // atendimento humano e continuam recebendo eventos enquanto a conexão WAHA
  // estiver habilitada pela plataforma.
  // Group chats do not depend on the cadence: a number that only reads operator groups never sends one.
  if (source.kind === "number" && !event.message?.isGroup && (await getSystemSetting(WAHA_CADENCE_FEATURE)) !== "true") {
    await markIgnored(db, registered.id, "feature_disabled");
    return { processed: 0, ignored: "feature_disabled" as const };
  }
  if (
    source.kind === "connection" &&
    (await getSystemSetting(WAHA_CONNECTIONS_FEATURE)) === "false"
  ) {
    await markIgnored(db, registered.id, "feature_disabled");
    return { processed: 0, ignored: "feature_disabled" as const };
  }

  // ── 3. Handle session.status ───────────────────────────────────────────
  if (event.type === "session.status") {
    const statusMap: Record<string, string> = {
      // Broker connections use the UI vocabulary ("ready"); company numbers
      // (waha_numbers) keep the relay's ("active"), which their readers expect.
      active: source.kind === "connection" ? "ready" : "active",
      paused: "paused",
      offline: "disconnected",
      error: "error",
      // Conexões de corretor usam "initializing" para o pareamento; a tabela
      // de números da plataforma mantém o vocabulário "connecting" do relay.
      connecting: source.kind === "connection" ? "initializing" : "connecting",
    };
    const normalizedStatus = event.sessionStatus
      ? (statusMap[event.sessionStatus] ?? event.sessionStatus)
      : "disconnected";

    if (source.kind === "number") {
      await db
        .update(schema.wahaNumbers)
        .set({
          status: normalizedStatus,
          // First time connected: the warm-up starts now (the phone reader resets it on a new phone).
          ...(normalizedStatus === "active" ? { connectedAt: sql`coalesce(${schema.wahaNumbers.connectedAt}, now())` } : {}),
          lastHealthAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(schema.wahaNumbers.id, source.number.id));
    } else {
      await db
        .update(schema.whatsappConnections)
        .set({
          status: normalizedStatus,
          connectedAt: normalizedStatus === "ready" ? new Date() : undefined,
          updatedAt: new Date(),
        })
        .where(eq(schema.whatsappConnections.id, source.connection.id));
    }

    // Revalidar a página de conversas APENAS para conexões de corretor (modo lite)
    // Números da plataforma (relay) não afetam a UI de conversas do corretor
    if (source.kind === "connection") {
      try {
        revalidatePath("/conversas");
        revalidatePath("/conversas/broker");
      } catch {
        // revalidatePath pode falhar fora de Server Components — não crítico
      }
      if (source.connection.tenantId && source.connection.userId) {
        void publishDomainInvalidation(
          [{ tenantId: source.connection.tenantId, userId: source.connection.userId }],
          "conversations",
        );
        void publishDomainInvalidation(
          [{ tenantId: source.connection.tenantId, userId: source.connection.userId }],
          "whatsapp_connection",
        );
      }
    }

    await markProcessed(db, registered.id);
    metrics.totalMs = Date.now() - metrics.startTime;
    return { processed: 1 };
  }

  // ── 4. Handle message.status (delivery confirmation) ───────────────────
  if (event.type === "message.status" && event.delivery) {
    await db
      .update(schema.wahaDeliveryOutbox)
      .set({
        status: event.delivery.status === "failed" ? "failed" : event.delivery.status,
        providerMessageId: event.delivery.providerMessageId ?? undefined,
        completedAt: event.delivery.status === "failed" ? undefined : new Date(),
        failedAt: event.delivery.status === "failed" ? new Date() : undefined,
        updatedAt: new Date(),
      })
      .where(eq(schema.wahaDeliveryOutbox.idempotencyKey, event.delivery.idempotencyKey));
    await markProcessed(db, registered.id);
    metrics.totalMs = Date.now() - metrics.startTime;
    return { processed: 1 };
  }

  // ── 5. Handle message.inbound ──────────────────────────────────────────
  if (!event.message) {
    await markIgnored(db, registered.id, "missing_message");
    return { processed: 0, ignored: "missing_message" as const };
  }

  // Resolve tenant from the source
  const tenantId = source.kind === "number" ? source.number.tenantId : source.connection.tenantId;
  if (!tenantId) {
    await markIgnored(db, registered.id, "unknown_session");
    return { processed: 0, ignored: "unknown_session" as const };
  }

  // WhatsApp Status/stories (`status@broadcast`) are what a contact posted for
  // everyone, not a message to the company: never stored (21/10: a broker's
  // story videos showed as her messages in "Número oficial · corretores").
  if (isWahaStatusBroadcast(event.message)) {
    await markIgnored(db, registered.id, "status_broadcast");
    return { processed: 0, ignored: "status_broadcast" as const };
  }

  // Group chats (`@g.us`) are operator material, not contacts: they never
  // become leads, conversations or AI replies. Group capture is a separate path.
  if (event.message.isGroup) {
    await markIgnored(db, registered.id, "group_message");
    // Capture runs after the response (it downloads files and reads PDFs), and
    // only for the dedicated company number, never for broker connections.
    const groupMessage = event.message;
    const groupId = groupMessage.groupId;
    // Only groups the company selected as active for this number are read.
    const groupSource = source.kind === "number" && groupId
      ? await findActiveWahaGroupSource(source.number.id, groupId)
      : null;
    if (groupSource && groupId) {
      const media = groupMessage.media;
      after(() =>
        captureWahaGroupMessage({
          tenantId: groupSource.tenantId,
          providerMessageId: groupMessage.id,
          groupId,
          authorPhone: groupMessage.from,
          messageType: groupMessage.type,
          body: groupMessage.body,
          fileName: media?.fileName,
          mimeType: media?.mimeType,
          providerPath: media?.providerPath ?? wahaFilePath(media?.url) ?? undefined,
        }).catch((error) => {
          console.warn("[waha-group-capture] failed", {
            error: error instanceof Error ? error.message.slice(0, 120) : "unknown",
          });
        }),
      );
    }
    return { processed: 0, ignored: "group_message" as const };
  }

  // A contact WhatsApp only exposed as `@lid` (no phone mapping from the
  // relay) cannot be matched to a lead; flag it distinctly instead of letting
  // the LID digits pass for an unknown phone.
  if (event.message.contactLidUnresolved) {
    await markIgnored(db, registered.id, "unresolved_lid");
    return { processed: 0, ignored: "unresolved_lid" as const };
  }

  // Contentless events are stored, never dropped: a real client message can arrive
  // with no text (poll, button or list reply, undecrypted stub) and must not vanish.
  // They are saved as "[text]", which the conversation hides, and they stay out of
  // the AI, the cadence and the lead's activity below.
  const contentless = isContentlessWahaMessage(event.message);

  // Determine direction based on fromMe flag
  const isOutgoing = event.message.fromMe === true;

  // A textless "incoming" twin of the broker's own message is an echo of it
  // (see ownMessageTwinId): storing it drew a fake client message.
  const twinId = contentless && !isOutgoing ? ownMessageTwinId(event.message.id) : null;
  const ownTwinExists = twinId
    ? Boolean((await db
      .select({ id: schema.whatsappMessages.id })
      .from(schema.whatsappMessages)
      .where(and(eq(schema.whatsappMessages.tenantId, tenantId), eq(schema.whatsappMessages.messageId, twinId)))
      .limit(1))[0])
    : false;
  if (isOwnMessageEcho({ contentless, isOutgoing, ownTwinExists })) {
    await markIgnored(db, registered.id, "own_message_echo");
    return { processed: 0, ignored: "own_message_echo" as const };
  }
  const contactPhoneRaw = isOutgoing && event.message.to ? event.message.to : event.message.from;
  const normalizedPhone = normalizePhone(contactPhoneRaw);

  // Prospecção (11/12/2026): a resposta de uma empresa que a Sasá abordou pelo número da empresa vai para a
  // conversa da Prospecção, não vira lead nem é ignorada.
  if (source.kind === "number" && !isOutgoing && !contentless) {
    const { routeProspectingInbound } = await import("@/features/prospecting/outreach-service");
    const prospecting = await routeProspectingInbound({ tenantId, wahaNumberId: source.number.id, phone: normalizedPhone, body: event.message.body ?? "", messageType: event.message.type, providerMessageId: event.message.id })
      .catch((error) => {
        console.warn("[waha-inbound] prospecting route failed", error instanceof Error ? error.message.slice(0, 120) : "unknown");
        return false;
      });
    if (prospecting) {
      await markProcessed(db, registered.id);
      return { processed: 1 };
    }
  }

  // The company number (WhatsApp da diretoria) is an internal channel with the
  // brokers: messages with anyone else are ignored and never become leads
  // (decided 25/09). Broker messages are kept, linked to no lead.
  if (source.kind === "number" && !shouldKeepTenantChannelMessage({ isBrokerOrTeam: await isBrokerOrTeamPhone(db, tenantId, normalizedPhone) })) {
    await markIgnored(db, registered.id, `tenant_channel_non_broker:${contactNumberShape(normalizedPhone)}`);
    return { processed: 0, ignored: "tenant_channel_non_broker" as const };
  }

  // ── 6. Resolve lead/client (race-safe) ─────────────────────────────────
  const leadResolveStart = Date.now();
  const { leadId, clientId, runId, formerOwnerLead } = await resolveContact(
    db,
    source,
    tenantId,
    normalizedPhone,
    isOutgoing,
    isOutgoing ? null : event.message?.body ?? null,
  );
  metrics.leadResolveMs = Date.now() - leadResolveStart;

  if (
    source.kind === "connection" &&
    !shouldPersistBrokerConnectionMessage({
      hasLead: Boolean(leadId),
      hasClient: Boolean(clientId),
    })
  ) {
    // The number's shape and who it belongs to (never the number itself)
    // tell a personal contact from a lead reply lost to a matching gap.
    const detail = await describeIgnoredBrokerContact(db, tenantId, source.connection.userId, normalizedPhone).catch(() => "desconhecido");
    await markIgnored(db, registered.id, `connection_contact_not_authorized:${contactNumberShape(normalizedPhone)}:${detail}`);
    return { processed: 0, ignored: "connection_contact_not_authorized" as const };
  }

  // ── 7. Persist message with dedup (transaction for race safety) ─────────
  const persistStart = Date.now();
  const providerMessageId = event.message.id;

  // Audio/image/video/document: keep the actual file (fetched through the
  // relay) so the conversation plays it instead of showing "[audio]".
  const messageRowId = randomUUID();
  const storedMedia = await storeWahaMessageMedia({
    tenantId,
    messageRowId,
    type: event.message.type,
    media: event.message.media,
  });

  await db.transaction(async (tx) => {
    // Insert message with dedup
    await tx
      .insert(schema.whatsappMessages)
      .values({
        id: messageRowId,
        tenantId,
        leadId,
        clientId,
        ...getWhatsAppMessageSourceIds(source.kind === "connection"
          ? { kind: "connection", sourceId: source.connection.id }
          : { kind: "number", sourceId: source.number.id }),
        provider: "waha",
        providerStatus: isOutgoing ? "sent" : "received",
        messageId: providerMessageId,
        phone: normalizedPhone,
        direction: isOutgoing ? "outgoing" : "incoming",
        body: event.message!.body,
        sentAt: new Date(event.occurredAt),
        ...(storedMedia ? {
          mediaKind: storedMedia.kind,
          mediaMimeType: storedMedia.mimeType,
          mediaFilename: storedMedia.filename,
          mediaSizeBytes: storedMedia.sizeBytes,
          mediaStorageKey: storedMedia.storageKey,
          mediaSha256: storedMedia.sha256,
        } : {}),
      })
      .onConflictDoNothing({
        target: [schema.whatsappMessages.tenantId, schema.whatsappMessages.messageId],
      });

    // Update cadence run if applicable
    if (runId && !isOutgoing && !contentless) {
      await tx
        .update(schema.wahaCadenceRuns)
        .set({ inboundAt: new Date(event.occurredAt), status: "active", updatedAt: new Date() })
        .where(eq(schema.wahaCadenceRuns.id, runId));
    }

    // Update lastActivityAt on lead if exists
    if (leadId && !isOutgoing && !contentless) {
      await tx
        .update(schema.leads)
        .set({ updatedAt: new Date() })
        .where(eq(schema.leads.id, leadId));
    }
  });

  if (!contentless && shouldStartServiceFromOutgoingLeadMessage({
    isOutgoing,
    sourceKind: source.kind,
    hasLead: Boolean(leadId),
    brokerId: source.kind === "connection" ? source.connection.userId : null,
  }) && !formerOwnerLead && source.kind === "connection" && source.connection.userId && leadId) {
    try {
      await startServiceOnFirstMessage({
        tenantId,
        leadId,
        brokerId: source.connection.userId,
        branchId: null,
        trigger: "first_message",
      });
    } catch {
      console.warn("[waha-cadence] outgoing_lead_service_start_failed");
    }
    // The broker took over from the phone: an AI still asking goes quiet (28/10).
    try {
      const { pauseAiAfterBrokerMessage } = await import("@/features/ai-agent/conversation-state-machine");
      await pauseAiAfterBrokerMessage({ tenantId, leadId, brokerId: source.connection.userId });
    } catch {
      console.warn("[waha-cadence] outgoing_lead_ai_pause_failed");
    }
  }
  metrics.persistMs = Date.now() - persistStart;

  // Invalidate cache and push realtime sync
  try {
    revalidatePath("/conversas");
    revalidatePath("/conversas/broker");
  } catch {
    // Cache invalidation is best-effort outside a render request.
  }
  if (source.kind === "connection" && source.connection.tenantId && source.connection.userId) {
    void publishConversationInvalidation({
      tenantId: source.connection.tenantId,
      participantUserIds: [source.connection.userId],
    }).catch(() => undefined);
  } else if (tenantId) {
    void publishConversationInvalidation({
      tenantId,
      participantUserIds: [],
    }).catch(() => undefined);
  }

  // ── 7.1 Agendar análise de inteligência conversacional com debounce de 60s ──
  if (leadId && tenantId && !contentless) {
    scheduleLeadConversationAnalysis(leadId, tenantId);
  }

  // ── 8. AI processing (optional, background, only for inbound to relay numbers) ──────────
  // Venda Automatizada (DEC-182): com negociação aberta, a mensagem é do agente de venda (nem pós-venda, nem IA de qualificação).
  let handledByAutoSale = false;
  if (!contentless && !isOutgoing && leadId && tenantId) {
    const { routeAutoSaleInbound } = await import("@/features/auto-sale/inbound");
    handledByAutoSale = await routeAutoSaleInbound({ tenantId, leadId, providerMessageId, body: event.message.body, messageKind: event.message.type });
  }
  let handledByPostSale = handledByAutoSale;
  if (!handledByAutoSale && !contentless && !isOutgoing && source.kind === "number" && leadId && tenantId) {
    const inboundMessage = event.message;
    const { routePostSaleInboundSafely } = await import("@/features/post-sale-audit/conversation-operations");
    handledByPostSale = await routePostSaleInboundSafely(async () => {
      const { handlePostSaleInbound } = await import("@/features/post-sale-audit/conversation");
      return handlePostSaleInbound({ tenantId, leadId, channelType: "waha", channelRef: source.number.id, text: inboundMessage.body ?? "", providerMessageId, messageKind: inboundMessage.type });
    }, { tenantId, leadId, channelType: "waha" });
  }
  // Lead com corretor e a IA sem conduzir (30/11): a IA pergunta se o corretor já falou com ele, pelo número da
  // empresa (o número da equipe e o WhatsApp do corretor ficam de fora em resolveTriggerSource).
  if (!handledByPostSale && !contentless && !isOutgoing && source.kind === "number" && leadId && tenantId) {
    const { handleBrokerContactCheckOnInbound } = await import("@/features/post-sale-audit/r0-sweep");
    handledByPostSale = await handleBrokerContactCheckOnInbound({ tenantId, leadId, channelType: "waha" });
  }
  if (!handledByPostSale && !contentless && !isOutgoing && source.kind === "number" && leadId && (await getSystemSetting(WAHA_AI_FEATURE)) === "true") {
    const { processInboundAiResponse } =
      await import("@/features/ai-agent/conversation-state-machine");
    const aiPromise = processInboundAiResponse({
      tenantId,
      leadId,
      phone: normalizedPhone,
      userMessageBody: event.message.body,
      communicationChannelId: null,
      providerMessageId: event.message.id,
      transport: "waha",
      wahaRunId: runId ?? undefined,
    }).catch((err) => console.error("[waha-ai] inbound.failed", err));
    after(() => aiPromise);
  }

  await markProcessed(db, registered.id);
  metrics.totalMs = Date.now() - metrics.startTime;

  // Log metrics (no PII)
  console.info("[waha/inbound] processed", {
    eventType: event.type,
    eventId: event.eventId,
    sessionId: event.sessionId,
    messageId: event.message.id,
    direction: isOutgoing ? "outgoing" : "incoming",
    source: event.message.source ?? null,
    remotePhoneHash: phoneHash(normalizedPhone).slice(0, 16),
    conversationId: null,
    hasLead: Boolean(leadId),
    hasClient: Boolean(clientId),
    eventDedupMs: metrics.eventDedupMs,
    sessionResolveMs: metrics.sessionResolveMs,
    leadResolveMs: metrics.leadResolveMs,
    persistMs: metrics.persistMs,
    totalMs: metrics.totalMs,
  });

  return { processed: 1 };
}

// ── Helpers ───────────────────────────────────────────────────────────────

async function resolveSession(
  db: ReturnType<typeof getDatabase>,
  sessionId: string,
): Promise<SessionSource | null> {
  if (!sessionId) return null;

  // 1. Try platform/tenant numbers first (relay sessions)
  const [number] = await db
    .select()
    .from(schema.wahaNumbers)
    .where(
      or(
        eq(schema.wahaNumbers.relaySessionId, sessionId),
        eq(schema.wahaNumbers.id, sessionId),
      ),
    )
    .limit(1);
  if (number) return { kind: "number", number };

  // 2. Broker-level connections (direct WAHA sessions)
  const [connection] = await db
    .select()
    .from(schema.whatsappConnections)
    .where(
      or(
        eq(schema.whatsappConnections.sessionName, sessionId),
        eq(schema.whatsappConnections.sessionId, sessionId),
        eq(schema.whatsappConnections.id, sessionId),
      ),
    )
    .limit(1);
  if (connection) return { kind: "connection", connection };

  // 3. Fallback for "default" or single-active session
  if (sessionId === "default" || sessionId === "session_default") {
    const [singleNumber] = await db
      .select()
      .from(schema.wahaNumbers)
      .where(eq(schema.wahaNumbers.status, "ready"))
      .limit(2);
    if (singleNumber) return { kind: "number", number: singleNumber };

    const [singleConnection] = await db
      .select()
      .from(schema.whatsappConnections)
      .where(eq(schema.whatsappConnections.status, "ready"))
      .limit(2);
    if (singleConnection) return { kind: "connection", connection: singleConnection };
  }

  return null;
}


/**
 * Resolve lead/client from phone number. Race-safe: uses transaction with
 * upsert for leads to prevent duplicate creation.
 */
async function resolveContact(
  db: ReturnType<typeof getDatabase>,
  source: SessionSource,
  tenantId: string,
  normalizedPhone: string,
  isOutgoing: boolean,
  /** Texto da mensagem do cliente: traz "(código abc1234)" quando ele veio por um link rastreável. */
  inboundText: string | null = null,
): Promise<{ leadId: string | null; clientId: string | null; runId: string | null; formerOwnerLead: boolean }> {
  let formerOwnerLead = false;
  let leadId: string | null = null;
  let clientId: string | null = null;
  let runId: string | null = null;

  // 0. Comunicação interna com Corretores, Equipe ou Números da Empresa:
  // NUNCA deve virar lead nem acionar IA de qualificação.
  const isBrokerOrTeam = await isBrokerOrTeamPhone(db, tenantId, normalizedPhone);
  const isTenantOfficial = await isTenantOfficialNumberPhone(db, tenantId, normalizedPhone);

  if (isBrokerOrTeam || isTenantOfficial) {
    return { leadId: null, clientId: null, runId: null, formerOwnerLead: false };
  }

  // For number-based flow, check cadence runs first
  if (source.kind === "number") {
    const hash = phoneHash(normalizedPhone);
    const [run] = await db
      .select()
      .from(schema.wahaCadenceRuns)
      .where(
        and(
          eq(schema.wahaCadenceRuns.wahaNumberId, source.number.id),
          eq(schema.wahaCadenceRuns.contactPhoneHash, hash),
        ),
      )
      .orderBy(desc(schema.wahaCadenceRuns.createdAt))
      .limit(1);

    if (run) {
      leadId = run.recipientType === "lead" ? run.recipientId : null;
      clientId = run.recipientType === "client" ? run.recipientId : null;
      runId = run.id;
    }
  }

  // Fallback: find lead by phone (scoped to tenant). Phone matching is
  // suffix-tolerant (samePhone semantics): leads stored with "+55", dashes or
  // parentheses must still resolve, matching what the UI displays.
  if (!leadId && !clientId) {
    const candidates = await db
      .select({
        id: schema.leads.id,
        telefone: schema.leads.telefone,
        corretorId: schema.leads.corretorId,
      })
      .from(schema.leads)
      .where(
        and(
          eq(schema.leads.tenantId, tenantId),
          phoneSuffixConditions(schema.leads.telefone, normalizedPhone),
        ),
      )
      .limit(5);
    const lead = candidates.find(
      (candidate) =>
        samePhoneSubscriber(candidate.telefone, normalizedPhone) &&
        (source.kind !== "connection" || candidate.corretorId === source.connection.userId),
    );
    if (lead) leadId = lead.id;

    // The lead moved on (reassigned, or its assignment removed) while the
    // conversation continues on this broker's WhatsApp: keep the messages on
    // the lead, but only for a lead this broker actually handled — never a
    // personal contact that happens to share the number.
    if (!leadId && source.kind === "connection" && source.connection.userId) {
      const previouslyHandled = candidates.filter((candidate) =>
        samePhoneSubscriber(candidate.telefone, normalizedPhone) && candidate.corretorId !== source.connection.userId);
      for (const candidate of previouslyHandled) {
        if (await wasLeadHandledByBroker(db, tenantId, candidate.id, source.connection.userId)) {
          leadId = candidate.id;
          formerOwnerLead = true;
          break;
        }
      }
    }
  }

  // Fallback: find client by phone (scoped to tenant, same tolerant match)
  if (!leadId && !clientId) {
    const candidates = await db
      .select({
        id: schema.clients.id,
        telefone: schema.clients.telefone,
        corretorId: schema.clients.corretorId,
      })
      .from(schema.clients)
      .where(
        and(
          eq(schema.clients.tenantId, tenantId),
          phoneSuffixConditions(schema.clients.telefone, normalizedPhone),
        ),
      )
      .limit(5);
    const client = candidates.find(
      (candidate) =>
        samePhoneSubscriber(candidate.telefone, normalizedPhone) &&
        (source.kind !== "connection" || candidate.corretorId === source.connection.userId),
    );
    if (client) clientId = client.id;
  }

  // Only the tenant-owned relay flow may create a new lead from an unknown
  // contact. A broker's personal WhatsApp is a restricted Lite workspace: an
  // unrelated inbound message must never enter tenant intake or AI qualification.
  if (
    shouldCreateSyntheticLead({
      sourceKind: source.kind,
      isOutgoing,
      hasLead: Boolean(leadId),
      hasClient: Boolean(clientId),
      isTenantOfficialNumber: isTenantOfficial,
      isBrokerOrTeam,
    })
  ) {
    const newLeadId = randomUUID();
    // Link rastreável (Marketing > Links): a mensagem pronta leva o código; o lead novo fica com essa origem.
    const trackingLink = await findLinkForAttribution(tenantId, extractLinkRef(inboundText));
    const trackingMetadata = trackingLink ? attributionMetadata(trackingLink) : null;
    const resolution = await db.transaction(async (tx) => {
      const phoneKey = await lockLeadCreationByPhone(tx, tenantId, normalizedPhone);
      const candidateLeads = await tx.select({ id: schema.leads.id, telefone: schema.leads.telefone, corretorId: schema.leads.corretorId })
        .from(schema.leads)
        .where(and(eq(schema.leads.tenantId, tenantId), sql`right(regexp_replace(${schema.leads.telefone}, '[^0-9]', '', 'g'), 8) = ${phoneKey}`));
      const matchingLead = candidateLeads.find((candidate) => samePhoneSubscriber(candidate.telefone, normalizedPhone));
      if (matchingLead) {
        const ownedByConnection = source.kind !== "connection" || matchingLead.corretorId === source.connection.userId;
        return { leadId: ownedByConnection ? matchingLead.id : null, clientId: null, created: false };
      }
      const candidateClients = await tx.select({ id: schema.clients.id, telefone: schema.clients.telefone, corretorId: schema.clients.corretorId })
        .from(schema.clients)
        .where(and(eq(schema.clients.tenantId, tenantId), sql`right(regexp_replace(${schema.clients.telefone}, '[^0-9]', '', 'g'), 8) = ${phoneKey}`));
      const matchingClient = candidateClients.find((candidate) => samePhoneSubscriber(candidate.telefone, normalizedPhone));
      if (matchingClient) {
        const ownedByConnection = source.kind !== "connection" || matchingClient.corretorId === source.connection.userId;
        return { leadId: null, clientId: ownedByConnection ? matchingClient.id : null, created: false };
      }
      await tx.insert(schema.leads).values({
        id: newLeadId,
        tenantId,
        corretorId: source.kind === "connection" ? source.connection.userId : undefined,
        nome: `Lead WhatsApp (${normalizedPhone.slice(-4)})`,
        telefone: normalizedPhone,
        origem: "webhook",
        status: "new",
        serviceStartedAt: new Date(),
        ...(trackingMetadata ? { sourceMetadata: trackingMetadata, sourceCampaign: trackingMetadata.utm_campaign ?? null } : {}),
      });
      return { leadId: newLeadId, clientId: null, created: true };
    });
    leadId = resolution.leadId;
    clientId = resolution.clientId;
    if (resolution.created) console.info("[waha/inbound] new_lead_created", { tenantId, leadId: newLeadId });
  }

  return { leadId, clientId, runId, formerOwnerLead };
}

async function markProcessed(db: ReturnType<typeof getDatabase>, eventId: string) {
  await db
    .update(schema.wahaWebhookEvents)
    .set({ status: "processed", processedAt: new Date() })
    .where(eq(schema.wahaWebhookEvents.id, eventId));
}

/** The broker once owned or accepted this lead (distribution history or an accepted offer). */
async function wasLeadHandledByBroker(db: ReturnType<typeof getDatabase>, tenantId: string, leadId: string, brokerId: string) {
  const [event] = await db.select({ id: schema.leadDistributionEvents.id }).from(schema.leadDistributionEvents)
    .where(and(
      eq(schema.leadDistributionEvents.tenantId, tenantId),
      eq(schema.leadDistributionEvents.leadId, leadId),
      or(eq(schema.leadDistributionEvents.previousOwnerId, brokerId), eq(schema.leadDistributionEvents.newOwnerId, brokerId)),
    ))
    .limit(1);
  if (event) return true;
  const [offer] = await db.select({ id: schema.leadOffers.id }).from(schema.leadOffers)
    .where(and(eq(schema.leadOffers.tenantId, tenantId), eq(schema.leadOffers.leadId, leadId), eq(schema.leadOffers.brokerId, brokerId), eq(schema.leadOffers.status, "ACCEPTED")))
    .limit(1);
  return Boolean(offer);
}

export type IgnoredBrokerContact = "proprio_corretor" | "lead_sem_corretor" | "lead_de_outro_corretor" | "nao_e_lead";

/**
 * Why a message on a broker's own WhatsApp was not kept. "proprio_corretor"
 * is the signature of the relay attributing an @lid reply to the broker;
 * "lead_sem_corretor" is a lead whose assignment was removed mid-conversation.
 */
export function classifyIgnoredBrokerContact(input: { isOwner: boolean; matchingLeadOwners: ReadonlyArray<string | null> }): IgnoredBrokerContact {
  if (input.isOwner) return "proprio_corretor";
  if (input.matchingLeadOwners.some((owner) => owner === null)) return "lead_sem_corretor";
  if (input.matchingLeadOwners.length) return "lead_de_outro_corretor";
  return "nao_e_lead";
}

async function describeIgnoredBrokerContact(db: ReturnType<typeof getDatabase>, tenantId: string, brokerUserId: string | null, normalizedPhone: string) {
  const [owner] = brokerUserId
    ? await db.select({ phone: schema.brokerProfiles.phone }).from(schema.brokerProfiles)
      .where(and(eq(schema.brokerProfiles.tenantId, tenantId), eq(schema.brokerProfiles.userId, brokerUserId))).limit(1)
    : [];
  const leads = await db.select({ telefone: schema.leads.telefone, corretorId: schema.leads.corretorId }).from(schema.leads)
    .where(and(eq(schema.leads.tenantId, tenantId), isNull(schema.leads.deletedAt), phoneSuffixConditions(schema.leads.telefone, normalizedPhone)))
    .limit(10);
  return classifyIgnoredBrokerContact({
    isOwner: Boolean(owner?.phone && samePhoneSubscriber(owner.phone, normalizedPhone)),
    matchingLeadOwners: leads.filter((lead) => samePhoneSubscriber(lead.telefone, normalizedPhone)).map((lead) => lead.corretorId),
  });
}

/** Company number (WhatsApp da diretoria): only conversations with brokers/team are kept. */
export function shouldKeepTenantChannelMessage(input: { isBrokerOrTeam: boolean }) {
  return input.isBrokerOrTeam;
}

async function markIgnored(db: ReturnType<typeof getDatabase>, eventId: string, code: string) {
  await db
    .update(schema.wahaWebhookEvents)
    .set({ status: "ignored", errorCode: code, processedAt: new Date() })
    .where(eq(schema.wahaWebhookEvents.id, eventId));
}

/**
 * Egress (14/11): cada mensagem que chegava relia os telefones de todos os corretores e os números oficiais
 * (~85 mil vezes por dia). As listas ficam 30 s em memória por empresa; um telefone novo vale em até 30 s.
 * Em teste não há cache (cada teste monta o próprio banco).
 */
const PHONE_LIST_TTL_MS = 30_000;
const phoneListCache = new Map<string, { at: number; value: Promise<(string | null)[]> }>();
function cachedPhoneList(key: string, load: () => Promise<(string | null)[]>) {
  if (process.env.NODE_ENV === "test") return load();
  const now = Date.now();
  const hit = phoneListCache.get(key);
  if (hit && now - hit.at < PHONE_LIST_TTL_MS) return hit.value;
  const value = load();
  phoneListCache.set(key, { at: now, value });
  value.catch(() => {
    if (phoneListCache.get(key)?.value === value) phoneListCache.delete(key);
  });
  return value;
}

/**
 * Whether the phone belongs to a broker or team member in the tenant.
 */
export async function isBrokerOrTeamPhone(
  db: ReturnType<typeof getDatabase>,
  tenantId: string,
  normalizedPhone: string,
): Promise<boolean> {
  const phones = await cachedPhoneList(`brokers:${tenantId}`, async () => (await db
    .select({ phone: schema.brokerProfiles.phone })
    .from(schema.brokerProfiles)
    .where(eq(schema.brokerProfiles.tenantId, tenantId))).map((entry) => entry.phone));

  return phones.some((phone) => Boolean(phone) && samePhoneSubscriber(phone!, normalizedPhone));
}

/**
 * Whether the phone belongs to the tenant's own official WhatsApp presence:
 * relay numbers (wahaNumbers) or an active Meta Cloud channel. Used both to
 * suppress synthetic leads and to allow broker outgoing messages to persist
 * without a lead/client (the Lite "tenant official" thread).
 */
async function isTenantOfficialNumberPhone(
  db: ReturnType<typeof getDatabase>,
  tenantId: string,
  normalizedPhone: string,
): Promise<boolean> {
  const phones = await cachedPhoneList(`official:${tenantId}`, async () => {
    const [numbers, channels] = await Promise.all([
      db
        .select({ phone: schema.wahaNumbers.displayPhoneNumber })
        .from(schema.wahaNumbers)
        .where(
          or(
            eq(schema.wahaNumbers.tenantId, tenantId),
            isNull(schema.wahaNumbers.tenantId),
          ),
        ),
      db
        .select({ phone: schema.communicationChannels.displayPhoneNumber })
        .from(schema.communicationChannels)
        .where(
          and(
            eq(schema.communicationChannels.tenantId, tenantId),
            eq(schema.communicationChannels.status, "active"),
          ),
        ),
    ]);
    return [...numbers, ...channels].map((entry) => entry.phone);
  });
  return phones.some((phone) => Boolean(phone) && samePhoneSubscriber(phone!, normalizedPhone));
}


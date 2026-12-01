import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { after } from "next/server";

import { getDatabase, schema } from "@/shared/db";
import { handleLeadOfferWebhookResponse } from "@/features/lead-distribution/offers";
import { publishConversationInvalidation } from "@/features/notifications/realtime-sync";
import { decryptChannelSecret } from "./secret-crypto";
import { sendMetaCloudText } from "./meta-cloud-client";
import { getMetaCloudServerConfig } from "./meta-cloud-config";
import {
  downloadMetaMediaObject,
  isConversationMediaEnabled,
  normalizeMediaKind,
  storeConversationMedia,
  type ConversationMediaKind,
} from "./conversation-media";
import { META_CLOUD_PROVIDER } from "./types";
import { describeUnsupportedMessage } from "./meta-unsupported-message";
import { readCtwaAdReferral } from "./meta-ctwa-referral";
import { channelLeadIntakeKey, parseChannelLeadIntake, resolveChannelLeadIntakeRoute } from "./channel-lead-intake";
import { BROKER_ACQUISITION_QUEUE_NAME, ensureBrokerAcquisitionQueue, isBrokerRecruitmentMessage } from "./broker-acquisition";
import { getSystemSetting } from "@/features/system-settings/queries";
import { internalContactCode } from "@/features/internal-contacts/decision";
import { checkInternalContact } from "@/features/internal-contacts/queries";
import { COEXISTENCE_WEBHOOK_FIELDS } from "./meta-coexistence-events";
import type { MetaWebhookPayload, MetaWebhookStatus } from "./types";
import { shouldStartOrResumeAiQualification } from "@/features/qualification-engine/service";
import { isDistributedPartialQualification } from "@/features/ai-agent/distributed-resume";
import { scheduleLeadConversationAnalysis } from "@/features/conversation-intelligence/trigger";
import { resolveMetaOutboundChannel } from "./meta-channel-router";
import { shouldRecoverInitialQualificationAfterOutboundFailure } from "./post-sale-conversation-domain";

export async function isMetaCloudWhatsAppEnabled() {
  const [row] = await getDatabase()
    .select({ value: schema.systemSettings.value })
    .from(schema.systemSettings)
    .where(eq(schema.systemSettings.key, "feature_whatsapp_meta_cloud_enabled"))
    .limit(1);
  return row ? row.value !== "false" && row.value !== "disabled" : true;
}

/**
 * The official number to send from. With more than one number (e.g. a
 * WhatsApp Business app number in coexistence), a reply goes out on the
 * number the customer last wrote to: only that number has the customer's
 * 24h window. Otherwise the default number.
 */
export async function getPreferredMetaCloudChannel(input: {
  tenantId: string;
  branchId?: string | null;
  userId?: string | null;
  leadId?: string | null;
  clientId?: string | null;
  customerPhone?: string | null;
}) {
  const recipientType = input.leadId ? "lead" : input.clientId ? "client" : input.userId ? "user" : "lead";
  return resolveMetaOutboundChannel({
    tenantId: input.tenantId,
    recipientType,
    recipientId: input.leadId ?? input.clientId ?? input.userId,
    leadId: input.leadId,
    clientId: input.clientId,
    customerPhone: input.customerPhone,
  });
}

export async function sendMetaCloudChannelText(input: { channel: typeof schema.communicationChannels.$inferSelect; to: string; body: string }) {
  if (input.channel.registrationStatus !== "registered") {
    throw new Error("O número oficial ainda não foi ativado para a Cloud API.");
  }
  if (!input.channel.phoneNumberId || !input.channel.accessTokenCiphertext) {
    throw new Error("Canal corporativo incompleto.");
  }
  const accessToken = decryptChannelSecret(
    input.channel.accessTokenCiphertext,
    getMetaCloudServerConfig().tokenEncryptionKey,
  );
  const response = await sendMetaCloudText({
    phoneNumberId: input.channel.phoneNumberId,
    accessToken,
    to: input.to,
    body: input.body,
  });
  const messageId = response.messages?.[0]?.id;
  if (!messageId) throw new Error("A Meta não retornou o ID da mensagem.");
  return { messageId };
}

import { normalizePhone } from "@/shared/utils/phone";
import { profileNameToReplace } from "./recovered-qualification-core";
export { normalizePhone };

/** Extracts the provider media id for any supported inbound media type. */
function getMetaInboundMediaId(message: import("./types").MetaWebhookMessage, kind: string): string | null {
  if (kind === "audio") return (message.audio as { id?: string } | undefined)?.id ?? null;
  if (kind === "image") return (message.image as { id?: string } | undefined)?.id ?? null;
  if (kind === "video") return (message.video as { id?: string } | undefined)?.id ?? null;
  if (kind === "document") return (message.document as { id?: string; filename?: string } | undefined)?.id ?? null;
  if (kind === "sticker") return (message.sticker as { id?: string } | undefined)?.id ?? null;
  return null;
}

export function samePhone(left: string, right: string) {
  const a = normalizePhone(left);
  const b = normalizePhone(right);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.endsWith(b) || b.endsWith(a)) return true;
  const a11 = a.length >= 11 ? a.slice(-11) : a;
  const b11 = b.length >= 11 ? b.slice(-11) : b;
  if (a11 === b11) return true;
  const a10 = a.length >= 10 ? a.slice(-10) : a;
  const b10 = b.length >= 10 ? b.slice(-10) : b;
  if (a10 === b10) return true;
  const a8 = a.length >= 8 ? a.slice(-8) : a;
  const b8 = b.length >= 8 ? b.slice(-8) : b;
  return a8.length >= 8 && a8 === b8;
}

/**
 * Offer statuses a Meta delivery status may move forward from: "delivered"
 * only from an offer still pending or sent, "read" also from delivered. Final
 * statuses (accepted, declined, expired, cancelled) never change here.
 */
export function offerStatusesBefore(metaStatus: string): Array<"PENDING" | "SENT" | "DELIVERED"> {
  return metaStatus === "read" ? ["PENDING", "SENT", "DELIVERED"] : ["PENDING", "SENT"];
}

export function matchesKnownBrokerPhone(phone: string, brokerPhones: readonly string[]) {
  return brokerPhones.some((brokerPhone) => samePhone(brokerPhone, phone));
}

export function getMetaDeliveryFailure(status: { errors?: Array<{ code?: number; title?: string; message?: string }> }) {
  const error = status.errors?.[0];
  if (!error) return { code: "META_DELIVERY_FAILED", message: "A Meta não informou o motivo da falha de entrega." };
  const title = error.title?.trim() || "A Meta recusou a entrega para este destinatário.";
  return { code: String(error.code ?? "META_DELIVERY_FAILED"), message: title.slice(0, 240) };
}

/**
 * Meta's price of the message (per-message pricing): category, charged or not, price type.
 * Raw SQL on columns added by drizzle/0212 (not in the Drizzle schema), so it works before
 * the migration: a missing column is ignored and the funnel falls back to the rate card.
 */
async function recordOutboundPricing(outboundId: string, pricing: NonNullable<MetaWebhookStatus["pricing"]>) {
  try {
    await getDatabase().execute(sql`update whatsapp_outbound_messages
      set pricing_category = ${pricing.category ?? null}, pricing_billable = ${typeof pricing.billable === "boolean" ? pricing.billable : null}, pricing_type = ${pricing.type ?? null}
      where id = ${outboundId}`);
  } catch (error) {
    const code = (error as { code?: string; cause?: { code?: string } })?.code ?? (error as { cause?: { code?: string } })?.cause?.code;
    if (code !== "42703") console.warn("[meta-webhook] pricing not recorded", error instanceof Error ? error.message.slice(0, 160) : error);
  }
}

async function registerWebhookEvent(input: { channelId: string | null; externalEventId: string; eventType: string; payloadHash: string }) {
  const [event] = await getDatabase().insert(schema.communicationChannelWebhookEvents).values({
    id: randomUUID(), channelId: input.channelId, provider: META_CLOUD_PROVIDER, externalEventId: input.externalEventId, eventType: input.eventType, payloadHash: input.payloadHash,
  }).onConflictDoNothing().returning({ id: schema.communicationChannelWebhookEvents.id });
  return event?.id ?? null;
}

async function setWebhookEventResult(id: string, status: string, errorCode?: string) {
  await getDatabase().update(schema.communicationChannelWebhookEvents).set({ status, errorCode: errorCode ?? null, processedAt: new Date() }).where(eq(schema.communicationChannelWebhookEvents.id, id));
}

export async function ingestMetaCloudWebhook(payload: MetaWebhookPayload, rawPayload: string) {
  const payloadHash = createHash("sha256").update(rawPayload).digest("hex");
  if (payload.object !== "whatsapp_business_account") return { processed: 0, ignored: 1 };
  let processed = 0;
  let ignored = 0;
  const db = getDatabase();

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      // A WhatsApp Business app number in coexistence: app messages, history,
      // contacts and disconnection. Never customer turns (no AI, no intake).
      if (change.field && COEXISTENCE_WEBHOOK_FIELDS.has(change.field)) {
        const { ingestCoexistenceChange } = await import("./meta-coexistence-ingest");
        const result = await ingestCoexistenceChange({ wabaId: entry.id, field: change.field, value: change.value as Parameters<typeof ingestCoexistenceChange>[0]["value"] })
          .catch((error) => {
            console.error("[whatsapp/coexistence] ingest.failed", { field: change.field, error: error instanceof Error ? error.message.slice(0, 240) : "unknown_error" });
            return { processed: 0, ignored: 1 };
          });
        processed += result.processed;
        ignored += result.ignored;
        continue;
      }
      if (change.field !== "messages") continue;
      const phoneNumberId = change.value?.metadata?.phone_number_id;
      if (!phoneNumberId) { ignored += 1; continue; }
      const [channel] = await db.select().from(schema.communicationChannels).where(and(eq(schema.communicationChannels.provider, META_CLOUD_PROVIDER), eq(schema.communicationChannels.phoneNumberId, phoneNumberId))).limit(1);
      if (!channel || channel.status !== "active") {
        await registerWebhookEvent({ channelId: channel?.id ?? null, externalEventId: `unknown:${payloadHash}`, eventType: "messages", payloadHash });
        ignored += 1;
        continue;
      }
      await db.update(schema.communicationChannels).set({ lastWebhookAt: new Date(), updatedAt: new Date() }).where(eq(schema.communicationChannels.id, channel.id));
      const brokerProfiles = await db
        .select({ id: schema.brokerProfiles.id, phone: schema.brokerProfiles.phone })
        .from(schema.brokerProfiles)
        .where(eq(schema.brokerProfiles.tenantId, channel.tenantId));

      for (const message of change.value?.messages ?? []) {
        const eventId = await registerWebhookEvent({ channelId: channel.id, externalEventId: message.id, eventType: `message.${message.type ?? "unknown"}`, payloadHash });
        if (!eventId) continue;

        // Extract button response text/payload or standard text body
        const messageKind = (["audio", "image", "document", "video", "sticker"] as const).includes(message.type as "audio" | "image" | "document" | "video" | "sticker") ? message.type as "audio" | "image" | "document" | "video" | "sticker" : "text";
        let text = message.type === "text" ? message.text?.body?.trim() ?? "" : "";
        let buttonText: string | undefined;
        let buttonPayload: string | undefined;

        if (message.type === "button") {
          buttonText = message.button?.text?.trim();
          buttonPayload = message.button?.payload?.trim();
          text = buttonText || buttonPayload || text;
        } else if (message.type === "interactive") {
          buttonText = message.interactive?.button_reply?.title?.trim();
          buttonPayload = message.interactive?.button_reply?.id?.trim();
          text = buttonText || buttonPayload || text;
        }

        // DEC-098: download official conversation media inbound and persist it
        // in the tenant's private R2 prefix. A failed download never drops the
        // message: it is stored with media metadata but no storage key and the
        // workspace renders it as unavailable.
        const inboundMediaKind = normalizeMediaKind(message.type === "sticker" ? "image" : message.type);
        const inboundMediaId = inboundMediaKind ? getMetaInboundMediaId(message, message.type ?? "") : null;
        let mediaColumns: {
          kind: ConversationMediaKind;
          mimeType: string;
          filename: string | null;
          sizeBytes: number;
          storageKey: string | null;
        } | null = null;
        if (inboundMediaKind && inboundMediaId && (await isConversationMediaEnabled())) {
          try {
            const mediaId = inboundMediaId;
            const downloaded = await downloadMetaMediaObject({ channel, mediaId });
            const persistedMessageId = randomUUID();
            const stored = await storeConversationMedia({
              tenantId: channel.tenantId,
              messageId: persistedMessageId,
              kind: inboundMediaKind,
              mimeType: downloaded.mimeType,
              filename: downloaded.filename,
              body: downloaded.body,
            });
            mediaColumns = {
              kind: stored.kind,
              mimeType: stored.mimeType,
              filename: stored.filename,
              sizeBytes: stored.sizeBytes,
              storageKey: stored.storageKey,
            };
          } catch (mediaError) {
            console.error("[whatsapp] media.download_failed", {
              tenantId: channel.tenantId,
              providerMessageId: message.id,
              kind: inboundMediaKind,
              error: mediaError instanceof Error ? mediaError.message.slice(0, 240) : "unknown_error",
            });
          }
        }

        const phone = normalizePhone(message.from);
        const brokerProfile = brokerProfiles.find((profile) => matchesKnownBrokerPhone(phone, [profile.phone]));

        // Check if message is a response to a lead offer before persisting it as
        // a broker-channel message. A broker must never be turned into a lead.
        if (text) {
          await handleLeadOfferWebhookResponse({
            tenantId: channel.tenantId,
            phone: message.from,
            buttonText: buttonText || text,
            buttonPayload: buttonPayload,
            providerMessageId: message.context?.id,
          });
        }

        if (brokerProfile) {
          await db.insert(schema.whatsappMessages).values({
            id: randomUUID(),
            tenantId: channel.tenantId,
            leadId: null,
            clientId: null,
            communicationChannelId: channel.id,
            provider: META_CLOUD_PROVIDER,
            providerStatus: "received",
            messageId: message.id,
            phone,
            direction: "incoming",
            body: text || `[${messageKind}]`,
            ...(mediaColumns ? { mediaKind: mediaColumns.kind, mediaMimeType: mediaColumns.mimeType, mediaFilename: mediaColumns.filename, mediaSizeBytes: mediaColumns.sizeBytes, mediaStorageKey: mediaColumns.storageKey, mediaProviderId: inboundMediaId } : {}),
            sentAt: message.timestamp ? new Date(Number(message.timestamp) * 1000) : new Date(),
          }).onConflictDoNothing({ target: [schema.whatsappMessages.tenantId, schema.whatsappMessages.messageId] });
          console.info("[whatsapp/broker-channel] inbound.received", { tenantId: channel.tenantId, brokerProfileId: brokerProfile.id, messageKind });
          void publishConversationInvalidation({ tenantId: channel.tenantId }).catch(() => undefined);
          await setWebhookEventResult(eventId, "processed");
          processed += 1;
          continue;
        }

        // Contato interno (equipe ativa ou "Números internos" do diretor): a mensagem fica no histórico, sem lead,
        // sem IA e sem distribuição. O motivo fica no evento do webhook.
        const internalContact = await checkInternalContact(channel.tenantId, phone);
        if (internalContact.internal) {
          await db.insert(schema.whatsappMessages).values({
            id: randomUUID(),
            tenantId: channel.tenantId,
            leadId: null,
            clientId: null,
            communicationChannelId: channel.id,
            provider: META_CLOUD_PROVIDER,
            providerStatus: "received",
            messageId: message.id,
            phone,
            direction: "incoming",
            body: text || `[${messageKind}]`,
            ...(mediaColumns ? { mediaKind: mediaColumns.kind, mediaMimeType: mediaColumns.mimeType, mediaFilename: mediaColumns.filename, mediaSizeBytes: mediaColumns.sizeBytes, mediaStorageKey: mediaColumns.storageKey, mediaProviderId: inboundMediaId } : {}),
            sentAt: message.timestamp ? new Date(Number(message.timestamp) * 1000) : new Date(),
          }).onConflictDoNothing({ target: [schema.whatsappMessages.tenantId, schema.whatsappMessages.messageId] });
          console.info("[whatsapp/internal-contact] inbound.kept_out", { tenantId: channel.tenantId, reason: internalContact.reason, messageKind });
          void publishConversationInvalidation({ tenantId: channel.tenantId }).catch(() => undefined);
          await setWebhookEventResult(eventId, "processed", internalContactCode(internalContact));
          processed += 1;
          continue;
        }

        // Meta delivers some customer messages as "unsupported" (often the first
        // message from an ad, or a format the API cannot show). It is still a
        // customer writing: kept with Meta's reason, so the conversation shows
        // it and the contact becomes a lead (the AI does not answer it).
        const unsupported = message.type === "unsupported" ? describeUnsupportedMessage(message) : null;
        if (unsupported) {
          text = unsupported.text;
          console.info("[whatsapp] inbound.unsupported", { tenantId: channel.tenantId, channelId: channel.id, errors: message.errors ?? null, unsupported: message.unsupported ?? null, referral: message.referral ? { source_type: message.referral.source_type, source_id: message.referral.source_id, headline: message.referral.headline } : null });
        }
        if (!text && messageKind === "text" && message.type !== "text" && !mediaColumns) { await setWebhookEventResult(eventId, "discarded", "unsupported_message_type"); ignored += 1; continue; }
        // OPTIMIZED: Query only leads matching the incoming phone (last 8 digits) instead of fetching ALL leads
        const incomingDigits = normalizePhone(phone);
        const suffix8 = incomingDigits.slice(-8);
        const suffix10 = incomingDigits.slice(-10);
        const suffix11 = incomingDigits.slice(-11);
        const phoneConditions = [suffix8, suffix10, suffix11]
          .filter((s) => s.length >= 8)
          .map((s) => sql`regexp_replace(${schema.leads.telefone}, '[^0-9]', '', 'g') LIKE ${'%' + s}`);
        const leads = phoneConditions.length
        ? await db.select({ id: schema.leads.id, nome: schema.leads.nome, phone: schema.leads.telefone, queueId: schema.leads.queueId, status: schema.leads.status, qualificationStatus: schema.leads.qualificationStatus, qualificationState: schema.leads.qualificationState, corretorId: schema.leads.corretorId })
              .from(schema.leads)
              .where(and(eq(schema.leads.tenantId, channel.tenantId), isNull(schema.leads.deletedAt), or(...phoneConditions)))
          : [];
        const clientPhoneConditions = [suffix8, suffix10, suffix11]
          .filter((s) => s.length >= 8)
          .map((s) => sql`regexp_replace(${schema.clients.telefone}, '[^0-9]', '', 'g') LIKE ${'%' + s}`);
        const clients = clientPhoneConditions.length
          ? await db.select({ id: schema.clients.id, phone: schema.clients.telefone })
              .from(schema.clients)
              .where(and(eq(schema.clients.tenantId, channel.tenantId), or(...clientPhoneConditions)))
          : [];
        const matchingLeads = leads.filter((item) => samePhone(item.phone, phone));
        const lead = matchingLeads.find((item) => ["in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply"].includes(item.status)) ?? matchingLeads[0];
        const matchedClient = clients.find((item) => samePhone(item.phone, phone));
        const activeLeadId = lead?.id;
        // Lead que entrou sem nome (recuperado do histórico, 1/12/2026): o nome do perfil do WhatsApp troca o provisório.
        if (lead) {
          const contactName = change.value?.contacts?.find((contact) => contact.wa_id === message.from)?.profile?.name ?? change.value?.contacts?.[0]?.profile?.name;
          const betterName = profileNameToReplace(lead.nome, contactName);
          if (betterName) {
            await db.update(schema.leads).set({ nome: betterName, updatedAt: new Date() })
              .where(and(eq(schema.leads.id, lead.id), eq(schema.leads.tenantId, channel.tenantId)))
              .catch(() => undefined);
          }
        }
        // Unknown first messages are retained as channel history only. Lead
        // creation is restricted to the governed intake/integration flow;
        // this prevents internal or unsolicited WhatsApp messages from being
        // distributed as synthetic leads. The one governed exception is a
        // first message from a click-to-WhatsApp ad (see meta-ctwa-intake), and
        // a new contact on a number the director dedicated to ads.
        const unknownContact = !lead && !matchedClient;
        const ctwaReferral = unknownContact ? readCtwaAdReferral(message.referral) : null;
        const coexistence = channel.onboardingMode === "coexistence";
        const channelIntake = unknownContact || coexistence
          ? parseChannelLeadIntake(await getSystemSetting(channelLeadIntakeKey(channel.id)).catch(() => null))
          : null;
        const intakeRoute = resolveChannelLeadIntakeRoute({
          knownLeadOrClient: !unknownContact,
          existingLeadId: lead?.id,
          existingLeadQueueId: lead?.queueId,
          intake: channelIntake,
        });
        // A number kept in the WhatsApp Business app (coexistence) has its own
        // automation there: its leads and messages are only received, the AI
        // never talks to them, unless the director turned the AI on for it.
        // Aquisição Corretores (24/11): a new contact whose first message asks for work or partnership
        // (the partnership ad's ready message, "tem vaga?", "quero ser corretor", 30/11) is not a customer.
        // Lead in that queue, never qualified by the AI, even when the campaign's capture is off. A message
        // Meta does not deliver (131060) has no text to read: the AI turn checks every later message too.
        const brokerAcquisition = unknownContact && !unsupported && isBrokerRecruitmentMessage(text);
        const brokerAcquisitionQueueId = brokerAcquisition ? await ensureBrokerAcquisitionQueue(channel.tenantId).catch((error) => {
          console.error("[whatsapp/broker-acquisition] queue.failed", { tenantId: channel.tenantId, error: error instanceof Error ? error.message.slice(0, 240) : "unknown_error" });
          return null;
        }) : null;
        const skipAiQualification = Boolean(brokerAcquisitionQueueId) || (coexistence && !channelIntake?.aiQualification);

        await db.insert(schema.whatsappMessages).values({
          id: randomUUID(),
          tenantId: channel.tenantId,
          leadId: activeLeadId ?? null,
          clientId: matchedClient?.id ?? null,
          communicationChannelId: channel.id,
          provider: META_CLOUD_PROVIDER,
          providerStatus: "received",
          messageId: message.id,
          phone,
          direction: "incoming",
          body: text || `[${messageKind}]`,
          ...(mediaColumns ? { mediaKind: mediaColumns.kind, mediaMimeType: mediaColumns.mimeType, mediaFilename: mediaColumns.filename, mediaSizeBytes: mediaColumns.sizeBytes, mediaStorageKey: mediaColumns.storageKey, mediaProviderId: inboundMediaId } : {}),
          sentAt: message.timestamp ? new Date(Number(message.timestamp) * 1000) : new Date(),
        }).onConflictDoNothing({ target: [schema.whatsappMessages.tenantId, schema.whatsappMessages.messageId] });
        if (activeLeadId) scheduleLeadConversationAnalysis(activeLeadId, channel.tenantId);
        void publishConversationInvalidation({
          tenantId: channel.tenantId,
          participantUserIds: [lead?.corretorId],
        }).catch(() => undefined);

        if (ctwaReferral || intakeRoute.kind === "create_lead" || brokerAcquisitionQueueId) {
          const profileName = change.value?.contacts?.find((contact) => contact.wa_id === message.from)?.profile?.name ?? change.value?.contacts?.[0]?.profile?.name;
          const receivedAt = message.timestamp ? new Date(Number(message.timestamp) * 1000) : new Date();
          const acquisitionIntake = brokerAcquisitionQueueId
            ? { enabled: true, queueId: brokerAcquisitionQueueId, label: BROKER_ACQUISITION_QUEUE_NAME, aiQualification: false }
            : null;
          const ctwaPromise = import("./meta-ctwa-intake").then(({ ingestCtwaLead, ingestChannelLead }) => ctwaReferral
            ? ingestCtwaLead({ tenantId: channel.tenantId, phone, profileName, referral: ctwaReferral, providerMessageId: message.id, receivedAt, channelIntake, skipAiQualification, queueOverride: acquisitionIntake ? { queueId: acquisitionIntake.queueId, label: acquisitionIntake.label } : null })
            : ingestChannelLead({ tenantId: channel.tenantId, channelId: channel.id, phone, profileName, providerMessageId: message.id, receivedAt, intake: acquisitionIntake ?? (intakeRoute.kind === "create_lead" ? intakeRoute.intake : channelIntake!), skipAiQualification }),
          ).then(async (result) => {
            if (result.status !== "ignored") {
              await db.update(schema.whatsappMessages).set({ leadId: result.leadId })
                .where(and(eq(schema.whatsappMessages.tenantId, channel.tenantId), eq(schema.whatsappMessages.messageId, message.id), isNull(schema.whatsappMessages.leadId)));
              void publishConversationInvalidation({ tenantId: channel.tenantId }).catch(() => undefined);
            }
            console.info("[meta-ctwa] inbound.completed", { tenantId: channel.tenantId, status: result.status, ...(result.status === "ignored" ? { reason: result.reason } : { leadId: result.leadId }) });
          }).catch((error) => {
            console.error("[meta-ctwa] inbound.failed", { tenantId: channel.tenantId, error: error instanceof Error ? error.message.slice(0, 240) : "unknown_error" });
          });
          try {
            after(() => ctwaPromise);
          } catch {
            // Fallback: non-blocking execution outside a Next.js request context.
          }
        }

        // Venda Automatizada (DEC-182): com negociação aberta, a mensagem é do agente de venda (sem qualificação).
        let handledByAutoSale = false;
        if (activeLeadId && !unsupported) {
          const { routeAutoSaleInbound } = await import("@/features/auto-sale/inbound");
          handledByAutoSale = await routeAutoSaleInbound({ tenantId: channel.tenantId, leadId: activeLeadId, providerMessageId: message.id, body: text, messageKind });
        }

        let handledByPostSale = false;
        if (activeLeadId && !unsupported && !handledByAutoSale) {
          const { routePostSaleInboundSafely } = await import("@/features/post-sale-audit/conversation-operations");
          handledByPostSale = await routePostSaleInboundSafely(async () => {
            const { handlePostSaleInbound } = await import("@/features/post-sale-audit/conversation");
            return handlePostSaleInbound({ tenantId: channel.tenantId, leadId: activeLeadId, channelType: "meta", channelRef: channel.id, text, providerMessageId: message.id, messageKind });
          }, { tenantId: channel.tenantId, leadId: activeLeadId, channelType: "meta" });
        }

        // Lead com corretor e a IA sem conduzir (30/11): a IA pergunta se o corretor já falou com ele, também na Coex.
        let handledByBrokerCheck = false;
        if (activeLeadId && lead?.corretorId && !unsupported && !handledByAutoSale && !handledByPostSale) {
          const { handleBrokerContactCheckOnInbound } = await import("@/features/post-sale-audit/r0-sweep");
          handledByBrokerCheck = await handleBrokerContactCheckOnInbound({ tenantId: channel.tenantId, leadId: activeLeadId, channelType: "meta" });
        }

        if (handledByAutoSale) {
          console.info("[auto-sale] meta_inbound_routed", { tenantId: channel.tenantId, leadId: activeLeadId });
        } else if (handledByPostSale) {
          console.info("[post-sale-audit] meta_inbound_routed", { tenantId: channel.tenantId, leadId: activeLeadId });
        } else if (handledByBrokerCheck) {
          console.info("[post-sale-r0] meta_inbound_broker_check", { tenantId: channel.tenantId, leadId: activeLeadId });
        } else if (unsupported) {
          console.info("[ai-wpp] inbound.ignored_unsupported_message", { tenantId: channel.tenantId, leadId: activeLeadId ?? null });
        } else if (skipAiQualification && activeLeadId) {
          console.info("[ai-wpp] inbound.ignored_coexistence_number", { tenantId: channel.tenantId, leadId: activeLeadId });
        } else if (activeLeadId && lead?.qualificationStatus === "cold") {
          const coldLeadPromise = import("@/features/ai-qualification/service").then(({ handleColdLeadInbound }) => handleColdLeadInbound({
            tenantId: channel.tenantId,
            leadId: activeLeadId,
            phone: message.from,
            text,
            messageKind,
            communicationChannelId: channel.id,
            providerMessageId: message.id,
          })).then((result) => {
            console.info("[cold-lead-reactivation] inbound.completed", {
              tenantId: channel.tenantId,
              leadId: activeLeadId,
              action: result.action,
              handled: result.handled,
            });
          }).catch((error) => {
            console.error("[cold-lead-reactivation] inbound.failed", {
              tenantId: channel.tenantId,
              leadId: activeLeadId,
              error: error instanceof Error ? error.message.slice(0, 240) : "unknown_error",
            });
          });
          try {
            after(() => coldLeadPromise);
          } catch {
            // Fallback: non-blocking execution outside a Next.js request context.
          }
        } else if (activeLeadId && (shouldStartOrResumeAiQualification(lead?.qualificationStatus ?? "pending") || isDistributedPartialQualification(lead))) {
          // Also a lead distributed by the time limit with the flow unfinished: the AI decides whether to resume it (28/10).
          const { processInboundAiResponse } = await import("@/features/ai-agent/conversation-state-machine");
          const aiPromise = processInboundAiResponse({
            tenantId: channel.tenantId,
            leadId: activeLeadId,
            phone: message.from,
            userMessageBody: text,
            messageKind,
            communicationChannelId: channel.id,
            providerMessageId: message.id,
          }).then((aiResult) => {
            console.info("[ai-wpp] inbound.completed", {
              tenantId: channel.tenantId,
              leadId: activeLeadId,
              status: aiResult.status,
              deliveryStatus: "deliveryStatus" in aiResult ? aiResult.deliveryStatus : undefined,
            });
          }).catch((error) => {
            console.error("[ai-wpp] inbound.failed", {
              tenantId: channel.tenantId,
              leadId: activeLeadId,
              error: error instanceof Error ? error.message.slice(0, 240) : "unknown_error",
            });
          });

          try {
            after(() => aiPromise);
          } catch {
            // Fallback: non-blocking execution outside a Next.js request context.
          }
        } else if (activeLeadId && ["qualified", "hot", "warm", "cold"].includes(lead?.qualificationStatus ?? "")) {
          // Qualified and waiting for the broker: the AI stays quiet unless the
          // customer corrects what was registered (lives, ages, e-mail).
          const { processInboundAiResponse } = await import("@/features/ai-agent/conversation-state-machine");
          const correctionPromise = processInboundAiResponse({
            tenantId: channel.tenantId,
            leadId: activeLeadId,
            phone: message.from,
            userMessageBody: text,
            messageKind,
            communicationChannelId: channel.id,
            providerMessageId: message.id,
            correctionOnly: true,
          }).catch((error) => {
            console.error("[ai-wpp] correction.failed", { tenantId: channel.tenantId, leadId: activeLeadId, error: error instanceof Error ? error.message.slice(0, 240) : "unknown_error" });
          });
          try {
            after(() => correctionPromise);
          } catch {
            // Fallback: non-blocking execution outside a Next.js request context.
          }
        } else if (activeLeadId) {
          console.info("[ai-wpp] inbound.ignored_non_pending_qualification", {
            tenantId: channel.tenantId,
            leadId: activeLeadId,
            qualificationStatus: lead?.qualificationStatus ?? "unknown",
          });
        }
        await setWebhookEventResult(eventId, "processed", unsupported?.errorCode);
        void publishConversationInvalidation({ tenantId: channel.tenantId }).catch(() => undefined);
        processed += 1;
      }

      for (const status of change.value?.statuses ?? []) {
        const eventId = await registerWebhookEvent({ channelId: channel.id, externalEventId: `${status.id}:${status.status}`, eventType: "message.status", payloadHash });
        if (!eventId) continue;
        const outboundUpdate: Partial<typeof schema.whatsappOutboundMessages.$inferInsert> = { updatedAt: new Date() };
        if (["sent", "delivered", "read"].includes(status.status)) outboundUpdate.status = status.status;
        else if (["failed", "deleted"].includes(status.status)) {
          outboundUpdate.status = "failed";
          const deliveryFailure = getMetaDeliveryFailure(status);
          outboundUpdate.providerErrorCode = deliveryFailure.code;
          outboundUpdate.providerErrorMessage = deliveryFailure.message;
        }
        // A late "sent" status (Meta retries for days) must not move the real send time.
        const recordSentAt = status.status === "sent";
        if (status.status === "delivered") outboundUpdate.deliveredAt = new Date();
        if (status.status === "read") outboundUpdate.readAt = new Date();
        if (status.status === "failed" || status.status === "deleted") outboundUpdate.failedAt = new Date();

        const [outbound] = await db.update(schema.whatsappOutboundMessages).set(outboundUpdate).where(and(eq(schema.whatsappOutboundMessages.tenantId, channel.tenantId), eq(schema.whatsappOutboundMessages.providerMessageId, status.id))).returning({ id: schema.whatsappOutboundMessages.id, recipientId: schema.whatsappOutboundMessages.recipientId, purpose: schema.whatsappOutboundMessages.purpose, deliveryRoute: schema.whatsappOutboundMessages.deliveryRoute });
        if (outbound && recordSentAt) {
          await db.update(schema.whatsappOutboundMessages).set({ sentAt: new Date() }).where(and(eq(schema.whatsappOutboundMessages.id, outbound.id), isNull(schema.whatsappOutboundMessages.sentAt)));
        }

        if (outbound?.purpose === "postSaleSurvey") {
          // Meta accepted the opening and refused it later (e.g. 131042 payment issue): the survey must not
          // stay "sent" (it would get reminders and block the lead's cooldown). Only the exact opening row
          // of a survey still waiting for the first answer (09/11, 25 surveys of the 7276).
          if (outboundUpdate.status === "failed") {
            await db.update(schema.postSaleSurveys).set({ status: "failed", skipReason: (outboundUpdate.providerErrorMessage ?? "A Meta recusou a mensagem de abertura.").slice(0, 240) }).where(and(
              eq(schema.postSaleSurveys.tenantId, channel.tenantId),
              eq(schema.postSaleSurveys.outboundId, outbound.id),
              eq(schema.postSaleSurveys.status, "sent"),
              isNull(schema.postSaleSurveys.lastReplyAt),
            )).catch((error) => console.warn("[post-sale] opening_failure_sync_failed", { tenantId: channel.tenantId, outboundId: outbound.id, error: error instanceof Error ? error.message.slice(0, 160) : "unknown" }));
          }
          try {
            const { syncPostSaleConversationMessage } = await import("./post-sale-conversation-sync");
            await syncPostSaleConversationMessage({ tenantId: channel.tenantId, outboundId: outbound.id });
          } catch (error) {
            console.warn("[post-sale] conversation_history_sync_failed", {
              tenantId: channel.tenantId,
              outboundId: outbound.id,
              error: error instanceof Error ? error.message.slice(0, 160) : "unknown",
            });
          }
        } else {
          // The AI stores its Meta messages as "meta": both are this channel's messages.
          await db.update(schema.whatsappMessages).set({ providerStatus: status.status }).where(and(eq(schema.whatsappMessages.tenantId, channel.tenantId), eq(schema.whatsappMessages.messageId, status.id), inArray(schema.whatsappMessages.provider, [META_CLOUD_PROVIDER, "meta"])));
        }

        if ((status.status === "failed" || status.status === "deleted") && shouldRecoverInitialQualificationAfterOutboundFailure(outbound?.purpose)) {
          const [msg] = await db
            .select({ leadId: schema.whatsappMessages.leadId, conversationId: schema.whatsappMessages.conversationId })
            .from(schema.whatsappMessages)
            .where(and(eq(schema.whatsappMessages.tenantId, channel.tenantId), eq(schema.whatsappMessages.messageId, status.id)))
            .limit(1);

          if (msg?.leadId) {
            const [targetLead] = await db
              .select({ qualificationState: schema.leads.qualificationState, status: schema.leads.status })
              .from(schema.leads)
              .where(and(eq(schema.leads.id, msg.leadId), eq(schema.leads.tenantId, channel.tenantId)))
              .limit(1);

            if (targetLead && (targetLead.qualificationState === "IN_PROGRESS" || targetLead.status === "new")) {
              const { handleInitialMessageFailure } = await import("@/features/ai-agent/conversation-state-machine");
              await handleInitialMessageFailure({
                tenantId: channel.tenantId,
                leadId: msg.leadId,
                conversationId: msg.conversationId,
                reason: "webhook_delivery_failed",
                failureCode: getMetaDeliveryFailure(status).code,
              });
            }
          }
        }
        if (outbound && status.pricing) await recordOutboundPricing(outbound.id, status.pricing);

        if (outbound?.purpose === "brokerInvitation" && outbound.recipientId && ["delivered", "read"].includes(status.status)) {
          await db.update(schema.brokerInvitations).set({ deliveryStatus: "sent", deliveryMessageId: status.id, deliveredAt: new Date() }).where(and(eq(schema.brokerInvitations.id, outbound.recipientId), eq(schema.brokerInvitations.tenantId, channel.tenantId)));
        } else if (outbound?.purpose === "newLeadAssignment" && ["delivered", "read"].includes(status.status)) {
          // Only an offer still waiting moves forward. A late status must never
          // reopen an accepted, declined, expired or cancelled offer: a late
          // "Aceitar" click could then take the lead from its current broker.
          await db.update(schema.leadOffers).set({ status: status.status.toUpperCase() as "DELIVERED" | "READ", updatedAt: new Date() }).where(and(
            eq(schema.leadOffers.outboundMessageId, outbound.id),
            eq(schema.leadOffers.tenantId, channel.tenantId),
            inArray(schema.leadOffers.status, offerStatusesBefore(status.status)),
          ));
        }

        await setWebhookEventResult(eventId, "processed", outboundUpdate.providerErrorCode ?? undefined);
        processed += 1;
      }
    }
  }
  return { processed, ignored };
}

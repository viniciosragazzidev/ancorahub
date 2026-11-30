import "server-only";

import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, gt, inArray, isNull, lt, lte, ne, notInArray, or, sql } from "drizzle-orm";
import { z } from "zod";

import { getDatabase, schema } from "@/shared/db";
import { decryptChannelSecret } from "./secret-crypto";
import { MetaCloudApiError, sendMetaCloudTemplate, sendMetaCloudText } from "./meta-cloud-client";
import { companyChatSendFailedMessage, companyChatUnavailableMessage } from "./meta-delivery-failure";
import { getMetaCloudServerConfig } from "./meta-cloud-config";
import { getMetaWhatsAppTemplate, getMetaWhatsAppTemplateVariableNames, splitMetaWhatsAppTemplateVariables } from "./templates";
import { META_CLOUD_PROVIDER } from "./types";
import { resolveMetaOutboundChannel as resolveMetaChannel } from "./meta-channel-router";
import type { MetaChannelBlock } from "./meta-channel-routing-domain";
import { runWithConcurrency } from "@/shared/async/run-with-concurrency";
import { WhatsAppTemplateResolver } from "./template-sync-service";
import { isCustomerServiceWindowOpen, resolveApprovedMetaEventTemplate, resolveEventMessagePlan } from "./message-policy-service";
import { getSystemSetting } from "@/features/system-settings/queries";
import { getFeatureFlag } from "@/features/system-settings/queries";
import { FEATURE_FLAGS } from "@/shared/feature-flags/catalog";
import { isPostSaleWahaNumberAllowed } from "@/features/post-sale-audit/rules";
import { resolveSystemUserId } from "@/shared/tenant/system-user";
import { resolveCanonicalWhatsAppDestination } from "./phone-resolution";
import { resolveNamedTemplateBodyParameters } from "./template-parameters";
import { COLD_LEAD_REQUALIFICATION_OUTBOUND_PREFIX, isEligibleColdLeadForManualRequalification, isWithinRequalificationBusinessWindow, nextRequalificationBusinessWindowAt } from "@/features/ai-qualification/cold-lead-requalification-policy";
import { dutyShiftReminderFailureCode, dutyShiftReminderWahaFailure, isDutyShiftReminderStale } from "@/features/lead-distribution/duty-shift-reminder-domain";
import { findConnectedTenantChannelId, TENANT_CHANNEL_CONNECTED_STATUSES } from "@/features/waha-cadence/tenant-channel-routing";
import { sendWahaRelayMessage } from "@/features/waha-cadence/relay-client";
import { BROKER_CHAT_NOTICE, TEAM_NOTICES, teamNoticeByKey, teamNoticeForPurpose } from "@/features/team-notices/catalog";
import { resolvePostSaleOutboundInsert } from "./post-sale-outbound-idempotency";
import { companyNumberUsable, decideTeamNotice } from "@/features/team-notices/decision";
import { DELIVERY_LIMITS } from "@/features/team-notices/guard";
import { builtInNoticeVariants, INVITE_LINK_PLACEHOLDER, localHour, withInviteLink, type NoticeFields } from "@/features/team-notices/variants";
import {
  evaluateNoticeRow,
  getCompanyNumberState,
  getTeamCompanyNumberId,
  getTeamNoticeSetting,
  recordCompanyNumberFailure,
  recordCompanyNumberSuccess,
  renderTeamNoticeText,
  reserveCompanyNumberSlot,
} from "@/features/team-notices/service";

const phoneSchema = z.string().trim().transform((value) => value.replace(/\D/g, "")).pipe(z.string().min(10).max(15));
const variablesSchema = z.array(z.string().trim().min(1).max(512)).max(10).default([]);

export const whatsappOutboundStatusValues = ["pending", "queued", "processing", "sent", "delivered", "read", "failed", "cancelled", "expired", "skipped"] as const;
export type WhatsAppOutboundStatus = (typeof whatsappOutboundStatusValues)[number];

export const META_OUTBOUND_STALE_AFTER_HOURS_SETTING = "whatsapp_outbox_stale_after_hours";
export const DEFAULT_META_OUTBOUND_STALE_AFTER_HOURS = 24;
const MAX_META_OUTBOUND_STALE_AFTER_HOURS = 168;

export function parseMetaOutboundStaleAfterHours(value: string | undefined) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_META_OUTBOUND_STALE_AFTER_HOURS
    ? parsed
    : DEFAULT_META_OUTBOUND_STALE_AFTER_HOURS;
}

async function getMetaOutboundStaleAfterHours() {
  const configured = await getSystemSetting(META_OUTBOUND_STALE_AFTER_HOURS_SETTING).catch(() => undefined);
  return parseMetaOutboundStaleAfterHours(configured ?? process.env.META_OUTBOUND_STALE_AFTER_HOURS);
}

async function cancelStaleMetaOutboundRows(tenantId: string | undefined, now: Date) {
  const staleAfterHours = await getMetaOutboundStaleAfterHours();
  const cutoff = new Date(now.getTime() - staleAfterHours * 60 * 60 * 1000);
  const db = getDatabase();
  const staleRows = await db.select({ id: schema.whatsappOutboundMessages.id, tenantId: schema.whatsappOutboundMessages.tenantId })
    .from(schema.whatsappOutboundMessages)
    .where(and(
      tenantId ? eq(schema.whatsappOutboundMessages.tenantId, tenantId) : undefined,
      inArray(schema.whatsappOutboundMessages.status, ["queued", "pending"]),
      lt(schema.whatsappOutboundMessages.createdAt, cutoff),
      or(isNull(schema.whatsappOutboundMessages.scheduledAt), lte(schema.whatsappOutboundMessages.scheduledAt, cutoff)),
    ))
    .orderBy(asc(schema.whatsappOutboundMessages.createdAt))
    .limit(200);

  let cancelled = 0;
  for (const row of staleRows) {
    const [updated] = await db.update(schema.whatsappOutboundMessages).set({
      status: "cancelled",
      providerErrorCode: "STALE_OUTBOX_MESSAGE",
      providerErrorMessage: `Mensagem pendente há mais de ${staleAfterHours}h; cancelada para evitar envio tardio.`,
      failedAt: now,
      updatedAt: now,
    }).where(and(
      eq(schema.whatsappOutboundMessages.id, row.id),
      eq(schema.whatsappOutboundMessages.tenantId, row.tenantId),
      inArray(schema.whatsappOutboundMessages.status, ["queued", "pending"]),
    )).returning({ id: schema.whatsappOutboundMessages.id });
    if (!updated) continue;
    cancelled += 1;
    const systemUserId = await resolveSystemUserId(row.tenantId);
    await db.insert(schema.auditLogs).values({
      id: randomUUID(),
      userId: systemUserId,
      entidade: "whatsapp_outbound_message",
      entidadeId: row.id,
      acao: "whatsapp_message_stale_cancelled",
      createdAt: now,
    });
  }
  if (cancelled > 0) {
    console.info("[meta-outbox] stale_messages_cancelled", { tenantId: tenantId ?? "global", cancelled, staleAfterHours });
  }
  return cancelled;
}

type DeliveryRoute = "meta_only" | "meta_then_waha" | "waha_direct";

export function selectInternalBrokerDeliveryRoute(input: {
  enabled: boolean;
  deliveryMode: "meta_then_waha" | "waha_direct";
  configuredWahaNumberId: string | null;
  activeWahaNumberId: string | null;
  messageType?: "template" | "text";
}): { route: DeliveryRoute; wahaNumberId: string | null } {
  void input;
  return { route: "meta_only", wahaNumberId: null };
}

function resolveInternalBrokerDeliveryRoute(input: { tenantId: string; recipientType: string; purpose: string }) {
  void input;
  return { route: "meta_only" as const, wahaNumberId: null };
}

export function getInvitationDeliveryFailureUpdate(input: { shouldRetry: boolean; attempts: number }) {
  const deliveryStatus: "queued" | "failed" = input.shouldRetry ? "queued" : "failed";
  return {
    deliveryStatus,
    deliveryAttempts: input.attempts,
    deliveryError: input.shouldRetry
      ? "Tentativa de envio será repetida automaticamente."
      : "A Meta não confirmou o envio do convite. Revise o template aprovado e o número antes de reenviar.",
  };
}

/** Configuration problems a retry cannot fix: the template must be approved/linked on the sending number first. */
const terminalTemplateErrorCodes = new Set(["TEMPLATE_NOT_IN_WABA", "TEMPLATE_PARAMETERS_UNAVAILABLE"]);
const terminalRoutingErrorCodes = new Set(["META_SOURCE_CHANNEL_UNAVAILABLE"]);

const terminalBrokerInvitationErrorCodes = new Set([
  "BROKER_INVITATION_NOT_FOUND",
  "BROKER_INVITATION_NOT_PENDING",
  "BROKER_INVITATION_EXPIRED",
  "BROKER_INVITATION_TOKEN_UNAVAILABLE",
  "BROKER_INVITATION_TOKEN_DECRYPT_FAILED",
]);

function brokerInvitationError(code: string, message: string) {
  const error = new Error(message) as Error & { code: string };
  error.code = code;
  return error;
}

function stringList(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function outboundChannelError(code: string, message: string) {
  const error = new Error(message) as Error & { code: string };
  error.code = code;
  return error;
}

function assertMetaChannelAvailable(
  selection: Awaited<ReturnType<typeof resolveMetaChannel>>,
): Exclude<Awaited<ReturnType<typeof resolveMetaChannel>>, MetaChannelBlock> {
  if (selection && "blocked" in selection) throw outboundChannelError(selection.reason, selection.message);
  return selection;
}

async function resolveMetaOutboundChannel(row: OutboundRow, allowPinnedSourceChannel = false) {
  if (row.recipientType !== "lead" && row.recipientType !== "client" && row.recipientType !== "user") {
    throw outboundChannelError("META_RECIPIENT_TYPE_UNSUPPORTED", "O destinatário desta mensagem não é compatível com o canal Meta.");
  }
  if (row.purpose === "brokerAccountActivated" && !row.channelId) {
    throw outboundChannelError(
      "BROKER_ACTIVATION_CHANNEL_UNAVAILABLE",
      "O convite original não possui um canal corporativo vinculado; o aviso de ativação não será enviado por outro número.",
    );
  }

  const channel = await resolveMetaChannel({
    tenantId: row.tenantId,
    recipientType: row.recipientType,
    recipientId: row.recipientId,
    customerPhone: row.destinationPhone,
    pinnedChannelId: row.channelId,
    allowPinnedSourceChannel,
  });
  if (channel && "blocked" in channel) {
    console.warn("[meta-outbox] customer_source_channel_unavailable", {
      tenantId: row.tenantId,
      outboundMessageId: row.id,
      reason: channel.reason,
    });
    throw outboundChannelError(channel.reason, channel.message);
  }
  if (row.purpose === "brokerAccountActivated" && channel?.id !== row.channelId) {
    throw outboundChannelError(
      "BROKER_ACTIVATION_CHANNEL_UNAVAILABLE",
      "O canal usado no convite não está mais disponível; o aviso de ativação não será enviado por outro número.",
    );
  }
  return channel;
}

async function isCurrentBrokerLeadNotification(row: {
  tenantId: string;
  purpose: string;
  recipientId: string | null;
  variables: unknown;
}) {
  if (row.purpose !== "brokerLeadNotification") return true;
  const leadId = Array.isArray(row.variables) && typeof row.variables[4] === "string"
    ? row.variables[4]
    : null;
  if (!leadId || !row.recipientId) return false;
  const [lead] = await getDatabase().select({ id: schema.leads.id, status: schema.leads.status, deletedAt: schema.leads.deletedAt, nome: schema.leads.nome })
    .from(schema.leads)
    .where(and(
      eq(schema.leads.id, leadId),
      eq(schema.leads.tenantId, row.tenantId),
      eq(schema.leads.corretorId, row.recipientId),
      isNull(schema.leads.deletedAt),
    ))
    .limit(1);
  return Boolean(lead && lead.status !== "lost" && !/^Lead WhatsApp\s*\(/i.test(lead.nome?.trim() ?? ""));
}

async function isCurrentLeadOffer(row: {
  id: string;
  tenantId: string;
  purpose: string;
}, now: Date) {
  if (row.purpose !== "newLeadAssignment") return true;
  const [offer] = await getDatabase().select({
    status: schema.leadOffers.status,
    expiresAt: schema.leadOffers.expiresAt,
  }).from(schema.leadOffers).where(and(
    eq(schema.leadOffers.tenantId, row.tenantId),
    eq(schema.leadOffers.outboundMessageId, row.id),
  )).limit(1);
  // The manual-assignment notification reuses the same approved Meta
  // template but is not backed by a leadOffers row. Only linked offer rows
  // require the active-offer guard below.
  if (!offer) return true;
  return Boolean(
    ["PENDING", "SENT", "DELIVERED", "READ"].includes(offer.status)
      && offer.expiresAt > now,
  );
}

async function isCurrentColdLeadReactivation(row: OutboundRow) {
  const isLegacy = row.idempotencyKey.startsWith("cold-lead-reactivation:");
  const isRequalification = row.idempotencyKey.startsWith(COLD_LEAD_REQUALIFICATION_OUTBOUND_PREFIX);
  if (isLegacy) return false; // DEC-144 replaces unsent legacy cadence rows; sent rows remain attempt history.
  if (!isRequalification || row.purpose !== "leadQualification") return true;
  if (await getFeatureFlag(FEATURE_FLAGS.COLD_LEAD_REACTIVATION) !== "true") return false;
  const leadId = row.recipientId;
  if (!leadId) return false;
  const db = getDatabase();
  const [lead] = await db.select({
    qualificationStatus: schema.leads.qualificationStatus,
    qualificationState: schema.leads.qualificationState,
    qualificationCompletedAt: schema.leads.qualificationCompletedAt,
    createdAt: schema.leads.createdAt,
    queueId: schema.leads.queueId,
    corretorId: schema.leads.corretorId,
    status: schema.leads.status,
    distributionStatus: schema.leads.distributionStatus,
    distributionRemovedAt: schema.leads.distributionRemovedAt,
    archivedAt: schema.leads.archivedAt,
    deletedAt: schema.leads.deletedAt,
  }).from(schema.leads).where(and(
    eq(schema.leads.id, leadId),
    eq(schema.leads.tenantId, row.tenantId),
  )).limit(1);
  // The director's Requalificar sends to the cold leads the panel lists, including the
  // timeout holds (PARTIAL + manual_hold); the stricter automatic rule cancelled all 86 of them
  // right before sending (20/10). The automatic sweep keeps its own rule.
  // Since 20/10 the automatic try (3 hours after turning cold, once) also reaches the timeout holds.
  if (!lead || !isEligibleColdLeadForManualRequalification({ ...lead, id: leadId })) return false;
  const [rule] = await db.select({ enabled: schema.aiQualificationFollowUpRules.enabled })
    .from(schema.aiQualificationFollowUpRules).where(and(
      eq(schema.aiQualificationFollowUpRules.id, `cold-lead-reactivation:${row.tenantId}`),
      eq(schema.aiQualificationFollowUpRules.tenantId, row.tenantId),
      eq(schema.aiQualificationFollowUpRules.trigger, "cold_lead_reactivation"),
    )).limit(1);
  if (!rule?.enabled) return false;
  const isAutomatic = isLegacy || row.idempotencyKey.startsWith(`${COLD_LEAD_REQUALIFICATION_OUTBOUND_PREFIX}auto:`);
  if (isAutomatic) {
    // Every automatic queue takes part (decision of 20/10); a manual queue keeps its leads for people.
    if (!lead.queueId) return false;
    const [queue] = await db.select({ assignmentMode: schema.leadQueues.assignmentMode, status: schema.leadQueues.status }).from(schema.leadQueues).where(and(
      eq(schema.leadQueues.id, lead.queueId),
      eq(schema.leadQueues.tenantId, row.tenantId),
      isNull(schema.leadQueues.deletedAt),
    )).limit(1);
    if (!queue || queue.assignmentMode !== "automatic" || queue.status !== "active") return false;
  }
  const promptAt = isAutomatic
    ? await db.select({ sentAt: schema.whatsappOutboundMessages.sentAt, createdAt: schema.whatsappOutboundMessages.createdAt, idempotencyKey: schema.whatsappOutboundMessages.idempotencyKey })
      .from(schema.whatsappOutboundMessages).where(and(
        eq(schema.whatsappOutboundMessages.tenantId, row.tenantId),
        eq(schema.whatsappOutboundMessages.recipientId, leadId),
        ne(schema.whatsappOutboundMessages.id, row.id),
      )).then((rows) => rows.filter((entry) => entry.sentAt && (entry.idempotencyKey.startsWith(COLD_LEAD_REQUALIFICATION_OUTBOUND_PREFIX) || entry.idempotencyKey === `cold-lead-reactivation:${leadId}`))
        .sort((a, b) => b.sentAt!.getTime() - a.sentAt!.getTime())[0]?.sentAt ?? lead.createdAt)
    : row.createdAt;
  const [newReply] = await db.select({ id: schema.whatsappMessages.id }).from(schema.whatsappMessages).where(and(
    eq(schema.whatsappMessages.tenantId, row.tenantId),
    eq(schema.whatsappMessages.leadId, leadId),
    notInArray(schema.whatsappMessages.direction, ["outbound", "outgoing"]),
    gt(schema.whatsappMessages.sentAt, promptAt),
  )).limit(1);
  if (newReply) return false;
  const [conversation] = await db.selectDistinctOn([schema.aiConversations.tenantId, schema.aiConversations.leadId], { status: schema.aiConversations.status, optOutAt: schema.aiConversations.optOutAt, wrongNumberAt: schema.aiConversations.wrongNumberAt })
    .from(schema.aiConversations).where(and(
      eq(schema.aiConversations.tenantId, row.tenantId),
      eq(schema.aiConversations.leadId, leadId),
    )).orderBy(schema.aiConversations.tenantId, schema.aiConversations.leadId, desc(schema.aiConversations.updatedAt)).limit(1);
  return !conversation?.optOutAt && !conversation?.wrongNumberAt && !["WAITING_HUMAN", "HUMAN_ACTIVE"].includes(conversation?.status ?? "");
}

async function isCurrentColdLeadAcknowledgement(row: OutboundRow) {
  if (!row.idempotencyKey.startsWith("cold-lead-reactivation-ack:") || row.purpose !== "coldLeadReactivationAcknowledgement") return true;
  if (await getFeatureFlag(FEATURE_FLAGS.COLD_LEAD_REACTIVATION) !== "true" || !row.recipientId) return false;
  const db = getDatabase();
  const [lead] = await db.select({
    qualificationStatus: schema.leads.qualificationStatus,
    corretorId: schema.leads.corretorId,
    deletedAt: schema.leads.deletedAt,
    archivedAt: schema.leads.archivedAt,
  }).from(schema.leads).where(and(
    eq(schema.leads.id, row.recipientId),
    eq(schema.leads.tenantId, row.tenantId),
  )).limit(1);
  if (!lead || lead.qualificationStatus !== "cold" || !lead.corretorId || lead.deletedAt || lead.archivedAt) return false;
  const [membership] = await db.select({ role: schema.tenantMemberships.role })
    .from(schema.tenantMemberships).where(and(
      eq(schema.tenantMemberships.tenantId, row.tenantId),
      eq(schema.tenantMemberships.userId, lead.corretorId),
      eq(schema.tenantMemberships.status, "active"),
    )).limit(1);
  if (membership?.role !== "broker") return false;
  const [conversation] = await db.select({ optOutAt: schema.aiConversations.optOutAt, wrongNumberAt: schema.aiConversations.wrongNumberAt })
    .from(schema.aiConversations).where(and(
      eq(schema.aiConversations.tenantId, row.tenantId),
      eq(schema.aiConversations.leadId, row.recipientId),
    )).limit(1);
  return !conversation?.optOutAt && !conversation?.wrongNumberAt;
}

async function deferColdLeadReactivationOutsideWindow(row: OutboundRow, now: Date) {
  const automaticRequalification = row.idempotencyKey.startsWith("cold-lead-reactivation:")
    || row.idempotencyKey.startsWith(`${COLD_LEAD_REQUALIFICATION_OUTBOUND_PREFIX}auto:`);
  if (!row.idempotencyKey.startsWith("cold-lead-reactivation:") && !automaticRequalification) return false;
  if (row.purpose !== "leadQualification" || !row.recipientId) return false;
  if (automaticRequalification && isWithinRequalificationBusinessWindow(now)) return false;
  const [lead] = await getDatabase().select({ qualificationCompletedAt: schema.leads.qualificationCompletedAt })
    .from(schema.leads).where(and(
      eq(schema.leads.id, row.recipientId),
      eq(schema.leads.tenantId, row.tenantId),
    )).limit(1);
  if (!lead?.qualificationCompletedAt) return false;
  const scheduledAt = nextRequalificationBusinessWindowAt(now);
  if (scheduledAt <= now) return false;
  await getDatabase().update(schema.whatsappOutboundMessages).set({
    status: "pending",
    scheduledAt,
    holdReason: "cold_lead_business_window",
    updatedAt: now,
  }).where(and(
    eq(schema.whatsappOutboundMessages.id, row.id),
    eq(schema.whatsappOutboundMessages.tenantId, row.tenantId),
    eq(schema.whatsappOutboundMessages.status, "processing"),
  ));
  return true;
}

export async function enqueueMetaTemplateMessage(input: {
  tenantId: string;
  channelId?: string;
  recipientType: "lead" | "client" | "user";
  recipientId?: string;
  destinationPhone: string;
  purpose: string;
  variables?: string[];
  requestedBy?: string | null;
  idempotencyKey: string;
  scheduledAt?: Date;
  /** Never use text or an unapproved legacy name for this governed event. */
  requireApprovedMetaTemplate?: boolean;
  /** With requireApprovedMetaTemplate: this approved template instead of the event's configured one. */
  templateName?: string;
  /** Preserve the exact selected source channel for post-sale contact. */
  strictSourceChannel?: boolean;
  /** Exceção da DEC-155 (DEC-190): passo de recuperação pode usar o template Marketing nomeado da lista. */
  allowRecoveryMarketing?: boolean;
}) {
  const requestedDestinationPhone = phoneSchema.parse(input.destinationPhone);
  // A team member's number comes from their profile. The message-history lookup is for leads only:
  // for a broker it found no match and scanned the whole tenant history on every notice (29/10,
  // offers, presence links and expiry notices each took seconds and held the distribution job).
  const destinationPhone = input.recipientType === "user"
    ? requestedDestinationPhone
    : await resolveCanonicalWhatsAppDestination({
      tenantId: input.tenantId,
      phone: requestedDestinationPhone,
      leadId: input.recipientType === "lead" ? input.recipientId : null,
    }) ?? requestedDestinationPhone;
  const variables = variablesSchema.parse(input.variables ?? []);
  if (isTeamMemberOnlyCompanyNumber(input)) {
    return enqueueTeamMemberCompanyMessage({
      tenantId: input.tenantId, recipientId: input.recipientId, destinationPhone, purpose: input.purpose, variables,
      requestedBy: input.requestedBy, idempotencyKey: input.idempotencyKey, scheduledAt: input.scheduledAt,
    });
  }
  // Resolved up front: a template only exists inside the selected number's WABA.
  const channel = assertMetaChannelAvailable(await resolveMetaChannel({
    tenantId: input.tenantId,
    recipientType: input.recipientType,
    recipientId: input.recipientId,
    customerPhone: destinationPhone,
    pinnedChannelId: input.channelId,
    corporateOnly: input.requireApprovedMetaTemplate && !input.strictSourceChannel,
    allowPinnedSourceChannel: input.strictSourceChannel,
  }));
  if (input.requireApprovedMetaTemplate && !channel) {
    throw outboundChannelError("META_CHANNEL_UNAVAILABLE", "Não existe um canal oficial da Meta ativo para este tenant.");
  }
  const messagePlan = input.requireApprovedMetaTemplate
    ? await resolveApprovedMetaEventTemplate({ tenantId: input.tenantId, purpose: input.purpose, variables, templateName: input.templateName, wabaId: channel?.wabaId ?? null, allowRecoveryMarketing: input.allowRecoveryMarketing })
    : input.purpose === "dutyPresenceConfirmation" ? null : await resolveEventMessagePlan({
      tenantId: input.tenantId,
      recipientType: input.recipientType,
      recipientId: input.recipientId,
      destinationPhone,
      purpose: input.purpose,
      variables,
    });
  if (input.requireApprovedMetaTemplate && messagePlan?.primary.type !== "template") {
    throw outboundChannelError("FIRST_CONTACT_TEMPLATE_UNAVAILABLE", "Não existe template elegível aprovado na WABA ativa. O atendimento e a requalificação exigem Utility.");
  }
  if (input.purpose === "leadQualification" && !messagePlan) {
    throw outboundChannelError("FIRST_CONTACT_TEMPLATE_UNAVAILABLE", "Não existe template Utility aprovado para o atendimento na WABA ativa desta empresa.");
  }
  // Activation notices are allowed to use only the governed event plan or a
  // synchronized approved resource. Do not let the generic legacy resolver
  // invent a template name when an active policy is incomplete.
  const resolvedTemplate = input.requireApprovedMetaTemplate || messagePlan || input.purpose === "brokerAccountActivated"
    ? null
    : await WhatsAppTemplateResolver.resolveTemplateForEvent(input.tenantId, input.purpose, channel?.wabaId ?? null);
  const template = input.requireApprovedMetaTemplate ? null : resolvedTemplate ?? (input.purpose === "brokerAccountActivated" || input.purpose === "dutyPresenceConfirmation" ? null : getMetaWhatsAppTemplate(input.purpose));
  // Team notices (DEC-125): one decision per notice. Disabled means not sent
  // (kept as 'skipped'); company number first falls back to the Meta resource
  // resolved above; Meta first keeps the company number as its fallback.
  const teamNotice = input.recipientType === "user" ? teamNoticeForPurpose(input.purpose) : null;
  let noticeRoute: { route: DeliveryRoute; wahaNumberId: string | null; text: string | null; variant?: string; skipped: boolean; note: string | null } | null = null;
  // Rotation seed: the idempotency key, so a re-enqueue of the same notice keeps its text.
  const noticeText = (setting: Parameters<typeof renderTeamNoticeText>[0]["setting"]) => renderTeamNoticeText({
    tenantId: input.tenantId, notice: teamNotice!, setting, variables,
    builtIn: resolveNoticeTextVariants(input.purpose, variables), seed: input.idempotencyKey, recipientId: input.recipientId ?? null, purpose: input.purpose,
  });
  if (teamNotice) {
    const [setting, number] = await Promise.all([getTeamNoticeSetting(input.tenantId, teamNotice), getCompanyNumberState(input.tenantId)]);
    const decision = decideTeamNotice(teamNotice, setting, number, new Date());
    if (decision.action === "skip") {
      noticeRoute = { route: "meta_only", wahaNumberId: null, text: null, skipped: true, note: "disabled" };
    } else if (decision.primary === "company_number") {
      const rendered = await noticeText(setting);
      noticeRoute = rendered
        ? { route: "waha_direct", wahaNumberId: decision.wahaNumberId, text: rendered.text, variant: rendered.variant, skipped: false, note: null }
        : { route: "meta_only", wahaNumberId: null, text: null, skipped: false, note: "empty_company_text" };
    } else {
      noticeRoute = decision.wahaNumberId
        ? { route: "meta_then_waha", wahaNumberId: decision.wahaNumberId, text: null, skipped: false, note: decision.note }
        : { route: "meta_only", wahaNumberId: null, text: null, skipped: false, note: decision.note };
    }
  }
  // Only a team notice set to the company WhatsApp goes through WAHA; every
  // other broker message follows the official Meta channel.
  const tenantChannel = noticeRoute?.route === "waha_direct" && noticeRoute.wahaNumberId && noticeRoute.text
    ? { wahaNumberId: noticeRoute.wahaNumberId, text: noticeRoute.text }
    : null;
  if (noticeRoute?.skipped) {
    const db = getDatabase();
    const [existing] = await db.select().from(schema.whatsappOutboundMessages).where(and(eq(schema.whatsappOutboundMessages.tenantId, input.tenantId), eq(schema.whatsappOutboundMessages.idempotencyKey, input.idempotencyKey))).limit(1);
    if (existing) return { id: existing.id, status: existing.status as WhatsAppOutboundStatus, duplicate: true };
    const id = randomUUID();
    const now = new Date();
    await db.insert(schema.whatsappOutboundMessages).values({
      id, tenantId: input.tenantId, channelId: channel?.id ?? null, deliveryRoute: "meta_only", wahaNumberId: null,
      recipientType: input.recipientType, recipientId: input.recipientId ?? null, destinationPhone, purpose: input.purpose,
      messageType: "text", templateName: "__skipped__", templateLanguage: "pt_BR", variables,
      status: "skipped", holdReason: "disabled", noticeKey: teamNotice!.key, idempotencyKey: input.idempotencyKey,
      queuedAt: now, requestedBy: input.requestedBy ?? null, createdAt: now, updatedAt: now,
    });
    return { id, status: "skipped" as WhatsAppOutboundStatus, duplicate: false };
  }
  const primary = messagePlan?.primary ?? (template ? {
    type: "template" as const,
    templateName: template.name,
    templateLanguage: template.language,
  } : tenantChannel ? {
    type: "text" as const,
    templateName: "__text__",
    templateLanguage: "pt_BR",
    renderedBody: tenantChannel.text,
  } : null);
  if (!primary && noticeRoute?.route === "meta_then_waha") {
    // Meta has nothing approved for this notice: the company number carries it.
    const rendered = await noticeText(await getTeamNoticeSetting(input.tenantId, teamNotice!));
    if (rendered) noticeRoute = { route: "waha_direct", wahaNumberId: noticeRoute.wahaNumberId, text: rendered.text, variant: rendered.variant, skipped: false, note: "meta_template_missing" };
  }
  const primaryResolved = primary ?? (noticeRoute?.route === "waha_direct" && noticeRoute.text
    ? { type: "text" as const, templateName: "__text__", templateLanguage: "pt_BR", renderedBody: noticeRoute.text }
    : null);
  if (!primaryResolved) throw new Error("Modelo de WhatsApp não permitido para esta operação.");
  const db = getDatabase();
  const [existing] = await db.select().from(schema.whatsappOutboundMessages).where(and(eq(schema.whatsappOutboundMessages.tenantId, input.tenantId), eq(schema.whatsappOutboundMessages.idempotencyKey, input.idempotencyKey))).limit(1);
  if (existing) return { id: existing.id, status: existing.status as WhatsAppOutboundStatus, duplicate: true };
  const delivery = resolveInternalBrokerDeliveryRoute(input);
  if (!channel && !tenantChannel && !noticeRoute?.wahaNumberId) throw new Error("Nenhum canal corporativo ativo foi configurado.");
  const id = randomUUID();
  const now = new Date();
  const [inserted] = await db.insert(schema.whatsappOutboundMessages).values({
    id, tenantId: input.tenantId, channelId: channel?.id ?? null,
    deliveryRoute: noticeRoute ? noticeRoute.route : tenantChannel ? "waha_direct" : delivery.route,
    holdReason: noticeRoute?.note ?? null,
    textVariant: noticeRoute?.route === "waha_direct" ? noticeRoute.variant ?? null : null,
    wahaNumberId: noticeRoute ? noticeRoute.wahaNumberId : tenantChannel?.wahaNumberId ?? delivery.wahaNumberId,
    noticeKey: teamNotice?.key ?? null,
    recipientType: input.recipientType, recipientId: input.recipientId ?? null,
    destinationPhone,
    purpose: input.purpose,
    messageType: primaryResolved.type,
    templateName: primaryResolved.templateName,
    templateLanguage: primaryResolved.templateLanguage,
    variables,
    providerVariables: primaryResolved.providerVariables ?? null,
    templateVariableNames: primaryResolved.templateVariableNames ?? null,
    messagePolicyId: messagePlan?.policyId ?? null,
    messagePolicyVersion: messagePlan?.policyVersion ?? null,
    renderedBody: (noticeRoute?.route === "waha_direct" ? noticeRoute.text : null) ?? tenantChannel?.text ?? primaryResolved.renderedBody ?? null,
    fallbackMessageType: messagePlan?.fallback?.type ?? null,
    fallbackTemplateName: messagePlan?.fallback?.templateName ?? null,
    fallbackTemplateLanguage: messagePlan?.fallback?.templateLanguage ?? null,
    fallbackRenderedBody: messagePlan?.fallback?.renderedBody ?? null,
    fallbackProviderVariables: messagePlan?.fallback?.providerVariables ?? null,
    fallbackTemplateVariableNames: messagePlan?.fallback?.templateVariableNames ?? null,
    status: input.scheduledAt && input.scheduledAt > now ? "pending" : "queued", idempotencyKey: input.idempotencyKey,
    scheduledAt: input.scheduledAt ?? null, queuedAt: now, requestedBy: input.requestedBy ?? null, createdAt: now, updatedAt: now,
  }).onConflictDoNothing().returning({ id: schema.whatsappOutboundMessages.id });
  if (!inserted) {
    return resolvePostSaleOutboundInsert({
      readRacedRow: async () => {
        const [raced] = await db.select({ id: schema.whatsappOutboundMessages.id, status: schema.whatsappOutboundMessages.status }).from(schema.whatsappOutboundMessages)
          .where(and(eq(schema.whatsappOutboundMessages.tenantId, input.tenantId), eq(schema.whatsappOutboundMessages.idempotencyKey, input.idempotencyKey))).limit(1);
        return raced ?? null;
      },
      intendedStatus: input.scheduledAt && input.scheduledAt > now ? "pending" : "queued",
    });
  }
  if (input.requestedBy) {
    await db.insert(schema.auditLogs).values({ id: randomUUID(), userId: input.requestedBy, entidade: "whatsapp_outbound_message", entidadeId: inserted.id, acao: "whatsapp_message_queued" });
  }
  return resolvePostSaleOutboundInsert({ insertedId: inserted.id, intendedStatus: input.scheduledAt && input.scheduledAt > now ? "pending" : "queued" });
}

/**
 * Persists and immediately attempts one configured event message.
 *
 * The outbox remains the source of truth: callers use this helper only when
 * the business flow needs the provider result before it can advance (for
 * example, the first qualification message).
 */
export async function enqueueAndProcessMetaEventMessage(
  input: Parameters<typeof enqueueMetaTemplateMessage>[0],
) {
  const queued = await enqueueMetaTemplateMessage(input);
  await processMetaOutboundBatch(1, input.tenantId, queued.id);
  const [message] = await getDatabase().select({
    id: schema.whatsappOutboundMessages.id,
    channelId: schema.whatsappOutboundMessages.channelId,
    status: schema.whatsappOutboundMessages.status,
    messageType: schema.whatsappOutboundMessages.messageType,
    renderedBody: schema.whatsappOutboundMessages.renderedBody,
    fallbackRenderedBody: schema.whatsappOutboundMessages.fallbackRenderedBody,
    providerMessageId: schema.whatsappOutboundMessages.providerMessageId,
    providerErrorCode: schema.whatsappOutboundMessages.providerErrorCode,
    providerErrorMessage: schema.whatsappOutboundMessages.providerErrorMessage,
  }).from(schema.whatsappOutboundMessages).where(and(
    eq(schema.whatsappOutboundMessages.id, queued.id),
    eq(schema.whatsappOutboundMessages.tenantId, input.tenantId),
  )).limit(1);
  if (!message) throw new Error("Mensagem configurada não foi encontrada no outbox.");
  return message;
}

/**
 * Every message to a team member leaves only through the company WhatsApp (WAHA), never through Meta
 * (26/11/2026, decisão do diretor: o 130472 da Meta deixou corretores sem a confirmação do plantão).
 * The connected company number is preferred; a disconnected one still takes the row, which waits for
 * it to come back (see the WAHA retry in processMetaOutboundBatch). Without any company number the
 * row is recorded as failed, never moved to Meta.
 */
export function isTeamMemberOnlyCompanyNumber(input: { recipientType: string; purpose?: string | null }) {
  return input.recipientType === "user" && input.purpose !== "postSaleSurvey";
}

const companyNumberForTeam = getTeamCompanyNumberId;

/** The team's company number is reserved: the post-sale survey never leaves through it (26/11/2026). */
const POST_SALE_TEAM_NUMBER_MESSAGE = "O WhatsApp da empresa é reservado para a equipe; a pesquisa não sai por ele.";

async function enqueueTeamMemberCompanyMessage(input: {
  tenantId: string;
  recipientId?: string;
  destinationPhone: string;
  purpose: string;
  variables: string[];
  /** Free text already written by the caller; otherwise the notice text is rendered from the variables. */
  body?: string;
  requestedBy?: string | null;
  idempotencyKey: string;
  scheduledAt?: Date;
}) {
  const db = getDatabase();
  const [existing] = await db.select({ id: schema.whatsappOutboundMessages.id, status: schema.whatsappOutboundMessages.status }).from(schema.whatsappOutboundMessages)
    .where(and(eq(schema.whatsappOutboundMessages.tenantId, input.tenantId), eq(schema.whatsappOutboundMessages.idempotencyKey, input.idempotencyKey))).limit(1);
  if (existing) return { id: existing.id, status: existing.status as WhatsAppOutboundStatus, duplicate: true };
  const teamNotice = teamNoticeForPurpose(input.purpose);
  const setting = teamNotice ? await getTeamNoticeSetting(input.tenantId, teamNotice) : null;
  const id = randomUUID();
  const now = new Date();
  const base = {
    id, tenantId: input.tenantId, channelId: null, deliveryRoute: "waha_direct" as const,
    recipientType: "user" as const, recipientId: input.recipientId ?? null, destinationPhone: input.destinationPhone,
    purpose: input.purpose, messageType: "text" as const, templateName: "__text__", templateLanguage: "pt_BR",
    variables: input.variables, noticeKey: teamNotice?.key ?? null, idempotencyKey: input.idempotencyKey,
    scheduledAt: input.scheduledAt ?? null, queuedAt: now, requestedBy: input.requestedBy ?? null, createdAt: now, updatedAt: now,
  };
  const insertRow = async (values: Partial<typeof schema.whatsappOutboundMessages.$inferInsert>, status: WhatsAppOutboundStatus) => {
    const [inserted] = await db.insert(schema.whatsappOutboundMessages).values({ ...base, wahaNumberId: null, ...values, status })
      .onConflictDoNothing().returning({ id: schema.whatsappOutboundMessages.id });
    if (!inserted) {
      const [raced] = await db.select({ id: schema.whatsappOutboundMessages.id, status: schema.whatsappOutboundMessages.status }).from(schema.whatsappOutboundMessages)
        .where(and(eq(schema.whatsappOutboundMessages.tenantId, input.tenantId), eq(schema.whatsappOutboundMessages.idempotencyKey, input.idempotencyKey))).limit(1);
      return { id: raced?.id ?? id, status: (raced?.status ?? status) as WhatsAppOutboundStatus, duplicate: true };
    }
    if (input.requestedBy) {
      await db.insert(schema.auditLogs).values({ id: randomUUID(), userId: input.requestedBy, entidade: "whatsapp_outbound_message", entidadeId: id, acao: "whatsapp_message_queued" });
    }
    return { id, status, duplicate: false };
  };
  // Turned off by the director: not sent (kept as skipped), as before.
  if (teamNotice && setting && !setting.enabled) {
    return insertRow({ templateName: "__skipped__", holdReason: "disabled" }, "skipped");
  }
  const rendered = input.body
    ? { text: input.body, variant: null as string | null }
    : teamNotice && setting
      ? await renderTeamNoticeText({
        tenantId: input.tenantId, notice: teamNotice, setting, variables: input.variables,
        builtIn: resolveNoticeTextVariants(input.purpose, input.variables), seed: input.idempotencyKey, recipientId: input.recipientId ?? null, purpose: input.purpose,
      })
      : { text: resolveTemplateTextBody(input.purpose, input.variables), variant: null };
  const wahaNumberId = await companyNumberForTeam(input.tenantId);
  if (!wahaNumberId || !rendered?.text) {
    return insertRow({
      renderedBody: rendered?.text ?? null, providerErrorCode: wahaNumberId ? "COMPANY_TEXT_EMPTY" : "COMPANY_NUMBER_UNAVAILABLE",
      providerErrorMessage: wahaNumberId ? "O aviso ficou sem texto para o WhatsApp da empresa." : "Nenhum WhatsApp da empresa cadastrado; mensagens para a equipe não usam a Meta.",
      failedAt: now,
    }, "failed");
  }
  return insertRow({ wahaNumberId, renderedBody: rendered.text, textVariant: rendered.variant ?? null }, input.scheduledAt && input.scheduledAt > now ? "pending" : "queued");
}

/** The company WAHA number when it can send now (connected and not paused by the breaker). */
async function usableCompanyNumber(tenantId: string): Promise<{ id: string | null; pausedUntil: Date | null }> {
  const id = await findConnectedTenantChannelId(tenantId);
  if (!id) return { id: null, pausedUntil: null };
  const [number] = await getDatabase().select({ pausedUntil: schema.wahaNumbers.pausedUntil }).from(schema.wahaNumbers).where(eq(schema.wahaNumbers.id, id)).limit(1);
  const pausedUntil = number?.pausedUntil && number.pausedUntil > new Date() ? number.pausedUntil : null;
  return { id: pausedUntil ? null : id, pausedUntil };
}

/** Whether the broker wrote to an official number in the last 24h (Meta's free-text window). */
export async function brokerMetaWindowOpen(tenantId: string, phone: string) {
  const suffix = phone.replace(/\D/g, "").slice(-8);
  if (suffix.length < 8) return false;
  const [message] = await getDatabase().select({ id: schema.whatsappMessages.id }).from(schema.whatsappMessages).where(and(
    eq(schema.whatsappMessages.tenantId, tenantId),
    inArray(schema.whatsappMessages.provider, [META_CLOUD_PROVIDER, "meta"]),
    inArray(schema.whatsappMessages.direction, ["incoming", "inbound"]),
    gte(schema.whatsappMessages.sentAt, new Date(Date.now() - 24 * 60 * 60 * 1000)),
    sql`RIGHT(REGEXP_REPLACE(${schema.whatsappMessages.phone}, '[^0-9]', '', 'g'), 8) = ${suffix}`,
  )).limit(1);
  return Boolean(message);
}

/** Queue a tenant-scoped text message through the protected outbox (supports Meta Cloud or WAHA Direct for team). */
export async function enqueueMetaTextMessage(input: {
  tenantId: string;
  channelId?: string;
  recipientType: "lead" | "client" | "user";
  recipientId?: string;
  destinationPhone: string;
  body: string;
  requestedBy?: string | null;
  idempotencyKey: string;
  scheduledAt?: Date;
  purpose?: string;
  /** Only for the shift reminder: persist WAHA-direct without any Meta fallback. */
  forceCompanyWahaOnly?: boolean;
  messagePolicyId?: string | null;
  messagePolicyVersion?: number | null;
  dutyDate?: string;
}) {
  const body = z.string().trim().min(1).max(4096).parse(input.body);
  const dutyShiftReminder = input.forceCompanyWahaOnly === true;
  if (dutyShiftReminder && (input.purpose !== "dutyShiftReminder" || input.recipientType !== "user")) {
    throw new Error("A rota WAHA exclusiva está reservada ao lembrete de plantão.");
  }
  const parsedPhone = phoneSchema.safeParse(input.destinationPhone);
  if (!dutyShiftReminder && !parsedPhone.success) phoneSchema.parse(input.destinationPhone);
  const requestedDestinationPhone = parsedPhone.success ? parsedPhone.data : "";
  // Team member: the profile number as is (see enqueueMetaTemplateMessage).
  const destinationPhone = requestedDestinationPhone && input.recipientType === "user"
    ? requestedDestinationPhone
    : requestedDestinationPhone
    ? await resolveCanonicalWhatsAppDestination({
      tenantId: input.tenantId,
      phone: requestedDestinationPhone,
      leadId: input.recipientType === "lead" ? input.recipientId : null,
    }) ?? requestedDestinationPhone
    : "";
  const db = getDatabase();
  if (dutyShiftReminder) {
    const idempotency = and(
      eq(schema.whatsappOutboundMessages.tenantId, input.tenantId),
      eq(schema.whatsappOutboundMessages.idempotencyKey, input.idempotencyKey),
    );
    const [existing] = await db.select({
      id: schema.whatsappOutboundMessages.id,
      status: schema.whatsappOutboundMessages.status,
      providerErrorCode: schema.whatsappOutboundMessages.providerErrorCode,
    }).from(schema.whatsappOutboundMessages).where(idempotency).limit(1);
    const now = new Date();
    const company = requestedDestinationPhone ? await usableCompanyNumber(input.tenantId) : { id: null, pausedUntil: null };
    const errorCode = dutyShiftReminderFailureCode(requestedDestinationPhone, company.id);
    const noticeKey = "DUTY_SHIFT_REMINDER";
    if (existing) {
      const canRetryConfigurationFailure = existing.status === "failed"
        && !errorCode
        && (existing.providerErrorCode === "COMPANY_NUMBER_UNAVAILABLE" || existing.providerErrorCode === "BROKER_PHONE_UNAVAILABLE");
      if (canRetryConfigurationFailure) {
        await db.update(schema.whatsappOutboundMessages).set({
          deliveryRoute: "waha_direct", wahaNumberId: company.id, destinationPhone,
          renderedBody: body, messagePolicyId: input.messagePolicyId ?? null, messagePolicyVersion: input.messagePolicyVersion ?? null,
          status: "queued", providerErrorCode: null, providerErrorMessage: null, failedAt: null,
          attempts: 0, nextAttemptAt: null, holdReason: null, queuedAt: now, updatedAt: now,
        }).where(and(idempotency, eq(schema.whatsappOutboundMessages.status, "failed")));
        return { id: existing.id, status: "queued" as const, duplicate: true };
      }
      return { id: existing.id, status: existing.status as WhatsAppOutboundStatus, duplicate: true };
    }
    const id = randomUUID();
    const [inserted] = await db.insert(schema.whatsappOutboundMessages).values({
      id, tenantId: input.tenantId, channelId: null,
      deliveryRoute: "waha_direct", wahaNumberId: errorCode ? null : company.id,
      recipientType: "user", recipientId: input.recipientId ?? null, destinationPhone,
      purpose: "dutyShiftReminder", messageType: "text", templateName: "__text__", templateLanguage: "pt_BR", variables: [body, input.dutyDate ?? ""],
      renderedBody: body, messagePolicyId: input.messagePolicyId ?? null, messagePolicyVersion: input.messagePolicyVersion ?? null,
      status: errorCode ? "failed" : input.scheduledAt && input.scheduledAt > now ? "pending" : "queued",
      providerErrorCode: errorCode,
      providerErrorMessage: errorCode === "BROKER_PHONE_UNAVAILABLE" ? "Corretor sem telefone cadastrado." : errorCode === "COMPANY_NUMBER_UNAVAILABLE" ? "Número corporativo WAHA indisponível." : null,
      failedAt: errorCode ? now : null,
      noticeKey, idempotencyKey: input.idempotencyKey,
      scheduledAt: input.scheduledAt ?? null, queuedAt: now, requestedBy: input.requestedBy ?? null, createdAt: now, updatedAt: now,
    }).onConflictDoNothing().returning({ id: schema.whatsappOutboundMessages.id });
    if (!inserted) {
      const [raced] = await db.select({ id: schema.whatsappOutboundMessages.id, status: schema.whatsappOutboundMessages.status })
        .from(schema.whatsappOutboundMessages).where(idempotency).limit(1);
      return { id: raced?.id ?? id, status: (raced?.status ?? (errorCode ? "failed" : "queued")) as WhatsAppOutboundStatus, duplicate: true };
    }
    return { id, status: (errorCode ? "failed" : "queued") as WhatsAppOutboundStatus, duplicate: false };
  }

  if (isTeamMemberOnlyCompanyNumber({ recipientType: input.recipientType, purpose: input.purpose ?? "directText" })) {
    if (!destinationPhone) phoneSchema.parse(input.destinationPhone);
    return enqueueTeamMemberCompanyMessage({
      tenantId: input.tenantId, recipientId: input.recipientId, destinationPhone, purpose: input.purpose ?? "directText", variables: [body],
      body, requestedBy: input.requestedBy, idempotencyKey: input.idempotencyKey, scheduledAt: input.scheduledAt,
    });
  }
  const delivery = resolveInternalBrokerDeliveryRoute({
    tenantId: input.tenantId,
    recipientType: input.recipientType,
    purpose: input.purpose ?? "directText",
  });
  const channel = assertMetaChannelAvailable(await resolveMetaChannel({
    tenantId: input.tenantId,
    recipientType: input.recipientType,
    recipientId: input.recipientId,
    customerPhone: destinationPhone,
    pinnedChannelId: input.channelId,
  }));
  // Free text to a broker follows the "Mensagens do chat" choice: the company
  // WhatsApp when it is connected (Meta otherwise), or the official Meta only.
  const chatSetting = input.recipientType === "user" ? await getTeamNoticeSetting(input.tenantId, BROKER_CHAT_NOTICE).catch(() => null) : null;
  const chatViaCompany = chatSetting?.channel === "company_number";
  const company = chatViaCompany ? await usableCompanyNumber(input.tenantId).catch(() => ({ id: null, pausedUntil: null })) : null;
  const tenantChannelId = company?.id ?? null;
  // The chat was set to the company WhatsApp and it is down: Meta only
  // delivers free text inside the broker's 24h window, so outside it the
  // message is refused with the reason instead of failing at Meta.
  if (chatViaCompany && !tenantChannelId && !(await brokerMetaWindowOpen(input.tenantId, destinationPhone))) {
    throw new Error(companyChatUnavailableMessage(company?.pausedUntil ?? null));
  }
  if (!channel && !tenantChannelId) throw new Error("Nenhum canal corporativo ativo foi configurado.");
  const [existing] = await db.select().from(schema.whatsappOutboundMessages).where(and(eq(schema.whatsappOutboundMessages.tenantId, input.tenantId), eq(schema.whatsappOutboundMessages.idempotencyKey, input.idempotencyKey))).limit(1);
  if (existing) return { id: existing.id, status: existing.status as WhatsAppOutboundStatus, duplicate: true };
  const id = randomUUID();
  const now = new Date();
  await db.insert(schema.whatsappOutboundMessages).values({
    id, tenantId: input.tenantId, channelId: channel?.id ?? null,
    deliveryRoute: tenantChannelId ? "waha_direct" : delivery.route, wahaNumberId: tenantChannelId ?? delivery.wahaNumberId,
    ...(tenantChannelId ? { renderedBody: body } : {}),
    recipientType: input.recipientType, recipientId: input.recipientId ?? null,
    destinationPhone, purpose: input.purpose ?? "directText", messageType: "text", templateName: "__text__", templateLanguage: "pt_BR", variables: [body],
    status: input.scheduledAt && input.scheduledAt > now ? "pending" : "queued", idempotencyKey: input.idempotencyKey,
    scheduledAt: input.scheduledAt ?? null, queuedAt: now, requestedBy: input.requestedBy ?? null, createdAt: now, updatedAt: now,
  });
  if (input.requestedBy) {
    await db.insert(schema.auditLogs).values({ id: randomUUID(), userId: input.requestedBy, entidade: "whatsapp_outbound_message", entidadeId: id, acao: "whatsapp_message_queued" });
  }
  return { id, status: "queued" as const, duplicate: false };
}

/** Queues the post-sale opening through the exact WAHA source number, without cross-channel fallback. */
export async function enqueuePostSaleSurveyWahaMessage(input: {
  tenantId: string;
  leadId: string;
  wahaNumberId: string;
  destinationPhone: string;
  body: string;
  requestedBy: string;
  idempotencyKey: string;
  scheduledAt?: Date;
}) {
  const destinationPhone = phoneSchema.parse(input.destinationPhone);
  const body = z.string().trim().min(1).max(4096).parse(input.body);
  const db = getDatabase();
  const [existing] = await db.select({ id: schema.whatsappOutboundMessages.id, status: schema.whatsappOutboundMessages.status })
    .from(schema.whatsappOutboundMessages)
    .where(and(eq(schema.whatsappOutboundMessages.tenantId, input.tenantId), eq(schema.whatsappOutboundMessages.idempotencyKey, input.idempotencyKey)))
    .limit(1);
  if (existing) return { id: existing.id, status: existing.status as WhatsAppOutboundStatus, duplicate: true };

  const [lead] = await db.select({ id: schema.leads.id, branchId: sql<string | null>`coalesce(${schema.leads.branchId}, ${schema.leadQueues.branchId})` })
    .from(schema.leads)
    .leftJoin(schema.leadQueues, eq(schema.leadQueues.id, schema.leads.queueId))
    .where(and(
      eq(schema.leads.id, input.leadId),
      eq(schema.leads.tenantId, input.tenantId),
      isNull(schema.leads.deletedAt),
      isNull(schema.leads.archivedAt),
    )).limit(1);
  if (!lead) throw Object.assign(new Error("Lead indisponível nesta empresa."), { code: "POST_SALE_SOURCE_UNAVAILABLE" });

  const [number] = await db.select({ id: schema.wahaNumbers.id, scope: schema.wahaNumbers.scope, branchId: schema.wahaNumbers.branchId, status: schema.wahaNumbers.status, pausedUntil: schema.wahaNumbers.pausedUntil })
    .from(schema.wahaNumbers)
    .where(and(
      eq(schema.wahaNumbers.id, input.wahaNumberId),
      eq(schema.wahaNumbers.tenantId, input.tenantId),
      inArray(schema.wahaNumbers.scope, ["tenant", "branch"]),
      inArray(schema.wahaNumbers.status, TENANT_CHANNEL_CONNECTED_STATUSES),
    ))
    .limit(1);
  if (!number || !isPostSaleWahaNumberAllowed(number, lead.branchId) || (number.pausedUntil && number.pausedUntil > new Date())) {
    throw Object.assign(new Error("O número de origem está indisponível."), { code: "POST_SALE_SOURCE_UNAVAILABLE" });
  }
  if (number.id === await getTeamCompanyNumberId(input.tenantId)) {
    throw Object.assign(new Error(POST_SALE_TEAM_NUMBER_MESSAGE), { code: "POST_SALE_SOURCE_UNAVAILABLE" });
  }

  const id = randomUUID();
  const now = new Date();
  const [inserted] = await db.insert(schema.whatsappOutboundMessages).values({
    id,
    tenantId: input.tenantId,
    channelId: null,
    deliveryRoute: "waha_direct",
    wahaNumberId: number.id,
    recipientType: "lead",
    recipientId: input.leadId,
    destinationPhone,
    purpose: "postSaleSurvey",
    messageType: "text",
    templateName: "__text__",
    templateLanguage: "pt_BR",
    variables: [body],
    renderedBody: body,
    status: input.scheduledAt && input.scheduledAt > now ? "pending" : "queued",
    idempotencyKey: input.idempotencyKey,
    scheduledAt: input.scheduledAt ?? null,
    queuedAt: now,
    requestedBy: input.requestedBy,
    createdAt: now,
    updatedAt: now,
  }).onConflictDoNothing().returning({ id: schema.whatsappOutboundMessages.id });
  if (!inserted) {
    return resolvePostSaleOutboundInsert({
      readRacedRow: async () => {
        const [raced] = await db.select({ id: schema.whatsappOutboundMessages.id, status: schema.whatsappOutboundMessages.status }).from(schema.whatsappOutboundMessages)
          .where(and(eq(schema.whatsappOutboundMessages.tenantId, input.tenantId), eq(schema.whatsappOutboundMessages.idempotencyKey, input.idempotencyKey))).limit(1);
        return raced ?? null;
      },
      intendedStatus: input.scheduledAt && input.scheduledAt > now ? "pending" : "queued",
    });
  }
  await db.insert(schema.auditLogs).values({
    id: randomUUID(), userId: input.requestedBy, entidade: "whatsapp_outbound_message", entidadeId: id,
    acao: "whatsapp_message_queued", metadata: { source: "post_sale_audit" }, createdAt: now,
  });
  return resolvePostSaleOutboundInsert({ insertedId: inserted.id, intendedStatus: input.scheduledAt && input.scheduledAt > now ? "pending" : "queued" });
}

/**
 * "Enviar teste para mim" do pós-venda (26/11): a abertura já montada vai para o celular de quem testa, pelo mesmo
 * número WAHA do disparo. Destinatário é o próprio usuário (nunca entra na conversa do lead) e o propósito é outro,
 * para não contar como pesquisa nem esperar o espaçamento dos envios em massa.
 */
export async function enqueuePostSaleTestWahaMessage(input: {
  tenantId: string;
  userId: string;
  wahaNumberId: string;
  destinationPhone: string;
  body: string;
  idempotencyKey: string;
}) {
  const destinationPhone = phoneSchema.parse(input.destinationPhone);
  const body = z.string().trim().min(1).max(4096).parse(input.body);
  const db = getDatabase();
  const [number] = await db.select({ id: schema.wahaNumbers.id, pausedUntil: schema.wahaNumbers.pausedUntil })
    .from(schema.wahaNumbers)
    .where(and(
      eq(schema.wahaNumbers.id, input.wahaNumberId),
      eq(schema.wahaNumbers.tenantId, input.tenantId),
      inArray(schema.wahaNumbers.scope, ["tenant", "branch"]),
      inArray(schema.wahaNumbers.status, TENANT_CHANNEL_CONNECTED_STATUSES),
    ))
    .limit(1);
  if (!number || (number.pausedUntil && number.pausedUntil > new Date())) {
    throw Object.assign(new Error("O número de origem está indisponível."), { code: "POST_SALE_SOURCE_UNAVAILABLE" });
  }
  if (number.id === await getTeamCompanyNumberId(input.tenantId)) {
    throw Object.assign(new Error(POST_SALE_TEAM_NUMBER_MESSAGE), { code: "POST_SALE_SOURCE_UNAVAILABLE" });
  }
  const id = randomUUID();
  const now = new Date();
  const [inserted] = await db.insert(schema.whatsappOutboundMessages).values({
    id,
    tenantId: input.tenantId,
    channelId: null,
    deliveryRoute: "waha_direct",
    wahaNumberId: number.id,
    recipientType: "user",
    recipientId: input.userId,
    destinationPhone,
    purpose: "postSaleTest",
    messageType: "text",
    templateName: "__text__",
    templateLanguage: "pt_BR",
    variables: [body],
    renderedBody: body,
    status: "queued",
    idempotencyKey: input.idempotencyKey,
    queuedAt: now,
    requestedBy: input.userId,
    createdAt: now,
    updatedAt: now,
  }).onConflictDoNothing().returning({ id: schema.whatsappOutboundMessages.id });
  return { id: inserted?.id ?? id, status: "queued" as WhatsAppOutboundStatus, duplicate: !inserted };
}

/** Endereço público do CRM, o mesmo dos links dos avisos da equipe. */
export function textBaseUrl() {
  return process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.APP_URL?.trim() || "https://crm.ancorasaude.cloud";
}

/** The values a team notice's text shows, read from the outbox variables (same order as the Meta template). */
function noticeTextFields(purpose: string, rawVariables: string[], urlButtonParameter?: string): NoticeFields | null {
  if (purpose === "brokerInvitation") {
    // The secret link is put in at send time (see withInviteLink).
    return { purpose, name: rawVariables[0]?.trim() || "Corretor(a)", company: rawVariables[1]?.trim() || "sua corretora", link: INVITE_LINK_PLACEHOLDER };
  }
  const baseUrl = textBaseUrl();
  if (purpose === "brokerAccountActivated") {
    return {
      purpose,
      name: rawVariables[0]?.trim() || "Corretor(a)",
      company: rawVariables[1]?.trim() || "Âncora",
      loginUrl: rawVariables[2]?.trim() || process.env.CRM_LOGIN_URL?.trim() || "https://crm.ancorasaude.cloud/login",
    };
  }
  if (purpose === "brokerLeadNotification" || purpose === "newLeadAssignment") {
    const split = splitMetaWhatsAppTemplateVariables(purpose, rawVariables);
    const leadId = urlButtonParameter || split.urlButtonParameter;
    return {
      purpose,
      broker: split.bodyVariables[1] || rawVariables[1] || "Corretor(a)",
      lead: split.bodyVariables[2] || rawVariables[2] || "Cliente",
      product: split.bodyVariables[3] || rawVariables[3] || "Plano de saúde",
      link: leadId ? `${baseUrl}/leads/${leadId}` : null,
    };
  }
  if (purpose === "leadAssignmentConfirmed") {
    const split = splitMetaWhatsAppTemplateVariables(purpose, rawVariables);
    const leadId = urlButtonParameter || split.urlButtonParameter;
    return {
      purpose,
      broker: split.bodyVariables[0] || rawVariables[0] || "Corretor(a)",
      lead: split.bodyVariables[1] || rawVariables[1] || "Cliente",
      phone: split.bodyVariables[2] || rawVariables[2] || "",
      interest: split.bodyVariables[3] || rawVariables[3] || "Plano de Saúde",
      leadType: split.bodyVariables[4] || rawVariables[4] || "Individual",
      dependents: split.bodyVariables[5] || rawVariables[5] || "0",
      city: split.bodyVariables[6] || rawVariables[6] || "Não informada",
      link: leadId ? `${baseUrl}/conversas?lead=${leadId}` : null,
    };
  }
  if (purpose === "taskReminder") {
    return { purpose, name: rawVariables[0] || "Usuário", task: rawVariables[1] || "Tarefa agendada", when: rawVariables[2] || "Hoje" };
  }
  if (purpose === "leadAssignmentUnavailable" || purpose === "leadAssignmentExpired") {
    return {
      purpose,
      broker: rawVariables[0]?.trim() || "Corretor(a)",
      lead: rawVariables[1]?.trim() || "seu lead",
    };
  }
  if (purpose === "dutyPresenceConfirmation") {
    const confirmationId = urlButtonParameter || rawVariables[2]?.trim() || "";
    return {
      purpose,
      broker: rawVariables[0]?.trim() || "Corretor(a)",
      hour: rawVariables[1]?.trim() || "",
      link: confirmationId ? `${baseUrl}/confirm_presence?id=${confirmationId}` : null,
    };
  }
  if (purpose === "leadFeedbackReminder") {
    return { purpose, broker: rawVariables[0]?.trim() || "Corretor(a)", lead: rawVariables[1]?.trim() || "seu lead" };
  }
  if (purpose === "leadClosingStage") {
    const leadId = rawVariables[2]?.trim();
    return {
      purpose,
      broker: rawVariables[0]?.trim() || "Corretor(a)",
      lead: rawVariables[1]?.trim() || "Seu cliente",
      link: leadId ? `${baseUrl}/leads/${leadId}` : null,
    };
  }
  if (purpose === "dailyLeadsReport") {
    return { purpose, date: rawVariables[0]?.trim() || "hoje", report: rawVariables[1]?.trim() || "Nenhum lead entrou hoje.", link: `${baseUrl}/dashboard?tab=funnel` };
  }
  if (purpose === "leadClosingDirectorAlert") {
    const leadId = rawVariables[6]?.trim();
    return {
      purpose,
      lead: rawVariables[0]?.trim() || "Cliente",
      phone: rawVariables[1]?.trim() || "Sem telefone",
      deal: rawVariables[2]?.trim() || "Sem valor e vidas registrados ainda",
      broker: rawVariables[3]?.trim() || "Sem corretor",
      stage: rawVariables[4]?.trim() || "Fechamento",
      summary: rawVariables[5]?.trim() || "A IA ainda não resumiu esta conversa.",
      link: leadId ? `${baseUrl}/leads/${leadId}` : null,
    };
  }
  if (purpose === "leadConvertedDirectorAlert") {
    // "-" marca linha omitida (o envio não aceita variável vazia).
    const line = (index: number) => {
      const value = rawVariables[index]?.trim() ?? "";
      return value && value !== "-" ? value : null;
    };
    const leadId = line(9);
    return {
      purpose,
      lead: line(0) ?? "Cliente",
      phone: line(1) ?? "Sem telefone",
      deal: line(2) ?? "Sem valor e vidas registrados ainda",
      broker: line(3) ?? "Sem corretor",
      closingTime: line(4),
      confirmedBy: line(5),
      registeredBy: line(6),
      quote: line(7),
      missing: line(8),
      link: leadId ? `${baseUrl}/leads/${leadId}` : null,
    };
  }
  if (purpose === "leadSaleRegisteredDirectorAlert") {
    const leadId = rawVariables[3]?.trim();
    return {
      purpose,
      lead: rawVariables[0]?.trim() || "Cliente",
      broker: rawVariables[1]?.trim() || "Sem corretor",
      deal: rawVariables[2]?.trim() || "Sem valor e vidas registrados ainda",
      link: leadId ? `${baseUrl}/leads/${leadId}` : null,
    };
  }
  if (purpose === "leadClientReturned") {
    const leadId = rawVariables[3]?.trim();
    return {
      purpose,
      broker: rawVariables[0]?.trim() || "Corretor(a)",
      lead: rawVariables[1]?.trim() || "Seu cliente",
      since: rawVariables[2]?.trim() || "a distribuição",
      // A conversa é onde o corretor responde (30/11: link direto para a área).
      link: leadId ? `${baseUrl}/conversas?leadId=${encodeURIComponent(leadId)}` : null,
    };
  }
  if (purpose === "leadWaitingReply") {
    const leadId = rawVariables[3]?.trim();
    return {
      purpose,
      broker: rawVariables[0]?.trim() || "Corretor(a)",
      lead: rawVariables[1]?.trim() || "Seu cliente",
      waited: rawVariables[2]?.trim() || "alguns minutos",
      link: leadId ? `${baseUrl}/conversas?leadId=${encodeURIComponent(leadId)}` : null,
    };
  }
  return null;
}

export function resolveTemplateTextBody(purpose: string, rawVariables: string[], urlButtonParameter?: string): string {
  const baseUrl = textBaseUrl();

  if (purpose === "brokerInvitation") {
    const nome = rawVariables[0]?.trim() || "Corretor(a)";
    const empresa = rawVariables[1]?.trim() || "Âncora";
    const link = urlButtonParameter
      ? inviteLinkFor(urlButtonParameter)
      : baseUrl;
    return `Olá *${nome}*! 👋\n\nVocê recebeu um convite para criar seu acesso no sistema *${empresa}*.\n\nAcesse o link abaixo para definir sua senha e entrar no sistema:\n${link}\n\n_Este link é individual e seguro._`;
  }

  // Team notices: the original wording is version 0 of the rotation.
  const fields = noticeTextFields(purpose, rawVariables, urlButtonParameter);
  if (fields) return builtInNoticeVariants(fields, 12)[0]!;

  if (purpose === "clientNotice") {
    const nome = rawVariables[0] || "Cliente";
    const msg = rawVariables[1] || "";
    return `📢 *Aviso Âncora CRM*\n\nOlá *${nome}*,\n\n${msg}`;
  }

  if (purpose === "leadQualification" || purpose === "lead_qualification") {
    const nome = rawVariables[0] || "Cliente";
    return `Olá *${nome}*!\n\nSomos da equipe de atendimento. Como podemos te ajudar a encontrar o melhor plano de saúde hoje?`;
  }

  return rawVariables.filter(Boolean).join("\n") || "Notificação Âncora CRM";
}

/**
 * Every built-in wording of a team notice for the company number (rotation
 * against identical runs); other purposes have only their single text.
 */
export function resolveNoticeTextVariants(purpose: string, rawVariables: string[], now = new Date()): string[] {
  const fields = noticeTextFields(purpose, rawVariables);
  return fields ? builtInNoticeVariants(fields, localHour(now)) : [resolveTemplateTextBody(purpose, rawVariables)];
}

type OutboundRow = typeof schema.whatsappOutboundMessages.$inferSelect;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function mirrorPostSaleSurveyMessage(row: OutboundRow) {
  try {
    const { syncPostSaleConversationMessage } = await import("./post-sale-conversation-sync");
    await syncPostSaleConversationMessage({ tenantId: row.tenantId, outboundId: row.id });
  } catch (error) {
    console.warn("[post-sale] conversation_history_sync_failed", {
      tenantId: row.tenantId,
      outboundId: row.id,
      error: error instanceof Error ? error.message.slice(0, 160) : "unknown",
    });
  }
}

async function syncPostSaleSurveyOutbound(row: OutboundRow, result: { status: "sent" | "failed" | "skipped"; reason?: string }) {
  if (row.purpose !== "postSaleSurvey") return;
  // "Enviar teste para mim" (26/11): vai para quem testa, não é pesquisa de nenhum lead.
  if (row.idempotencyKey.startsWith("post-sale-test:")) return;
  const reminderPrefix = "post-sale-reminder:";
  if (row.idempotencyKey.startsWith(reminderPrefix)) {
    // "post-sale-reminder:<surveyId>" or "post-sale-reminder:<surveyId>:<step reference>" (one reminder per step).
    const surveyId = row.idempotencyKey.slice(reminderPrefix.length).split(":")[0];
    if (!surveyId) return;
    await getDatabase().update(schema.postSaleSurveys).set({
      ...(result.status === "sent" ? { reminderSentAt: new Date() } : {}),
      ...(result.status === "failed" || result.status === "skipped" ? { skipReason: (result.reason ?? "Falha no lembrete de pós-venda.").slice(0, 240) } : {}),
    }).where(and(eq(schema.postSaleSurveys.id, surveyId), eq(schema.postSaleSurveys.tenantId, row.tenantId), inArray(schema.postSaleSurveys.status, ["sent", "answering"])));
    await mirrorPostSaleSurveyMessage(row);
    return;
  }
  const [, campaignId, leadId] = row.idempotencyKey.split(":");
  if (!campaignId || !leadId) return;
  const now = new Date();
  await getDatabase().update(schema.postSaleSurveys).set({
    outboundId: row.id,
    status: result.status,
    sentAt: result.status === "sent" ? now : undefined,
    skipReason: result.status === "skipped" || result.status === "failed" ? (result.reason ?? "Falha no canal de origem.").slice(0, 240) : null,
  }).where(and(
    eq(schema.postSaleSurveys.tenantId, row.tenantId),
    eq(schema.postSaleSurveys.campaignId, campaignId),
    eq(schema.postSaleSurveys.leadId, leadId),
  ));
  await mirrorPostSaleSurveyMessage(row);
}

/**
 * Applies the delivery guard to a team notice row. "held": back to the queue
 * with the reason and when to retry; "dropped": skipped for good (stale
 * reminder, duplicate, daily reminder limit). An exact dispatch (a fresh lead
 * notice) waits a few seconds inline instead of a whole cron cycle.
 */
async function guardNoticeRow(row: OutboundRow, channel: "company_number" | "meta", exact: boolean): Promise<"go" | "held" | "dropped"> {
  const db = getDatabase();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const verdict = await evaluateNoticeRow(row, channel);
    if (verdict.kind === "now") return "go";
    if (verdict.kind === "drop") {
      await db.update(schema.whatsappOutboundMessages).set({ status: "skipped", holdReason: verdict.reason, updatedAt: new Date() }).where(eq(schema.whatsappOutboundMessages.id, row.id));
      await syncPostSaleSurveyOutbound(row, { status: "skipped", reason: verdict.reason });
      return "dropped";
    }
    const waitMs = verdict.until.getTime() - Date.now();
    if (exact && attempt === 0 && waitMs <= 15_000) {
      await sleep(Math.max(waitMs, 0));
      continue;
    }
    // Fim de semana: scheduledAt = segunda 08:00, para a limpeza de pendentes antigos (24 h) não cancelar o aviso guardado.
    const weekendHold = verdict.reason === "weekend" ? { scheduledAt: verdict.until } : {};
    await db.update(schema.whatsappOutboundMessages).set({ status: "queued", attempts: row.attempts, nextAttemptAt: verdict.until, holdReason: verdict.reason, ...weekendHold, updatedAt: new Date() }).where(eq(schema.whatsappOutboundMessages.id, row.id));
    return "held";
  }
  return "go";
}

/** A presence confirmation sent by the company number counts as notified, as on the Meta path. */
async function markPresenceNotified(row: OutboundRow) {
  if (row.purpose !== "dutyPresenceConfirmation" || !Array.isArray(row.variables) || typeof row.variables[2] !== "string") return;
  await getDatabase().update(schema.dutyPresenceConfirmations).set({ notificationStatus: "sent", notificationErrorCode: null, updatedAt: new Date() }).where(and(
    eq(schema.dutyPresenceConfirmations.id, row.variables[2]),
    eq(schema.dutyPresenceConfirmations.tenantId, row.tenantId),
  ));
}

/** The presence link could not leave through the company number at all: the plantão screen shows it as failed. */
async function markPresenceFailed(row: OutboundRow) {
  if (row.purpose !== "dutyPresenceConfirmation" || !Array.isArray(row.variables) || typeof row.variables[2] !== "string") return;
  await getDatabase().update(schema.dutyPresenceConfirmations).set({ notificationStatus: "error", notificationErrorCode: "OUTBOX_DELIVERY_FAILED", updatedAt: new Date() }).where(and(
    eq(schema.dutyPresenceConfirmations.id, row.variables[2]),
    eq(schema.dutyPresenceConfirmations.tenantId, row.tenantId),
  ));
}

/**
 * When a team member's message tries the company number again. Number down or paused: every 2 min
 * for up to 2 h (it usually comes back). WAHA refused the send: 1, 2 and 4 min, then it fails.
 */
export function teamCompanyRetryAt(row: { attempts: number; createdAt: Date }, numberUnavailable: boolean, now: Date): Date | null {
  if (numberUnavailable) {
    return now.getTime() - row.createdAt.getTime() < 2 * 60 * 60_000 ? new Date(now.getTime() + 2 * 60_000) : null;
  }
  return row.attempts < 3 ? new Date(now.getTime() + Math.pow(2, row.attempts) * 60_000) : null;
}

/** A first-access invite sent by the company number counts as delivered, as on the Meta path. */
async function markInvitationSent(row: OutboundRow) {
  if (row.purpose !== "brokerInvitation" || !row.recipientId) return;
  await getDatabase().update(schema.brokerInvitations).set({ deliveryStatus: "sent", deliveryAttempts: row.attempts + 1, deliveryError: null }).where(and(
    eq(schema.brokerInvitations.id, row.recipientId),
    eq(schema.brokerInvitations.tenantId, row.tenantId),
  ));
}

/** Takes the company number's spacing slot; an exact dispatch retries once after the gap. */
async function takeCompanySlot(wahaNumberId: string, noticeKey: string, exact: boolean) {
  const critical = teamNoticeByKey(noticeKey)?.class === "critical";
  const limits = DELIVERY_LIMITS.companyNumber;
  const gapMs = critical ? limits.criticalGapMs : limits.gapMs;
  if (await reserveCompanyNumberSlot(wahaNumberId, gapMs)) return true;
  // Wait for the number's turn inside this run instead of a whole worker cycle
  // (a minute): a burst of presence calls used to leave one per minute. An
  // exact dispatch waits one gap; a critical notice in a batch waits up to
  // CRITICAL_SLOT_WAIT_MS. Informative notices go back to the queue.
  const deadline = Date.now() + (exact ? gapMs : critical ? CRITICAL_SLOT_WAIT_MS : 0);
  while (Date.now() < deadline) {
    await sleep(gapMs + Math.floor(Math.random() * (critical ? limits.criticalJitterMs : limits.jitterMs)));
    if (await reserveCompanyNumberSlot(wahaNumberId, gapMs)) return true;
  }
  return false;
}

/** Team notices that cannot wait (presence link, lead offer and lead data): no typing pause, first in line. */
const CRITICAL_NOTICE_KEYS = TEAM_NOTICES.filter((notice) => notice.class === "critical").map((notice) => notice.key);
function isCriticalNoticeRow(row: { noticeKey: string | null }) {
  return Boolean(row.noticeKey) && teamNoticeByKey(row.noticeKey!)?.class === "critical";
}

/** How long a critical notice waits for the company number's turn within one outbox run. */
const CRITICAL_SLOT_WAIT_MS = 40_000;

/** The first-access invite's secret token, checked (pending, not expired). Throws the invite's delivery error. */
async function loadInvitationToken(row: OutboundRow) {
  const [invitation] = await getDatabase().select({ tokenCiphertext: schema.brokerInvitations.tokenCiphertext, expiresAt: schema.brokerInvitations.expiresAt, status: schema.brokerInvitations.status }).from(schema.brokerInvitations).where(and(eq(schema.brokerInvitations.id, row.recipientId ?? ""), eq(schema.brokerInvitations.tenantId, row.tenantId))).limit(1);
  if (!invitation) {
    throw brokerInvitationError("BROKER_INVITATION_NOT_FOUND", "Convite de primeiro acesso não encontrado.");
  }
  if (invitation.status !== "PENDING") {
    throw brokerInvitationError("BROKER_INVITATION_NOT_PENDING", "Convite de primeiro acesso não está mais pendente.");
  }
  if (invitation.expiresAt <= new Date()) {
    throw brokerInvitationError("BROKER_INVITATION_EXPIRED", "Convite de primeiro acesso expirou antes do envio.");
  }
  const invitationKey = process.env.INVITATION_TOKEN_ENCRYPTION_KEY?.trim() || process.env.META_WHATSAPP_TOKEN_ENCRYPTION_KEY?.trim();
  if (!invitation.tokenCiphertext || !invitationKey) {
    throw brokerInvitationError(
      "BROKER_INVITATION_TOKEN_UNAVAILABLE",
      "Token seguro do convite indisponível para entrega pelo WhatsApp.",
    );
  }
  try {
    return { invitation, token: decryptChannelSecret(invitation.tokenCiphertext, invitationKey) };
  } catch {
    throw brokerInvitationError(
      "BROKER_INVITATION_TOKEN_DECRYPT_FAILED",
      "Não foi possível recuperar o token seguro do convite para entrega.",
    );
  }
}

/** The first-access page the invite opens (the same one the Meta button opens). */
export function inviteLinkFor(token: string) {
  return token.startsWith("http") ? token : `${textBaseUrl()}/primeiro-acesso?token=${encodeURIComponent(token)}`;
}

/** Company-number fallback for a team notice Meta could not send. True when it went out. */
async function sendNoticeByCompanyNumber(row: OutboundRow, metaError: unknown, exact: boolean) {
  const notice = teamNoticeByKey(row.noticeKey!);
  if (!notice || notice.metaOnly) return false;
  const db = getDatabase();
  const [number] = await db.select({ id: schema.wahaNumbers.id, relaySessionId: schema.wahaNumbers.relaySessionId, status: schema.wahaNumbers.status, pausedUntil: schema.wahaNumbers.pausedUntil })
    .from(schema.wahaNumbers).where(and(eq(schema.wahaNumbers.id, row.wahaNumberId!), eq(schema.wahaNumbers.tenantId, row.tenantId))).limit(1);
  const now = new Date();
  if (!number || !companyNumberUsable({ id: number.id, connected: TENANT_CHANNEL_CONNECTED_STATUSES.includes(number.status), pausedUntil: number.pausedUntil }, now).usable) return false;
  const variables = stringList(row.variables);
  const rendered = await renderTeamNoticeText({
    tenantId: row.tenantId, notice, setting: await getTeamNoticeSetting(row.tenantId, notice), variables,
    builtIn: resolveNoticeTextVariants(row.purpose, variables), seed: row.idempotencyKey, recipientId: row.recipientId, purpose: row.purpose,
  });
  if (!rendered) return false;
  let text = rendered.text;
  if (row.purpose === "brokerInvitation") {
    const loaded = await loadInvitationToken(row).catch(() => null);
    if (!loaded) return false;
    text = withInviteLink(text, inviteLinkFor(loaded.token));
  }
  if (!await takeCompanySlot(number.id, notice.key, exact)) return false;
  try {
    const sentByWaha = await sendWahaRelayMessage({ idempotencyKey: `${row.idempotencyKey}:company`, sessionId: number.relaySessionId, destination: row.destinationPhone.replace(/\D/g, ""), body: text, humanize: !isCriticalNoticeRow(row) });
    const reason = metaError instanceof Error ? metaError.message.slice(0, 120) : "Meta indisponível";
    await db.update(schema.whatsappOutboundMessages).set({
      status: "sent", deliveryRoute: "waha_direct", renderedBody: text, textVariant: rendered.variant, providerMessageId: sentByWaha.messageId,
      providerErrorCode: null, providerErrorMessage: `Meta não enviou (${reason}); enviado pelo WhatsApp da empresa.`,
      holdReason: null, sentAt: now, updatedAt: now,
    }).where(eq(schema.whatsappOutboundMessages.id, row.id));
    await recordCompanyNumberSuccess(number.id).catch(() => undefined);
    await markPresenceNotified(row);
    await markInvitationSent(row);
    return true;
  } catch {
    await recordCompanyNumberFailure(number.id).catch(() => undefined);
    return false;
  }
}

export async function processMetaOutboundBatch(limit = 10, tenantId?: string, outboundId?: string): Promise<{ processed: number; sent: number; failed: number; retried: number }> {
  const db = getDatabase();
  const safeLimit = Math.min(Math.max(Math.floor(limit), 1), 50);
  const now = new Date();
  // Exact dispatches are the latency-critical path for a newly offered lead.
  // Stale-row cleanup belongs to the cron/batch pass; doing it here could
  // walk and audit hundreds of old rows before the fresh message is sent.
  if (!outboundId) await cancelStaleMetaOutboundRows(tenantId, now);
  const rows = await db.select().from(schema.whatsappOutboundMessages).where(and(
    tenantId ? eq(schema.whatsappOutboundMessages.tenantId, tenantId) : undefined,
    outboundId ? eq(schema.whatsappOutboundMessages.id, outboundId) : undefined,
    or(eq(schema.whatsappOutboundMessages.status, "queued"), eq(schema.whatsappOutboundMessages.status, "pending")),
    or(lte(schema.whatsappOutboundMessages.scheduledAt, now), isNull(schema.whatsappOutboundMessages.scheduledAt)),
    or(lte(schema.whatsappOutboundMessages.nextAttemptAt, now), isNull(schema.whatsappOutboundMessages.nextAttemptAt)),
    // Avisos críticos da equipe primeiro (27/11/2026): a confirmação do plantão não espera atrás de outros avisos.
  )).orderBy(sql`case when ${inArray(schema.whatsappOutboundMessages.noticeKey, CRITICAL_NOTICE_KEYS)} then 0 else 1 end`, asc(schema.whatsappOutboundMessages.createdAt)).limit(safeLimit);
  let sent = 0;
  let failed = 0;
  let retried = 0;
  const processRow = async (row: (typeof rows)[number]) => {
    let urlButtonParameter: string | undefined;
    let invitation: { tokenCiphertext: string | null; expiresAt: Date; status: string } | undefined;
    const [claimed] = await db.update(schema.whatsappOutboundMessages).set({ status: "processing", attempts: row.attempts + 1, updatedAt: new Date() }).where(and(eq(schema.whatsappOutboundMessages.id, row.id), or(eq(schema.whatsappOutboundMessages.status, "queued"), eq(schema.whatsappOutboundMessages.status, "pending")))).returning({ id: schema.whatsappOutboundMessages.id });
    if (!claimed) return;
    try {
      // The eve-of-shift reminder that is still queued when the plantão day arrives would say "amanhã" on the day itself.
      if (row.purpose === "dutyShiftReminder" && isDutyShiftReminderStale(row.variables, new Date())) {
        await db.update(schema.whatsappOutboundMessages).set({
          status: "cancelled",
          providerErrorCode: "DUTY_SHIFT_REMINDER_STALE",
          providerErrorMessage: "O dia do plantão chegou antes do envio; o lembrete da véspera foi descartado.",
          updatedAt: new Date(),
        }).where(eq(schema.whatsappOutboundMessages.id, row.id));
        return;
      }
      // A notice routed to the company number (WhatsApp da diretoria) keeps
      // its WAHA route; every other non-Meta row is legacy and migrates.
      const viaTenantChannel = row.deliveryRoute === "waha_direct" && Boolean(row.wahaNumberId) && Boolean(row.renderedBody);
      // Rows queued before "Meta" became Meta only may still carry the company number as fallback.
      const companyFallback = row.deliveryRoute === "meta_then_waha" && Boolean(row.wahaNumberId) && Boolean(row.noticeKey);
      // The shift reminder only leaves through the company number. Without it (e.g. the number was deleted and
      // wahaNumberId was set to null), it fails here and never migrates to Meta.
      if (row.purpose === "dutyShiftReminder" && !viaTenantChannel) {
        const failure = dutyShiftReminderWahaFailure(true);
        await db.update(schema.whatsappOutboundMessages).set({
          status: "failed",
          failedAt: new Date(),
          providerErrorCode: failure.code,
          providerErrorMessage: failure.message,
          updatedAt: new Date(),
        }).where(eq(schema.whatsappOutboundMessages.id, row.id));
        return;
      }
      // Queued before the team number was reserved (26/11/2026): it does not leave through it.
      if (row.purpose === "postSaleSurvey" && viaTenantChannel && row.wahaNumberId === await getTeamCompanyNumberId(row.tenantId)) {
        await db.update(schema.whatsappOutboundMessages).set({
          status: "skipped", failedAt: new Date(), providerErrorCode: "POST_SALE_TEAM_NUMBER_RESERVED",
          providerErrorMessage: POST_SALE_TEAM_NUMBER_MESSAGE, updatedAt: new Date(),
        }).where(and(eq(schema.whatsappOutboundMessages.id, row.id), eq(schema.whatsappOutboundMessages.tenantId, row.tenantId)));
        await syncPostSaleSurveyOutbound(row, { status: "skipped", reason: POST_SALE_TEAM_NUMBER_MESSAGE });
        return;
      }
      if (row.purpose === "postSaleSurvey" && !viaTenantChannel && row.deliveryRoute !== "meta_only") {
        await db.update(schema.whatsappOutboundMessages).set({
          status: "skipped", failedAt: new Date(), providerErrorCode: "POST_SALE_SOURCE_UNAVAILABLE",
          providerErrorMessage: "O número de origem da pesquisa está indisponível; nenhum outro canal será usado.", updatedAt: new Date(),
        }).where(and(eq(schema.whatsappOutboundMessages.id, row.id), eq(schema.whatsappOutboundMessages.tenantId, row.tenantId)));
        await syncPostSaleSurveyOutbound(row, { status: "skipped", reason: "Número de origem indisponível." });
        return;
      }
      if (!viaTenantChannel && !companyFallback && (row.deliveryRoute !== "meta_only" || row.wahaNumberId)) {
        await db.update(schema.whatsappOutboundMessages).set({
          deliveryRoute: "meta_only",
          wahaNumberId: null,
          providerErrorCode: null,
          providerErrorMessage: "Envio corporativo migrado para a API oficial Meta.",
          updatedAt: new Date(),
        }).where(and(
          eq(schema.whatsappOutboundMessages.id, row.id),
          eq(schema.whatsappOutboundMessages.tenantId, row.tenantId),
        ));
      }
      if (!await isCurrentBrokerLeadNotification(row)) {
        await db.update(schema.whatsappOutboundMessages).set({
          status: "cancelled",
          providerErrorCode: "ASSIGNMENT_SUPERSEDED",
          providerErrorMessage: "A atribuição do lead foi alterada antes do envio.",
          updatedAt: new Date(),
        }).where(eq(schema.whatsappOutboundMessages.id, row.id));
        console.info("[meta-outbox] broker_notification_cancelled", {
          outboundMessageId: row.id,
          tenantId: row.tenantId,
          purpose: row.purpose,
        });
        return;
      }
      if (!await isCurrentLeadOffer(row, now)) {
        await db.update(schema.whatsappOutboundMessages).set({
          status: "cancelled",
          providerErrorCode: "OFFER_NO_LONGER_ACTIVE",
          providerErrorMessage: "A oferta não está mais ativa; envio cancelado.",
          updatedAt: new Date(),
        }).where(and(
          eq(schema.whatsappOutboundMessages.id, row.id),
          eq(schema.whatsappOutboundMessages.tenantId, row.tenantId),
        ));
        await db.insert(schema.auditLogs).values({
          id: randomUUID(),
          userId: await resolveSystemUserId(row.tenantId),
          entidade: "whatsapp_outbound_message",
          entidadeId: row.id,
          acao: "whatsapp_offer_message_cancelled_inactive",
          createdAt: new Date(),
        });
        console.info("[meta-outbox] lead_offer_cancelled_before_send", {
          outboundMessageId: row.id,
          tenantId: row.tenantId,
          purpose: row.purpose,
        });
        return;
      }
      if (!await isCurrentColdLeadReactivation(row)) {
        await db.update(schema.whatsappOutboundMessages).set({
          status: "cancelled",
          providerErrorCode: "COLD_LEAD_REACTIVATION_NO_LONGER_ELIGIBLE",
          providerErrorMessage: "O lead não está mais elegível; reativação cancelada antes do envio.",
          updatedAt: new Date(),
        }).where(and(eq(schema.whatsappOutboundMessages.id, row.id), eq(schema.whatsappOutboundMessages.tenantId, row.tenantId)));
        await db.insert(schema.auditLogs).values({
          id: randomUUID(),
          userId: await resolveSystemUserId(row.tenantId),
          entidade: "whatsapp_outbound_message",
          entidadeId: row.id,
          acao: "cold_lead_reactivation.cancelled_not_eligible",
          createdAt: new Date(),
        });
        return;
      }
      if (!await isCurrentColdLeadAcknowledgement(row)) {
        await db.update(schema.whatsappOutboundMessages).set({
          status: "cancelled",
          providerErrorCode: "COLD_LEAD_ACK_NO_LONGER_ELIGIBLE",
          providerErrorMessage: "O lead não está mais atribuído a um corretor; aviso cancelado.",
          updatedAt: new Date(),
        }).where(and(eq(schema.whatsappOutboundMessages.id, row.id), eq(schema.whatsappOutboundMessages.tenantId, row.tenantId)));
        await db.insert(schema.auditLogs).values({
          id: randomUUID(),
          userId: await resolveSystemUserId(row.tenantId),
          entidade: "whatsapp_outbound_message",
          entidadeId: row.id,
          acao: "cold_lead_reactivation.ack_cancelled_not_assigned_to_broker",
          createdAt: new Date(),
        });
        return;
      }
      if (await deferColdLeadReactivationOutsideWindow(row, new Date())) return;

      // Delivery guard (DEC-125): business hours, spacing and limits for team notices.
      if (row.noticeKey || row.purpose === "postSaleSurvey") {
        const verdict = await guardNoticeRow(row, viaTenantChannel ? "company_number" : "meta", Boolean(outboundId));
        if (verdict === "held") return;
        if (verdict === "dropped") return;
      }

      if (viaTenantChannel) {
        const [tenantNumber] = await db.select({ relaySessionId: schema.wahaNumbers.relaySessionId, pausedUntil: schema.wahaNumbers.pausedUntil }).from(schema.wahaNumbers)
          .where(and(
            eq(schema.wahaNumbers.id, row.wahaNumberId!),
            eq(schema.wahaNumbers.tenantId, row.tenantId),
            inArray(schema.wahaNumbers.status, TENANT_CHANNEL_CONNECTED_STATUSES),
          ))
          .limit(1);
        let companyUnavailable: string | null = null;
        // An invite carries its secret link, put in only now (an invalid invite fails as on Meta).
        const body = row.purpose === "brokerInvitation" && row.renderedBody
          ? withInviteLink(row.renderedBody, inviteLinkFor((await loadInvitationToken(row)).token))
          : row.renderedBody!;
        try {
          if (!tenantNumber) {
            companyUnavailable = companyChatUnavailableMessage(null);
            throw new Error("Número da empresa desconectado.");
          }
          if (tenantNumber.pausedUntil && tenantNumber.pausedUntil > new Date()) {
            companyUnavailable = companyChatUnavailableMessage(tenantNumber.pausedUntil);
            throw new Error("Número da empresa pausado após falhas seguidas.");
          }
          const spacingKey = row.noticeKey ?? (row.purpose === "postSaleSurvey" ? "POST_SALE_SURVEY" : null);
          if (spacingKey && !await takeCompanySlot(row.wahaNumberId!, spacingKey, Boolean(outboundId))) {
            await db.update(schema.whatsappOutboundMessages).set({ status: "queued", attempts: row.attempts, nextAttemptAt: new Date(Date.now() + 5_000), holdReason: "number_spacing", updatedAt: new Date() })
              .where(eq(schema.whatsappOutboundMessages.id, row.id));
            return;
          }
          const sentByWaha = await sendWahaRelayMessage({
            idempotencyKey: row.idempotencyKey,
            sessionId: tenantNumber.relaySessionId,
            destination: row.destinationPhone.replace(/\D/g, ""),
            body,
            // Aviso crítico (confirmação de plantão, oferta de lead) sai sem o "digitando…" de até 7 s.
            humanize: !isCriticalNoticeRow(row),
          });
          await db.update(schema.whatsappOutboundMessages).set({ status: "sent", providerMessageId: sentByWaha.messageId, providerErrorCode: null, providerErrorMessage: null, holdReason: null, sentAt: new Date(), updatedAt: new Date() })
            .where(eq(schema.whatsappOutboundMessages.id, row.id));
          await recordCompanyNumberSuccess(row.wahaNumberId!).catch(() => undefined);
          await syncPostSaleSurveyOutbound(row, { status: "sent" });
          await markPresenceNotified(row);
          await markInvitationSent(row);
          sent += 1;
          return;
        } catch (wahaError) {
          await recordCompanyNumberFailure(row.wahaNumberId!).catch(() => undefined);
          if (row.purpose === "dutyShiftReminder") {
            const failure = dutyShiftReminderWahaFailure(Boolean(companyUnavailable));
            await db.update(schema.whatsappOutboundMessages).set({
              status: "failed",
              failedAt: new Date(),
              providerErrorCode: failure.code,
              providerErrorMessage: failure.message,
              updatedAt: new Date(),
            }).where(eq(schema.whatsappOutboundMessages.id, row.id));
            return;
          }
          if (row.purpose === "postSaleSurvey") {
            const unavailable = Boolean(companyUnavailable);
            const reason = unavailable ? "Número de origem indisponível." : (wahaError instanceof Error ? wahaError.message : "Falha ao enviar pelo número de origem.");
            await db.update(schema.whatsappOutboundMessages).set({
              status: unavailable ? "skipped" : "failed",
              failedAt: new Date(),
              providerErrorCode: unavailable ? "POST_SALE_SOURCE_UNAVAILABLE" : "POST_SALE_WAHA_SEND_FAILED",
              providerErrorMessage: reason.slice(0, 240),
              updatedAt: new Date(),
            }).where(and(eq(schema.whatsappOutboundMessages.id, row.id), eq(schema.whatsappOutboundMessages.tenantId, row.tenantId)));
            await syncPostSaleSurveyOutbound(row, { status: unavailable ? "skipped" : "failed", reason });
            return;
          }
          // A team member only receives through the company number (26/11/2026): wait for it, never Meta.
          if (isTeamMemberOnlyCompanyNumber(row)) {
            const retryAt = teamCompanyRetryAt(row, Boolean(companyUnavailable), new Date());
            await db.update(schema.whatsappOutboundMessages).set({
              status: retryAt ? "pending" : "failed",
              nextAttemptAt: retryAt,
              failedAt: retryAt ? null : new Date(),
              holdReason: retryAt && companyUnavailable ? "company_number_unavailable" : null,
              providerErrorCode: companyUnavailable ? "COMPANY_NUMBER_UNAVAILABLE" : "COMPANY_NUMBER_SEND_FAILED",
              providerErrorMessage: companyUnavailable ?? companyChatSendFailedMessage(wahaError instanceof Error ? wahaError.message : null),
              updatedAt: new Date(),
            }).where(eq(schema.whatsappOutboundMessages.id, row.id));
            if (retryAt) retried += 1;
            else {
              failed += 1;
              await markPresenceFailed(row);
            }
            return;
          }
          if (!row.noticeKey && row.recipientType === "user" && !(await brokerMetaWindowOpen(row.tenantId, row.destinationPhone))) {
            await db.update(schema.whatsappOutboundMessages).set({
              status: "failed",
              failedAt: new Date(),
              // Down or paused says so; a refused send keeps WAHA's own reason.
              providerErrorCode: companyUnavailable ? "COMPANY_NUMBER_UNAVAILABLE" : "COMPANY_NUMBER_SEND_FAILED",
              providerErrorMessage: companyUnavailable ?? companyChatSendFailedMessage(wahaError instanceof Error ? wahaError.message : null),
              updatedAt: new Date(),
            }).where(eq(schema.whatsappOutboundMessages.id, row.id));
            return;
          }
          // Never lose the notice: fall back to the Meta resource on the row.
          console.warn("[tenant-channel] waha_send_failed_falling_back_to_meta", {
            outboundMessageId: row.id,
            purpose: row.purpose,
            error: wahaError instanceof Error ? wahaError.message.slice(0, 160) : "unknown",
          });
          await db.update(schema.whatsappOutboundMessages).set({
            deliveryRoute: "meta_only",
            wahaNumberId: null,
            providerErrorMessage: "Número da empresa indisponível; enviado pela API oficial Meta.",
            textVariant: null,
            updatedAt: new Date(),
          }).where(eq(schema.whatsappOutboundMessages.id, row.id));
        }
      }

      if (row.purpose === "brokerInvitation" && row.recipientId) {
        const loaded = await loadInvitationToken(row);
        invitation = loaded.invitation;
        urlButtonParameter = loaded.token;
      } else if (row.purpose === "leadAssignmentConfirmed") {
        const variables = Array.isArray(row.variables) ? row.variables.filter((value): value is string => typeof value === "string") : [];
        if (variables[7]) {
          urlButtonParameter = variables[7];
        }
      } else if (row.purpose === "dutyPresenceConfirmation") {
        const variables = Array.isArray(row.variables) ? row.variables.filter((value): value is string => typeof value === "string") : [];
        if (variables[2]) urlButtonParameter = variables[2];
      }

      // Preserve the channel selected when the outbox row was created. This
      // is mandatory for the post-activation notice: it must use the same
      // corporate number that delivered the original invitation. Legacy rows
      // without a usable binding may still fall back to the tenant default.
      const channel = await resolveMetaOutboundChannel(row, row.purpose === "postSaleSurvey");
      if (!channel?.phoneNumberId || !channel.accessTokenCiphertext) {
        if (row.purpose === "postSaleSurvey") {
          await db.update(schema.whatsappOutboundMessages).set({
            status: "skipped", failedAt: new Date(), providerErrorCode: "POST_SALE_SOURCE_UNAVAILABLE",
            providerErrorMessage: "O canal Meta de origem está indisponível; nenhum outro canal será usado.", updatedAt: new Date(),
          }).where(and(eq(schema.whatsappOutboundMessages.id, row.id), eq(schema.whatsappOutboundMessages.tenantId, row.tenantId)));
          await syncPostSaleSurveyOutbound(row, { status: "skipped", reason: "Canal Meta de origem indisponível." });
          return;
        }
        throw new Error("Canal corporativo incompleto.");
      }
      if (row.channelId !== channel.id || (!companyFallback && (row.deliveryRoute !== "meta_only" || row.wahaNumberId))) {
        await db.update(schema.whatsappOutboundMessages).set({
          channelId: channel.id,
          deliveryRoute: companyFallback ? "meta_then_waha" : "meta_only",
          wahaNumberId: companyFallback ? row.wahaNumberId : null,
          updatedAt: new Date(),
        }).where(and(
          eq(schema.whatsappOutboundMessages.id, row.id),
          eq(schema.whatsappOutboundMessages.tenantId, row.tenantId),
        ));
      }
      const phoneNumberId = channel.phoneNumberId;
      const accessToken = decryptChannelSecret(channel.accessTokenCiphertext, getMetaCloudServerConfig().tokenEncryptionKey);

      // A template exists per WhatsApp Business Account. Check the primary
      // one against the sending number's WABA before calling Meta, and fill
      // exactly the named parameters that approved version declares.
      let primaryParameters: { variables: string[]; variableNames: string[] } | undefined;
      // A blank stored value would make Meta reject the send (#131008): resolve from the approved template instead.
      const hasConfiguredParameters = Array.isArray(row.providerVariables) && row.providerVariables.length > 0
        && row.providerVariables.every((value) => typeof value === "string" && value.trim() !== "");
      if (row.messageType === "template" && channel.wabaId) {
        const wabaTemplates = await db.select({ name: schema.metaWhatsAppTemplates.name, language: schema.metaWhatsAppTemplates.language, componentsJson: schema.metaWhatsAppTemplates.componentsJson })
          .from(schema.metaWhatsAppTemplates)
          .where(and(
            eq(schema.metaWhatsAppTemplates.tenantId, row.tenantId),
            eq(schema.metaWhatsAppTemplates.wabaId, channel.wabaId),
            eq(schema.metaWhatsAppTemplates.status, "APPROVED"),
            isNull(schema.metaWhatsAppTemplates.deletedAt),
          ));
        const approved = wabaTemplates.filter((template) => template.name === row.templateName);
        const synced = approved.find((template) => template.language === row.templateLanguage) ?? approved[0];
        // Only trust the local catalog once this WABA was synchronized at all.
        if (!synced && wabaTemplates.length && !row.fallbackMessageType) {
          throw outboundChannelError("TEMPLATE_NOT_IN_WABA", `O modelo "${row.templateName}" não está aprovado no número que envia. Vincule um modelo aprovado desse número em Qualificação → Políticas de mensagem.`);
        }
        if (synced && !hasConfiguredParameters) {
          const resolved = resolveNamedTemplateBodyParameters({ purpose: row.purpose, rawVariables: stringList(row.variables), componentsJson: synced.componentsJson });
          if (resolved && !resolved.ok) {
            throw outboundChannelError("TEMPLATE_PARAMETERS_UNAVAILABLE", `O modelo "${row.templateName}" pede ${resolved.missing.map((name) => `{{${name}}}`).join(", ")}, que o CRM não preenche para este aviso.`);
          }
          if (resolved?.ok) primaryParameters = { variables: resolved.variables, variableNames: resolved.variableNames };
        }
      }

      const rawVariables = Array.isArray(row.variables)
        ? row.variables.filter((value): value is string => typeof value === "string")
        : [];
      const defaultTemplateVariables = splitMetaWhatsAppTemplateVariables(row.purpose, rawVariables);
      urlButtonParameter ??= defaultTemplateVariables.urlButtonParameter;
      const stringArray = (value: unknown) => Array.isArray(value)
        ? value.filter((item): item is string => typeof item === "string")
        : [];
      const sendTemplateResource = async (resource: {
        name: string;
        language: string;
        providerVariables?: unknown;
        variableNames?: unknown;
        declared?: { variables: string[]; variableNames: string[] };
      }) => {
        const configuredVariables = stringArray(resource.providerVariables);
        const variables = resource.declared?.variables ?? (configuredVariables.length > 0 ? configuredVariables : defaultTemplateVariables.bodyVariables);
        const configuredNames = stringArray(resource.variableNames);
        const variableNames = resource.declared?.variableNames ?? (configuredNames.length > 0 ? configuredNames : getMetaWhatsAppTemplateVariableNames(row.purpose));
        try {
          return await sendMetaCloudTemplate({
            phoneNumberId, accessToken, to: row.destinationPhone,
            templateName: resource.name, languageCode: resource.language,
            variables, variableNames, urlButtonParameter,
          });
        } catch (templateError) {
          if (variableNames) {
            try {
              return await sendMetaCloudTemplate({
                phoneNumberId, accessToken, to: row.destinationPhone,
                templateName: resource.name, languageCode: resource.language,
                variables, variableNames: undefined, urlButtonParameter,
              });
            } catch {
              // Some migrated templates use positional parameters instead of named parameters.
            }
          }
          const isLanguageError = templateError instanceof MetaCloudApiError
            && (templateError.code === 100
              || templateError.message.toLowerCase().includes("language")
              || templateError.message.toLowerCase().includes("does not exist"));
          if (!isLanguageError) throw templateError;
          const fallbackLangs = resource.language.startsWith("pt") ? ["en", "en_US"] : ["pt_BR"];
          for (const languageCode of fallbackLangs) {
            try {
              return await sendMetaCloudTemplate({
                phoneNumberId, accessToken, to: row.destinationPhone,
                templateName: resource.name, languageCode,
                variables, variableNames, urlButtonParameter,
              });
            } catch {
              // The next language is attempted only before a provider accepts the message.
            }
          }
          throw templateError;
        }
      };

      const coldReactivationMessage = row.idempotencyKey.startsWith("cold-lead-reactivation:") || row.idempotencyKey.startsWith(COLD_LEAD_REQUALIFICATION_OUTBOUND_PREFIX);
      const coldAcknowledgementMessage = row.idempotencyKey.startsWith("cold-lead-reactivation-ack:");
      if ((coldReactivationMessage && !await isCurrentColdLeadReactivation(row))
        || (coldAcknowledgementMessage && !await isCurrentColdLeadAcknowledgement(row))) {
        const now = new Date();
        await db.update(schema.whatsappOutboundMessages).set({
          status: "cancelled",
          providerErrorCode: "COLD_LEAD_NO_LONGER_ELIGIBLE",
          providerErrorMessage: "O estado do lead mudou antes do envio; mensagem cancelada.",
          updatedAt: now,
        }).where(and(
          eq(schema.whatsappOutboundMessages.id, row.id),
          eq(schema.whatsappOutboundMessages.tenantId, row.tenantId),
        ));
        await db.insert(schema.auditLogs).values({
          id: randomUUID(),
          userId: await resolveSystemUserId(row.tenantId),
          entidade: "whatsapp_outbound_message",
          entidadeId: row.id,
          acao: coldReactivationMessage
            ? "cold_lead_reactivation.cancelled_not_eligible_before_provider"
            : "cold_lead_reactivation.ack_cancelled_before_provider",
          createdAt: now,
        });
        return;
      }

      let metaResponse: { messages?: Array<{ id: string }> };
      try {
        if (row.messageType === "text") {
          const bodyText = row.renderedBody ?? rawVariables[0] ?? "";
          metaResponse = await sendMetaCloudText({ phoneNumberId, accessToken, to: row.destinationPhone, body: bodyText });
        } else {
          metaResponse = await sendTemplateResource({
            name: row.templateName,
            language: row.templateLanguage,
            providerVariables: row.providerVariables,
            variableNames: row.templateVariableNames,
            declared: primaryParameters,
          });
        }
      } catch (primaryError) {
        let fallbackResponse: { messages?: Array<{ id: string }> } | null = null;
        try {
          if (row.fallbackMessageType === "template" && row.fallbackTemplateName) {
            fallbackResponse = await sendTemplateResource({
              name: row.fallbackTemplateName,
              language: row.fallbackTemplateLanguage ?? "pt_BR",
              providerVariables: row.fallbackProviderVariables,
              variableNames: row.fallbackTemplateVariableNames,
            });
          } else if (row.fallbackMessageType === "text" && row.fallbackRenderedBody) {
            const serviceWindowOpen = await isCustomerServiceWindowOpen({
              tenantId: row.tenantId,
              recipientType: row.recipientType as "lead" | "client" | "user",
              recipientId: row.recipientId ?? undefined,
              destinationPhone: row.destinationPhone,
            });
            if (serviceWindowOpen) {
              fallbackResponse = await sendMetaCloudText({
                phoneNumberId, accessToken, to: row.destinationPhone, body: row.fallbackRenderedBody,
              });
            }
          }
        } catch {
          // Preserve the original provider error for retry classification and diagnostics.
        }
        if (!fallbackResponse) throw primaryError;
        metaResponse = fallbackResponse;
      }

      const providerMessageId = metaResponse.messages?.[0]?.id || "wamid_sent";
      await db.update(schema.whatsappOutboundMessages).set({ status: "sent", providerMessageId, providerErrorCode: null, providerErrorMessage: null, sentAt: new Date(), updatedAt: new Date() }).where(eq(schema.whatsappOutboundMessages.id, row.id));
      await syncPostSaleSurveyOutbound(row, { status: "sent" });
      if (row.purpose === "dutyPresenceConfirmation" && Array.isArray(row.variables) && typeof row.variables[2] === "string") {
        await db.update(schema.dutyPresenceConfirmations).set({ notificationStatus: "sent", notificationErrorCode: null, updatedAt: new Date() }).where(and(
          eq(schema.dutyPresenceConfirmations.id, row.variables[2]),
          eq(schema.dutyPresenceConfirmations.tenantId, row.tenantId),
        ));
      }
      // DEC-049: bind the provider wamid to the offer so a broker's button
      // reply can be resolved even when Meta omits `context.id`.
      if (row.purpose === "newLeadAssignment") {
        await db.update(schema.leadOffers).set({ whatsappMessageId: providerMessageId, updatedAt: new Date() }).where(and(
          eq(schema.leadOffers.outboundMessageId, row.id),
          eq(schema.leadOffers.tenantId, row.tenantId),
          isNull(schema.leadOffers.whatsappMessageId),
        ));
      }
      if (invitation && row.recipientId) {
        await db.update(schema.brokerInvitations).set({ deliveryStatus: "sent", deliveryAttempts: row.attempts + 1, deliveryError: null }).where(and(
          eq(schema.brokerInvitations.id, row.recipientId),
          eq(schema.brokerInvitations.tenantId, row.tenantId),
        ));
      }
      sent += 1;
    } catch (error) {
      const code = error instanceof MetaCloudApiError
        ? String(error.code ?? error.status)
        : typeof error === "object" && error !== null && "code" in error
          ? String((error as { code?: unknown }).code ?? "META_OUTBOUND_FAILED")
          : "META_OUTBOUND_FAILED";
      // Meta could not send a team notice (template missing, number without the
      // template, provider error): the company number carries it right away.
      if (code !== "META_SOURCE_CHANNEL_UNAVAILABLE" && row.deliveryRoute === "meta_then_waha" && row.wahaNumberId && row.noticeKey && await sendNoticeByCompanyNumber(row, error, Boolean(outboundId))) {
        sent += 1;
        return;
      }
      const message = error instanceof Error ? error.message : "Falha no envio via Meta Cloud API.";
      const terminalInvitationFailure = row.purpose === "brokerInvitation" && terminalBrokerInvitationErrorCodes.has(code);
      const terminalTemplateFailure = terminalTemplateErrorCodes.has(code);
      const terminalRoutingFailure = terminalRoutingErrorCodes.has(code);

      const nextAttemptAt = !terminalInvitationFailure && !terminalTemplateFailure && !terminalRoutingFailure && row.attempts < 3
        ? new Date(Date.now() + Math.pow(2, row.attempts) * 60 * 1000)
        : null;
      const finalStatus: WhatsAppOutboundStatus = nextAttemptAt ? "pending" : "failed";
      await db.update(schema.whatsappOutboundMessages).set({ status: finalStatus, deliveryRoute: "meta_only", wahaNumberId: null, providerErrorCode: code, providerErrorMessage: message, nextAttemptAt, failedAt: nextAttemptAt ? null : new Date(), updatedAt: new Date() }).where(eq(schema.whatsappOutboundMessages.id, row.id));
      if (!nextAttemptAt) {
        await syncPostSaleSurveyOutbound(row, {
          status: terminalTemplateFailure || terminalRoutingFailure ? "skipped" : "failed",
          reason: message,
        });
      }
      if (!nextAttemptAt && row.purpose === "dutyPresenceConfirmation" && Array.isArray(row.variables) && typeof row.variables[2] === "string") {
        await db.update(schema.dutyPresenceConfirmations).set({ notificationStatus: "error", notificationErrorCode: "TEMPLATE_DELIVERY_FAILED", updatedAt: new Date() }).where(and(
          eq(schema.dutyPresenceConfirmations.id, row.variables[2]),
          eq(schema.dutyPresenceConfirmations.tenantId, row.tenantId),
        ));
      }
      if (row.purpose === "brokerInvitation" && row.recipientId) {
        const failureUpdate = getInvitationDeliveryFailureUpdate({ shouldRetry: Boolean(nextAttemptAt), attempts: row.attempts + 1 });
        await db.update(schema.brokerInvitations).set({
          ...failureUpdate,
          deliveryError: terminalInvitationFailure ? message.slice(0, 240) : failureUpdate.deliveryError,
        }).where(and(
          eq(schema.brokerInvitations.id, row.recipientId),
          eq(schema.brokerInvitations.tenantId, row.tenantId),
        ));
      }
      if (nextAttemptAt) retried += 1; else failed += 1;
    }
  };

  const brokerLeadRows = rows.filter((row) => row.purpose === "brokerLeadNotification");
  const otherRows = rows.filter((row) => row.purpose !== "brokerLeadNotification");
  await runWithConcurrency(otherRows, 3, processRow);
  for (const row of brokerLeadRows) await processRow(row);
  return { processed: rows.length, sent, failed, retried };
}

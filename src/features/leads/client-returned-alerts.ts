import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, notInArray, sql } from "drizzle-orm";

import { isHumanReply } from "@/features/customer-waiting/domain";

import { enqueueMetaTemplateMessage } from "@/features/communication-channels/outbound-service";
import { isResponseGuardEnabled } from "@/features/customer-waiting/sweep";
import { isNotificationCapabilityEnabled } from "@/features/notifications/queries";
import { getUserNotificationPreferences } from "@/features/notifications/preferences";
import { shouldDeliverNotification } from "@/features/notifications/preferences-core";
import { publishNotification } from "@/features/notifications/send-push-helper";
import { getDatabase, schema } from "@/shared/db";
import { getRemindersSince } from "@/features/notifications/reminder-guard";
import {
  assignedDayLabel,
  CLIENT_RETURNED_AFTER_HOURS,
  CLIENT_RETURNED_AUDIT_ACTION,
  CLIENT_RETURNED_LOOKBACK_MINUTES,
  CLIENT_RETURNED_WHATSAPP_PAUSED,
  INBOUND_DIRECTIONS,
  isOfficialNumberInbound,
  shouldNotifyClientReturned,
} from "./client-returned-core";

export type ClientReturnedResult = { checked: number; notified: number; failed: number };

/**
 * Tells the broker when a lead distributed to them more than 24 h ago writes again on the company's
 * official number, never on the broker's own WhatsApp (29/10): a
 * WhatsApp notice ("Cliente voltou a chamar", channel chosen in Avisos da equipe) plus the in-app
 * notice. Once per lead, ever. Runs in the reminders job; never throws.
 */
export async function runClientReturnedAlerts(now = new Date(), options: { since?: Date } = {}): Promise<ClientReturnedResult> {
  const result: ClientReturnedResult = { checked: 0, notified: 0, failed: 0 };
  try {
    if (!(await isNotificationCapabilityEnabled("lead_client_returned"))) return result;
    const db = getDatabase();
    // 30/11: nem antes da marca "desde" da tarefa de lembretes (sem acumulado antigo).
    const jobSince = options.since ?? await getRemindersSince(now);
    const since = new Date(Math.max(jobSince.getTime(), now.getTime() - CLIENT_RETURNED_LOOKBACK_MINUTES * 60_000));
    const rows = await db
      .select({
        tenantId: schema.whatsappMessages.tenantId,
        leadId: schema.leads.id,
        leadName: schema.leads.nome,
        brokerId: schema.leads.corretorId,
        assignedAt: schema.leads.assignedAt,
        messageAt: schema.whatsappMessages.sentAt,
        provider: schema.whatsappMessages.provider,
        channelId: schema.communicationChannels.id,
        channelProvider: schema.communicationChannels.provider,
        channelType: schema.communicationChannels.channelType,
        channelOwnerUserId: schema.communicationChannels.ownerUserId,
        whatsappConnectionId: schema.whatsappMessages.whatsappConnectionId,
      })
      .from(schema.whatsappMessages)
      .innerJoin(schema.leads, and(eq(schema.leads.id, schema.whatsappMessages.leadId), eq(schema.leads.tenantId, schema.whatsappMessages.tenantId)))
      // Only the company's official number (29/10): the client writing on the broker's own WhatsApp
      // is already in front of the broker.
      .innerJoin(schema.communicationChannels, and(eq(schema.communicationChannels.id, schema.whatsappMessages.communicationChannelId), eq(schema.communicationChannels.tenantId, schema.whatsappMessages.tenantId)))
      .where(and(
        eq(schema.whatsappMessages.provider, "meta_cloud"),
        eq(schema.communicationChannels.provider, "meta_cloud"),
        eq(schema.communicationChannels.channelType, "shared"),
        isNull(schema.communicationChannels.ownerUserId),
        isNull(schema.whatsappMessages.whatsappConnectionId),
        gte(schema.whatsappMessages.sentAt, since),
        inArray(schema.whatsappMessages.direction, [...INBOUND_DIRECTIONS]),
        isNotNull(schema.leads.corretorId),
        isNotNull(schema.leads.assignedAt),
        isNull(schema.leads.deletedAt),
      ))
      .orderBy(desc(schema.whatsappMessages.sentAt))
      .limit(300);
    // The newest official-number message of each lead (re-checked here on top of the query).
    const byLead = new Map<string, (typeof rows)[number]>();
    for (const row of rows) if (row.messageAt && isOfficialNumberInbound(row) && !byLead.has(row.leadId)) byLead.set(row.leadId, row);
    // Conversa em andamento não é "voltou a chamar" (02/12/2026): a última mensagem antes desta rajada do cliente,
    // em qualquer direção (o corretor, a IA ou o próprio cliente fora da janela lida), precisa ter 24 h ou mais.
    const candidateIds = [...byLead.keys()];
    const previousByLead = new Map(candidateIds.length ? (await db
      .select({ leadId: schema.whatsappMessages.leadId, at: sql<Date | string | null>`max(${schema.whatsappMessages.sentAt})` })
      .from(schema.whatsappMessages)
      .where(and(
        inArray(schema.whatsappMessages.leadId, candidateIds),
        lte(schema.whatsappMessages.sentAt, now),
        sql`not (${schema.whatsappMessages.direction} in ('incoming', 'inbound') and ${schema.whatsappMessages.sentAt} >= ${since})`,
      ))
      .groupBy(schema.whatsappMessages.leadId)).map((row) => [row.leadId, row.at ? new Date(row.at) : null] as const) : []);
    const leads = [...byLead.values()].filter((row) => shouldNotifyClientReturned({ ...row, messageAt: row.messageAt!, alreadyNotified: false, previousMessageAt: previousByLead.get(row.leadId) ?? null }));
    result.checked = leads.length;
    if (!leads.length) return result;

    const notified = new Set((await db
      .select({ leadId: schema.auditLogs.entidadeId })
      .from(schema.auditLogs)
      .where(and(eq(schema.auditLogs.entidade, "lead"), inArray(schema.auditLogs.entidadeId, leads.map((row) => row.leadId)), eq(schema.auditLogs.acao, CLIENT_RETURNED_AUDIT_ACTION))))
      .map((row) => row.leadId));

    // "Ninguém fica sem resposta" (27/11): com o vigia novo ligado na empresa, o aviso de 15 min dele substitui este.
    const guardByTenant = new Map<string, boolean>();
    for (const row of leads) {
      if (notified.has(row.leadId) || !row.brokerId || !row.assignedAt) continue;
      if (!guardByTenant.has(row.tenantId)) guardByTenant.set(row.tenantId, await isResponseGuardEnabled(row.tenantId).catch(() => true));
      if (guardByTenant.get(row.tenantId)) continue;
      // 02/12/2026: o cliente respondendo uma pessoa da equipe (mesmo dias depois) não "voltou a chamar".
      const [previous] = await db
        .select({ direction: schema.whatsappMessages.direction, senderRole: schema.whatsappMessages.senderRole, body: schema.whatsappMessages.body, mediaKind: schema.whatsappMessages.mediaKind, sentAt: schema.whatsappMessages.sentAt })
        .from(schema.whatsappMessages)
        .where(and(
          eq(schema.whatsappMessages.tenantId, row.tenantId),
          eq(schema.whatsappMessages.leadId, row.leadId),
          lt(schema.whatsappMessages.sentAt, row.messageAt!),
          notInArray(schema.whatsappMessages.direction, [...INBOUND_DIRECTIONS]),
        ))
        .orderBy(desc(schema.whatsappMessages.sentAt))
        .limit(1);
      if (previous && isHumanReply(previous)) continue;
      try {
        // Marked first: a failure later never makes the same lead notify twice.
        await db.insert(schema.auditLogs).values({ id: randomUUID(), userId: row.brokerId, entidade: "lead", entidadeId: row.leadId, acao: CLIENT_RETURNED_AUDIT_ACTION, createdAt: now });
        const [broker] = await db
          .select({ name: schema.user.name, phone: schema.brokerProfiles.phone })
          .from(schema.user)
          .leftJoin(schema.brokerProfiles, and(eq(schema.brokerProfiles.userId, schema.user.id), eq(schema.brokerProfiles.tenantId, row.tenantId)))
          .where(eq(schema.user.id, row.brokerId))
          .limit(1);
        const brokerName = broker?.name?.trim().split(/\s+/)[0] || "Corretor(a)";
        const leadName = row.leadName?.trim() || "Seu cliente";
        const since = assignedDayLabel(row.assignedAt);
        const key = `client-returned:${row.leadId}`;
        const wantsWhatsApp = shouldDeliverNotification(await getUserNotificationPreferences(row.brokerId), "lead_client_returned", "whatsapp");
        await Promise.allSettled([
          broker?.phone && wantsWhatsApp && !CLIENT_RETURNED_WHATSAPP_PAUSED
            ? enqueueMetaTemplateMessage({
              tenantId: row.tenantId,
              recipientType: "user",
              recipientId: row.brokerId,
              destinationPhone: broker.phone,
              purpose: "leadClientReturned",
              variables: [brokerName, leadName, since, row.leadId],
              requestedBy: null,
              idempotencyKey: key,
            })
            : Promise.resolve(null),
          publishNotification({
            capability: "lead_client_returned",
            tenantId: row.tenantId,
            recipientUserId: row.brokerId,
            leadId: row.leadId,
            type: "lead_client_returned",
            title: `${leadName} voltou a chamar`,
            message: `${leadName} mandou mensagem agora. O lead está com você desde ${since}: responda enquanto o interesse está quente.`,
            pushTitle: "Cliente voltou a chamar",
            pushBody: `${leadName} mandou mensagem agora. Responda logo.`,
            url: `/leads/${row.leadId}`,
            tag: `lead-${row.leadId}`,
            idempotencyKey: key,
          }),
        ]).then((settled) => settled.forEach((item) => {
          if (item.status === "rejected") console.warn("[client-returned] notice_failed", { leadId: row.leadId, error: item.reason instanceof Error ? item.reason.message.slice(0, 200) : "unknown" });
        }));
        result.notified += 1;
      } catch (error) {
        result.failed += 1;
        console.error("[client-returned] lead_failed", { leadId: row.leadId, error: error instanceof Error ? error.message.slice(0, 200) : "unknown" });
      }
    }
  } catch (error) {
    console.error("[client-returned] sweep_failed", { error: error instanceof Error ? error.message.slice(0, 200) : "unknown", afterHours: CLIENT_RETURNED_AFTER_HOURS });
  }
  return result;
}

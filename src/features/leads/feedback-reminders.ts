import "server-only";

import { and, count, eq, gte, inArray, isNotNull, lt } from "drizzle-orm";
import { getDatabase, schema } from "@/shared/db";
import { isNotificationCapabilityEnabled } from "@/features/notifications/queries";
import { publishNotification } from "@/features/notifications/send-push-helper";
import { enqueueMetaTemplateMessage } from "@/features/communication-channels/outbound-service";
import { resolveSystemUserId } from "@/shared/tenant/system-user";
import {
  applyCap,
  escalationSummaryKey,
  oldestBornAt,
  planFeedbackNotices,
  REMINDER_CAPS,
  REMINDER_MAX_AGE_HOURS,
  type FeedbackHistory,
  type FeedbackLead,
} from "@/features/notifications/reminder-guard-core";
import { getRemindersSince, isFeedbackWhatsAppEnabled } from "@/features/notifications/reminder-guard";

const activeStatuses = ["in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply"] as const;
const MAX_DAILY_FEEDBACK_REMINDERS = 2;

export type FeedbackReminderResult = {
  /** Lembretes enviados nesta rodada (sino + push). */
  reminders: number;
  tenants: number;
  skipped: number;
  /** Escaladas novas nesta rodada (cada lead escala uma vez por etapa). */
  escalated: number;
  /** Já tinham saído (mesma chave ou dentro do intervalo). */
  alreadySent: number;
  /** Motivo antes da marca "desde" ou mais velho que a idade máxima. */
  tooOld: number;
  /** Passaram do teto da rodada e esperam a próxima. */
  deferred: number;
  /** Mensagens de WhatsApp enfileiradas (só com a chave da empresa ligada). */
  whatsapp: number;
};

/**
 * Lembretes de feedback dos leads parados (sino + push; WhatsApp só com a chave da empresa).
 *
 * 30/11/2026: a tarefa nunca tinha rodado em produção e, quando ligou, mandou o acumulado de um mês e repetiu as
 * escaladas a cada 5 minutos. Agora: nada antes da marca "desde" nem mais velho que a idade máxima, um lembrete
 * por intervalo com chave idempotente, escalada uma vez por lead e etapa, e teto por rodada.
 */
export async function createLeadFeedbackReminders(tenantId?: string, options: { now?: Date; since?: Date } = {}): Promise<FeedbackReminderResult> {
  const empty: FeedbackReminderResult = { reminders: 0, tenants: 0, skipped: 0, escalated: 0, alreadySent: 0, tooOld: 0, deferred: 0, whatsapp: 0 };
  if (!(await isNotificationCapabilityEnabled("lead_feedback_reminder"))) return empty;

  const db = getDatabase();
  const now = options.now ?? new Date();
  const since = options.since ?? await getRemindersSince(now);

  const tenants = await db
    .select({
      id: schema.tenants.id,
      reminderIntervalMinutes: schema.tenants.feedbackReminderIntervalMinutes,
      maxAttempts: schema.tenants.feedbackReminderMaxAttempts,
      pushEnabled: schema.tenants.feedbackPushEnabled,
      toastEnabled: schema.tenants.feedbackToastEnabled,
      slaFirstContactMinutes: schema.tenants.slaFirstContactMinutes,
    })
    .from(schema.tenants)
    .where(tenantId ? eq(schema.tenants.id, tenantId) : eq(schema.tenants.status, "active"));

  const result: FeedbackReminderResult = { ...empty, tenants: tenants.length };

  for (const tenant of tenants) {
    if (!tenant.toastEnabled && !tenant.pushEnabled) {
      result.skipped += 1;
      continue;
    }

    const intervalMinutes = Math.max(Number.parseInt(tenant.reminderIntervalMinutes, 10) || 30, 1);
    const maxAttempts = Math.max(tenant.maxAttempts || 5, 1);
    const slaFirstContactMinutes = Math.max(Number.parseInt(tenant.slaFirstContactMinutes, 10) || 15, 1);
    // Lead entregue sem primeiro contato: intervalo menor, para o aviso sair ANTES do SLA redistribuir.
    const firstContactIntervalMinutes = Math.max(1, Math.floor(slaFirstContactMinutes / 2));
    const settings = { intervalMinutes, maxAttempts, firstContactIntervalMinutes, firstContactMaxAttempts: 2, slaFirstContactMinutes };

    // Só motivos recentes: a consulta já corta o acumulado antigo (marca "desde" e idade máxima).
    const activeFloor = new Date(oldestBornAt(since, now, REMINDER_MAX_AGE_HOURS.feedback).getTime() - intervalMinutes * 60_000);
    const firstContactFloor = new Date(oldestBornAt(since, now, REMINDER_MAX_AGE_HOURS.firstContact).getTime() - firstContactIntervalMinutes * 60_000);

    const activeLeads = await db
      .select({ id: schema.leads.id, nome: schema.leads.nome, corretorId: schema.leads.corretorId, status: schema.leads.status, startedAt: schema.leads.stageEnteredAt })
      .from(schema.leads)
      .where(and(
        eq(schema.leads.tenantId, tenant.id),
        inArray(schema.leads.status, [...activeStatuses]),
        isNotNull(schema.leads.corretorId),
        lt(schema.leads.stageEnteredAt, new Date(now.getTime() - intervalMinutes * 60_000)),
        gte(schema.leads.stageEnteredAt, activeFloor),
      ));

    const firstContactLeads = await db
      .select({ id: schema.leads.id, nome: schema.leads.nome, corretorId: schema.leads.corretorId, status: schema.leads.status, startedAt: schema.leads.assignedAt })
      .from(schema.leads)
      .where(and(
        eq(schema.leads.tenantId, tenant.id),
        eq(schema.leads.status, "distributed"),
        isNotNull(schema.leads.corretorId),
        isNotNull(schema.leads.assignedAt),
        lt(schema.leads.assignedAt, new Date(now.getTime() - firstContactIntervalMinutes * 60_000)),
        gte(schema.leads.assignedAt, firstContactFloor),
      ));

    const leads: FeedbackLead[] = [...activeLeads, ...firstContactLeads]
      .filter((lead): lead is typeof lead & { corretorId: string; startedAt: Date } => Boolean(lead.corretorId && lead.startedAt))
      .map((lead) => ({ id: lead.id, nome: lead.nome, corretorId: lead.corretorId, status: lead.status, startedAt: lead.startedAt }));
    if (!leads.length) continue;

    // Histórico de lembretes por lead e corretor, desde o começo do motivo (nova etapa zera a contagem).
    const oldestStart = new Date(Math.min(...leads.map((lead) => lead.startedAt.getTime())));
    const sentRows = await db
      .select({ leadId: schema.notifications.leadId, recipientUserId: schema.notifications.recipientUserId, createdAt: schema.notifications.createdAt, key: schema.notifications.idempotencyKey })
      .from(schema.notifications)
      .where(and(
        eq(schema.notifications.type, "lead_feedback_reminder"),
        eq(schema.notifications.tenantId, tenant.id),
        inArray(schema.notifications.leadId, leads.map((lead) => lead.id)),
        gte(schema.notifications.createdAt, oldestStart),
      ));
    const startedByLead = new Map(leads.map((lead) => [`${lead.id}:${lead.corretorId}`, lead.startedAt]));
    const history = new Map<string, FeedbackHistory>();
    const existingKeys = new Set<string>();
    for (const row of sentRows) {
      if (row.key) existingKeys.add(row.key);
      const key = `${row.leadId}:${row.recipientUserId}`;
      const started = startedByLead.get(key);
      if (!started || !row.createdAt || row.createdAt < started) continue;
      const current = history.get(key) ?? { count: 0, lastSentAt: null };
      history.set(key, {
        count: current.count + 1,
        lastSentAt: !current.lastSentAt || row.createdAt > current.lastSentAt ? row.createdAt : current.lastSentAt,
      });
    }

    const plan = planFeedbackNotices({ leads, history, existingKeys, settings, since, now });
    result.alreadySent += plan.counts.alreadySent;
    result.tooOld += plan.counts.tooOld;

    // No máximo 2 lembretes de feedback (pós-contato) por corretor por dia, como antes.
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const dailyRows = await db.select({ recipientUserId: schema.notifications.recipientUserId, count: count(schema.notifications.id) })
      .from(schema.notifications)
      .where(and(
        eq(schema.notifications.type, "lead_feedback_reminder"),
        eq(schema.notifications.tenantId, tenant.id),
        gte(schema.notifications.createdAt, dayStart),
        inArray(schema.notifications.recipientUserId, [...new Set(leads.map((lead) => lead.corretorId))]),
      ))
      .groupBy(schema.notifications.recipientUserId);
    const dailyCounts = new Map(dailyRows.map((row) => [row.recipientUserId, Number(row.count)]));
    const allowed = plan.notices.filter((notice) => {
      if (notice.kind !== "feedback") return true;
      const sent = dailyCounts.get(notice.recipientUserId) ?? 0;
      if (sent >= MAX_DAILY_FEEDBACK_REMINDERS) return false;
      dailyCounts.set(notice.recipientUserId, sent + 1);
      return true;
    });

    const capped = applyCap(allowed, REMINDER_CAPS.notificationsPerTenant);
    result.deferred += capped.deferred;
    const leadById = new Map(leads.map((lead) => [lead.id, lead]));

    const delivered = await Promise.all(capped.now.map(async (notice) => {
      const ok = await publishNotification({
        capability: "lead_feedback_reminder",
        tenantId: tenant.id,
        recipientUserId: notice.recipientUserId,
        leadId: notice.leadId,
        type: "lead_feedback_reminder",
        title: notice.title,
        message: notice.message,
        pushBody: notice.message,
        url: `/leads/${notice.leadId}`,
        tag: `feedback-${notice.leadId}`,
        idempotencyKey: notice.idempotencyKey,
      }).catch(() => false);
      return ok ? notice : null;
    }));
    const sent = delivered.filter((notice): notice is NonNullable<typeof notice> => Boolean(notice));
    result.reminders += sent.length;
    const newEscalations = sent.filter((notice) => notice.kind === "feedback_urgent" || notice.kind === "first_contact_urgent").length;
    result.escalated += newEscalations;

    // WhatsApp do lembrete de feedback: desligado por padrão (lembrete interno vai por sino e push).
    const feedbackForWhatsApp = sent.filter((notice) => notice.kind === "feedback");
    if (feedbackForWhatsApp.length && await isFeedbackWhatsAppEnabled(tenant.id)) {
      const whatsappCap = applyCap(feedbackForWhatsApp, REMINDER_CAPS.whatsappPerTenant);
      result.deferred += whatsappCap.deferred;
      const brokerIds = [...new Set(whatsappCap.now.map((notice) => notice.recipientUserId))];
      const brokers = await db.select({ userId: schema.user.id, name: schema.user.name, phone: schema.brokerProfiles.phone })
        .from(schema.tenantMemberships)
        .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
        .leftJoin(schema.brokerProfiles, and(eq(schema.brokerProfiles.userId, schema.user.id), eq(schema.brokerProfiles.tenantId, tenant.id)))
        .where(and(eq(schema.tenantMemberships.tenantId, tenant.id), eq(schema.tenantMemberships.status, "active"), inArray(schema.tenantMemberships.userId, brokerIds)));
      const brokerMap = new Map(brokers.map((broker) => [broker.userId, broker]));
      const requestedBy = await resolveSystemUserId(tenant.id);
      const queued = await Promise.allSettled(whatsappCap.now.map(async (notice) => {
        const broker = brokerMap.get(notice.recipientUserId);
        const lead = leadById.get(notice.leadId);
        const phone = broker?.phone?.trim();
        if (!broker || !lead || !phone) return false;
        await enqueueMetaTemplateMessage({
          tenantId: tenant.id,
          recipientType: "user",
          recipientId: broker.userId,
          destinationPhone: phone,
          purpose: "leadFeedbackReminder",
          variables: [broker.name?.trim() || "Corretor(a)", lead.nome],
          requestedBy,
          idempotencyKey: `${notice.idempotencyKey}:whatsapp`,
        });
        return true;
      }));
      result.whatsapp += queued.filter((item) => item.status === "fulfilled" && item.value).length;
    }

    // Resumo à direção: só com escalada nova, no máximo um por hora.
    if (newEscalations > 0) {
      const directors = await db
        .select({ userId: schema.tenantMemberships.userId })
        .from(schema.tenantMemberships)
        .where(and(
          eq(schema.tenantMemberships.tenantId, tenant.id),
          eq(schema.tenantMemberships.status, "active"),
          // Contagem da empresa toda: só o diretor (o gestor só vê a própria unidade desde 10/11).
          eq(schema.tenantMemberships.role, "director"),
        ))
        .groupBy(schema.tenantMemberships.userId)
        .limit(5);
      await Promise.allSettled(directors.map((director) => publishNotification({
        capability: "lead_feedback_reminder",
        tenantId: tenant.id,
        recipientUserId: director.userId,
        type: "lead_feedback_reminder",
        title: "Corretor não registrou feedback",
        message: `${newEscalations} lead(s) com feedback pendente acima do limite de tentativas. Verifique a operação.`,
        pushBody: `${newEscalations} lead(s) precisam de atenção — feedback pendente há mais de ${maxAttempts} períodos.`,
        url: "/minha-fila",
        tag: "feedback-escalated",
        idempotencyKey: escalationSummaryKey(tenant.id, director.userId, now),
      }).catch(() => false)));
    }
  }

  return result;
}

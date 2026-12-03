import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";

import { getSystemSetting, setSystemSetting } from "@/features/system-settings/queries";
import { overlayIfEnabled } from "@/features/ai-agents/hot";
import { publishNotification } from "@/features/notifications/send-push-helper";
import { buildDeclinedLeadReleaseUpdate } from "@/features/leads/decline-policy";
import { visibleToManagement } from "@/features/supervisor-workspace/lead-import/team-list-sql";
import { getDatabase, schema } from "@/shared/db";
import { resolveSystemUserId } from "@/shared/tenant/system-user";
import { isWithinBusinessHours } from "@/shared/time/business-hours";

import { customerWaitingPolicyFrom } from "./domain";
import {
  afterHoursMessageId,
  afterHoursReplyText,
  decideAfterHoursReply,
  decideConfirmedRedistribution,
  decideGuardRedistribution,
  finalNotice,
  RESPONSE_GUARD_FINAL_NOTICE_ACTION,
  effectiveWaiting,
  formatWaitMinutes,
  guardCycleKey,
  guardNotice,
  guardNotificationKey,
  guardTimelineNote,
  queueNoBrokerKey,
  queueNoBrokerNotice,
  RESPONSE_GUARD_AFTER_HOURS_ACTION,
  RESPONSE_GUARD_CLIENT_ASKED_ACTION,
  GUARD_LOOKBACK_DAYS,
  customerWaitingAskClientKey,
  isAskClientEnabled,
  shouldAskClientOnStage,
  RESPONSE_GUARD_DISTRIBUTION_SOURCE,
  RESPONSE_GUARD_REDISTRIBUTED_ACTION,
  RESPONSE_GUARD_STAGE_ACTION,
  STAGE_AUDIENCE,
  stageMinutes,
  stageToFire,
  type AfterHoursChannel,
  type GuardAudience,
  type GuardStage,
  type RedistributionSkip,
} from "./guard-rules";
import {
  BROKER_WHATSAPP_ACTION,
  brokerWhatsappKey,
  brokerWhatsappKind,
  brokerWhatsappSettingKey,
  brokerWhatsappSinceKey,
  isBrokerWhatsappEnabled,
  planBrokerWhatsapp,
  type BrokerWhatsappCandidate,
} from "./broker-whatsapp-rules";
import { loadCustomerWaitingLeads, type CustomerWaitingLead } from "./queries";
import { responseGuardSettingKey, type ResponseGuardSettings } from "./response-guard-settings";
import { CLIENT_RETURNED_WHATSAPP_PAUSED } from "@/features/leads/client-returned-core";

/** 03/12: "Cliente esperando resposta" e "Cliente voltou a chamar" não saem no WhatsApp do corretor; o vigia e o app seguem. */
const CUSTOMER_WAITING_WHATSAPP_PAUSED = true;

const LOOKBACK_DAYS = GUARD_LOOKBACK_DAYS;
const INBOUND = ["incoming", "inbound"] as const;
/** Mesmo corte do alerta da tela (ai-qualification/live-alerts-rules.ts). */
const QUEUE_NO_BROKER_MINUTES = 15;
const QUEUE_NO_BROKER_LIMIT = 50;
const QUEUE_WAITING_STATES = ["queued", "unassigned", "returned_to_queue"] as const;

export type ResponseGuardTenantResult = {
  waiting: number;
  fired: number;
  redistributed: number;
  afterHoursReplies: number;
  queueNoBroker: number;
  /** Avisos no WhatsApp do corretor postos na fila nesta rodada. */
  brokerWhatsapp?: number;
};

/** Quando o vigia passou a valer na empresa: ciclos antigos contam a partir daqui, para não disparar o acumulado de uma vez. */
export function responseGuardSinceKey(tenantId: string) {
  return `${responseGuardSettingKey(tenantId)}_since`;
}

async function guardSince(tenantId: string, now: Date) {
  const raw = await getSystemSetting(responseGuardSinceKey(tenantId)).catch(() => null);
  if (raw && Number.isFinite(Date.parse(raw))) return new Date(raw);
  await setSystemSetting(responseGuardSinceKey(tenantId), now.toISOString(), now);
  return now;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message.slice(0, 160) : "unknown";
}

/** O vigia de uma empresa com a configuração ligada. Cada parte falha sozinha. */
export async function runResponseGuardForTenant(tenantId: string, settings: ResponseGuardSettings, now: Date): Promise<ResponseGuardTenantResult> {
  const result: ResponseGuardTenantResult = { waiting: 0, fired: 0, redistributed: 0, afterHoursReplies: 0, queueNoBroker: 0 };
  const since = await guardSince(tenantId, now);
  const policy = customerWaitingPolicyFrom(settings);
  const leads = await loadCustomerWaitingLeads({ tenantId, now, lookbackDays: LOOKBACK_DAYS, policy, clockFloor: since });
  result.waiting = leads.length;
  const withinBusinessHours = isWithinBusinessHours(now);

  if (leads.length) {
    const db = getDatabase();
    const replyIds = new Map(leads.map((lead) => [lead.leadId, afterHoursMessageId(lead.leadId, lead.assessment.cycleStartedAt)]));
    const replies = await db.select({ id: schema.whatsappMessages.id, sentAt: schema.whatsappMessages.sentAt })
      .from(schema.whatsappMessages)
      .where(and(eq(schema.whatsappMessages.tenantId, tenantId), inArray(schema.whatsappMessages.id, [...replyIds.values()])));
    const replyAt = new Map(replies.map((row) => [row.id, row.sentAt]));

    // Escada
    const cycles = leads.map((lead) => {
      const waiting = effectiveWaiting({ assessment: lead.assessment, afterHoursReplyAt: replyAt.get(replyIds.get(lead.leadId)!) ?? null, now, policy });
      return { lead, waiting, cycleKey: guardCycleKey(lead.leadId, waiting.clockStartedAt) };
    });
    const due = cycles.filter((cycle) => cycle.waiting.stage !== "watching");
    if (due.length) {
      const logged = await db.select({ leadId: schema.auditLogs.entidadeId, metadata: schema.auditLogs.metadata })
        .from(schema.auditLogs)
        .where(and(
          eq(schema.auditLogs.entidade, "lead"),
          eq(schema.auditLogs.acao, RESPONSE_GUARD_STAGE_ACTION),
          inArray(schema.auditLogs.entidadeId, due.map((cycle) => cycle.lead.leadId)),
          gte(schema.auditLogs.createdAt, new Date(now.getTime() - (LOOKBACK_DAYS + 1) * 86_400_000)),
        ));
      const firedByCycle = new Map<string, Set<string>>();
      for (const row of logged) {
        const key = `${row.leadId}|${String(row.metadata?.cycleKey ?? "")}`;
        const set = firedByCycle.get(key) ?? new Set<string>();
        set.add(String(row.metadata?.stage ?? ""));
        firedByCycle.set(key, set);
      }
      const actorId = await resolveSystemUserId(tenantId);
      const askClient = isAskClientEnabled(await getSystemSetting(customerWaitingAskClientKey(tenantId)).catch(() => null));
      for (const cycle of due) {
        const stage = stageToFire(cycle.waiting.stage, firedByCycle.get(`${cycle.lead.leadId}|${cycle.cycleKey}`) ?? new Set());
        if (!stage) continue;
        try {
          const redistributed = await fireStage({ tenantId, settings, now, actorId, lead: cycle.lead, stage, cycleKey: cycle.cycleKey, clockStartedAt: cycle.waiting.clockStartedAt, waitingMinutes: cycle.waiting.waitingMinutes, askClient, withinBusinessHours });
          result.fired += 1;
          if (redistributed) result.redistributed += 1;
        } catch (error) {
          console.error("[response-guard] stage_failed", { tenantId, leadId: cycle.lead.leadId, stage, error: errorText(error) });
        }
      }
    }

    // Proteção do corretor (02/12/2026): no degrau de redistribuição, o lead só sai com a confirmação do cliente,
    // sem ação do corretor no lead e depois de um último aviso de 30 minutos.
    for (const cycle of cycles.filter((item) => item.waiting.stage === "reassign")) {
      try {
        if (await confirmAndRedistribute({ tenantId, settings, now, cycle, policy, since, withinBusinessHours })) result.redistributed += 1;
      } catch (error) {
        console.error("[response-guard] confirm_redistribution_failed", { tenantId, leadId: cycle.lead.leadId, error: errorText(error) });
      }
    }

    // WhatsApp do corretor (30/11): uma vez por espera, só casos novos, em horário comercial e com limites.
    try {
      result.brokerWhatsapp = await notifyBrokersOnWhatsapp({ tenantId, now, withinBusinessHours, cycles });
    } catch (error) {
      console.error("[response-guard] broker_whatsapp_failed", { tenantId, error: errorText(error) });
    }

    // Fora do horário: a IA responde uma vez por ciclo.
    if (!withinBusinessHours && settings.afterHoursReply) {
      for (const lead of leads) {
        try {
          if (await replyAfterHours({ tenantId, settings, now, lead, messageId: replyIds.get(lead.leadId)!, alreadySent: replyAt.has(replyIds.get(lead.leadId)!) })) result.afterHoursReplies += 1;
        } catch (error) {
          console.error("[response-guard] after_hours_failed", { tenantId, leadId: lead.leadId, error: errorText(error) });
        }
      }
    }
  }

  if (withinBusinessHours) {
    result.queueNoBroker = await notifyQueueNoBroker(tenantId, now).catch((error) => {
      console.error("[response-guard] queue_no_broker_failed", { tenantId, error: errorText(error) });
      return 0;
    });
  }
  return result;
}

type LeadDetail = {
  id: string;
  nome: string;
  status: string;
  telefone: string;
  branchId: string | null;
  queueId: string | null;
  corretorId: string | null;
};

async function loadLead(tenantId: string, leadId: string): Promise<LeadDetail | null> {
  const [lead] = await getDatabase().select({
    id: schema.leads.id,
    nome: schema.leads.nome,
    status: schema.leads.status,
    telefone: schema.leads.telefone,
    branchId: schema.leads.branchId,
    queueId: schema.leads.queueId,
    corretorId: schema.leads.corretorId,
  }).from(schema.leads).where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, tenantId), isNull(schema.leads.deletedAt))).limit(1);
  return lead ?? null;
}

/** Corretor, supervisor dele, gestores da unidade do lead e diretores (só pessoas ativas na empresa). */
async function loadAudience(tenantId: string, lead: LeadDetail) {
  const db = getDatabase();
  const [owner] = lead.corretorId
    ? await db.select({ name: schema.user.name, role: schema.tenantMemberships.role, supervisorId: schema.tenantMemberships.supervisorId })
      .from(schema.tenantMemberships)
      .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
      .where(and(eq(schema.tenantMemberships.tenantId, tenantId), eq(schema.tenantMemberships.userId, lead.corretorId))).limit(1)
    : [];
  const people = await db.select({ userId: schema.tenantMemberships.userId, role: schema.tenantMemberships.role })
    .from(schema.tenantMemberships)
    .where(and(
      eq(schema.tenantMemberships.tenantId, tenantId),
      eq(schema.tenantMemberships.status, "active"),
      or(
        eq(schema.tenantMemberships.role, "director"),
        lead.branchId ? and(eq(schema.tenantMemberships.role, "manager"), eq(schema.tenantMemberships.branchId, lead.branchId)) : sql`false`,
        owner?.supervisorId ? eq(schema.tenantMemberships.userId, owner.supervisorId) : sql`false`,
      ),
    ));
  const audience: Record<GuardAudience, string[]> = {
    broker: lead.corretorId ? [lead.corretorId] : [],
    supervisor: owner?.supervisorId && people.some((person) => person.userId === owner.supervisorId) ? [owner.supervisorId] : [],
    manager: people.filter((person) => person.role === "manager").map((person) => person.userId),
    director: people.filter((person) => person.role === "director").map((person) => person.userId),
  };
  return { audience, brokerName: owner?.name ?? null, ownerRole: owner?.role ?? null };
}

/** Dispara um degrau: grava o degrau (antes, para nunca repetir), redistribui no último e avisa. */
async function fireStage(input: {
  tenantId: string;
  settings: ResponseGuardSettings;
  now: Date;
  actorId: string;
  lead: CustomerWaitingLead;
  stage: GuardStage;
  cycleKey: string;
  clockStartedAt: string;
  waitingMinutes: number;
  /** customer_waiting_ask_client_<tenantId> ligada. */
  askClient?: boolean;
  withinBusinessHours?: boolean;
}): Promise<boolean> {
  const db = getDatabase();
  const lead = await loadLead(input.tenantId, input.lead.leadId);
  if (!lead || lead.corretorId !== input.lead.brokerId) return false;
  const { audience, brokerName, ownerRole } = await loadAudience(input.tenantId, lead);
  const stageAuditId = randomUUID();

  // 02/12/2026: o degrau de redistribuição só avisa. O lead sai do corretor apenas com a confirmação do cliente
  // (confirmAndRedistribute, decideConfirmedRedistribution).
  const redistributed = false;
  const skip: RedistributionSkip | null = input.stage === "reassign" ? "awaiting_client" : null;

  await db.insert(schema.auditLogs).values({
    id: stageAuditId,
    userId: input.actorId,
    entidade: "lead",
    entidadeId: lead.id,
    acao: RESPONSE_GUARD_STAGE_ACTION,
    metadata: {
      stage: input.stage,
      cycleKey: input.cycleKey,
      cycleStartedAt: input.lead.assessment.cycleStartedAt,
      clockStartedAt: input.clockStartedAt,
      waitingBusinessMinutes: input.waitingMinutes,
      unansweredCount: input.lead.assessment.unansweredCount,
      urgent: input.lead.assessment.urgent,
      customerQuote: input.lead.assessment.customerQuote,
      brokerId: lead.corretorId,
      branchId: lead.branchId,
      ...(input.stage === "reassign" ? { redistribute: !skip, skip } : {}),
    },
    createdAt: input.now,
  });

  const minutes = stageMinutes(input.stage, input.settings);
  const sent = new Set<string>();
  for (const group of STAGE_AUDIENCE[input.stage]) {
    for (const recipientId of audience[group]) {
      if (sent.has(recipientId)) continue;
      sent.add(recipientId);
      const notice = guardNotice({ stage: input.stage, audience: group, leadName: lead.nome, brokerName, minutes, redistributed, skip });
      await publishNotification({
        capability: "lead_waiting_reply",
        tenantId: input.tenantId,
        recipientUserId: recipientId,
        leadId: lead.id,
        type: "lead_waiting_reply",
        title: notice.title,
        message: notice.message,
        pushTitle: notice.pushTitle,
        pushBody: notice.pushBody,
        url: `/leads/${lead.id}`,
        tag: `lead-${lead.id}`,
        idempotencyKey: guardNotificationKey(lead.id, input.cycleKey, input.stage, recipientId),
      }).catch((error) => console.warn("[response-guard] notice_failed", { leadId: lead.id, stage: input.stage, error: errorText(error) }));
    }
  }

  // Chamar o cliente (30/11): no degrau da equipe ou da direção, em horário comercial, a IA pergunta se o corretor
  // já falou com ele. Uma por ciclo (id fixo na R0) e as proteções do cliente ficam em decideGuardR0Ask.
  if (!redistributed && shouldAskClientOnStage({ stage: input.stage, enabled: Boolean(input.askClient), withinBusinessHours: Boolean(input.withinBusinessHours) })) {
    try {
      const { askClientWhileWaiting } = await import("@/features/post-sale-audit/r0-sweep");
      const asked = await askClientWhileWaiting({ tenantId: input.tenantId, leadId: lead.id, cycleKey: input.cycleKey, now: input.now });
      if (asked.started) {
        await db.insert(schema.auditLogs).values({
          id: randomUUID(),
          userId: input.actorId,
          entidade: "lead",
          entidadeId: lead.id,
          acao: RESPONSE_GUARD_CLIENT_ASKED_ACTION,
          metadata: { cycleKey: input.cycleKey, stage: input.stage, surveyId: asked.surveyId, channelType: asked.channelType },
          createdAt: input.now,
        });
        await db.update(schema.auditLogs)
          .set({ metadata: sql`coalesce(${schema.auditLogs.metadata}, '{}'::jsonb) || ${JSON.stringify({ clientAskedAt: input.now.toISOString(), surveyId: asked.surveyId })}::jsonb` })
          .where(eq(schema.auditLogs.id, stageAuditId));
      } else {
        console.info("[response-guard] ask_client_skipped", { leadId: lead.id, stage: input.stage, skip: asked.skip });
      }
    } catch (error) {
      console.warn("[response-guard] ask_client_failed", { leadId: lead.id, stage: input.stage, error: errorText(error) });
    }
  }
  return redistributed;
}

type GuardCycle = { lead: CustomerWaitingLead; waiting: ReturnType<typeof effectiveWaiting>; cycleKey: string };

const R0_RULE = "R0";

/**
 * Proteção do corretor (02/12/2026): roda a cada passada para quem está no degrau de redistribuição. Lê se o cliente
 * disse à IA que ninguém o atendeu (R0 "r0_not_attended" depois do começo da espera), se o corretor mexeu no lead
 * (etapa ou nota) e se o último aviso já saiu. Manda o último aviso ou, passados 30 minutos úteis, confere de novo a
 * espera e só então redistribui. Devolve true quando o lead foi para a fila.
 */
async function confirmAndRedistribute(input: {
  tenantId: string;
  settings: ResponseGuardSettings;
  now: Date;
  cycle: GuardCycle;
  policy: ReturnType<typeof customerWaitingPolicyFrom>;
  since: Date | null;
  withinBusinessHours: boolean;
}): Promise<boolean> {
  const db = getDatabase();
  const { lead: waitingLead, cycleKey, waiting } = input.cycle;
  const leadId = waitingLead.leadId;
  const brokerId = waitingLead.brokerId;
  const clock = waiting.clockStartedAt;
  const facts = await db.execute(sql`
    select
      (select max(s.completed_at) from post_sale_surveys s
        where s.tenant_id = ${input.tenantId} and s.lead_id = ${leadId} and s.rule_key = ${R0_RULE}
          and s.outcome = 'r0_not_attended' and s.completed_at >= ${clock}::timestamptz) as client_at,
      greatest(
        (select max(i.created_at) from lead_interactions i
          where i.lead_id = ${leadId} and i.user_id = ${brokerId} and i.created_at > ${clock}::timestamptz),
        (select max(h.changed_at) from lead_stage_history h
          where h.tenant_id = ${input.tenantId} and h.lead_id = ${leadId} and h.actor_user_id = ${brokerId} and h.changed_at > ${clock}::timestamptz)
      ) as broker_at,
      (select max(a.created_at) from audit_logs a
        where a.entidade = 'lead' and a.entidade_id = ${leadId} and a.acao = ${RESPONSE_GUARD_FINAL_NOTICE_ACTION}
          and a.metadata->>'cycleKey' = ${cycleKey}) as notice_at
  `);
  const row = ((Array.isArray(facts) ? facts : (facts as { rows?: unknown[] }).rows ?? [])[0] ?? {}) as Record<string, unknown>;
  const asDate = (value: unknown) => (value ? new Date(value as string) : null);
  const step = decideConfirmedRedistribution({
    stage: waiting.stage,
    clientSaidNotAttendedAt: asDate(row.client_at),
    brokerActivityAt: asDate(row.broker_at),
    finalNoticeAt: asDate(row.notice_at),
    now: input.now,
    withinBusinessHours: input.withinBusinessHours,
  });
  if (step.action === "wait") return false;

  const lead = await loadLead(input.tenantId, leadId);
  if (!lead || lead.corretorId !== brokerId) return false;
  const actorId = await resolveSystemUserId(input.tenantId);

  if (step.action === "final_notice") {
    await db.insert(schema.auditLogs).values({
      id: randomUUID(),
      userId: actorId,
      entidade: "lead",
      entidadeId: lead.id,
      acao: RESPONSE_GUARD_FINAL_NOTICE_ACTION,
      metadata: { cycleKey, brokerId, clientSaidNotAttendedAt: row.client_at ?? null },
      createdAt: input.now,
    });
    const notice = finalNotice(lead.nome);
    await publishNotification({
      capability: "lead_waiting_reply",
      tenantId: input.tenantId,
      recipientUserId: brokerId,
      leadId: lead.id,
      type: "lead_waiting_reply",
      title: notice.title,
      message: notice.message,
      pushTitle: notice.pushTitle,
      pushBody: notice.pushBody,
      url: `/leads/${lead.id}`,
      tag: `lead-${lead.id}`,
      idempotencyKey: `response-guard:${lead.id}:${cycleKey}:final:${brokerId}`,
    }).catch((error) => console.warn("[response-guard] final_notice_failed", { leadId: lead.id, error: errorText(error) }));
    return false;
  }

  // Última conferência antes de tirar o lead: a espera ainda é a mesma, sem resposta de ninguém por nenhum canal.
  const fresh = await loadCustomerWaitingLeads({ tenantId: input.tenantId, now: input.now, lookbackDays: LOOKBACK_DAYS, leadIds: [leadId], policy: input.policy, clockFloor: input.since });
  if (!fresh.some((item) => item.brokerId === brokerId && item.assessment.cycleStartedAt === waitingLead.assessment.cycleStartedAt)) return false;

  const { audience, brokerName, ownerRole } = await loadAudience(input.tenantId, lead);
  const { isLeadInActiveAutoSale } = await import("@/features/auto-sale/repository");
  const inAutoSale = await isLeadInActiveAutoSale(input.tenantId, lead.id).catch(() => true);
  const decision = decideGuardRedistribution({ settings: input.settings, status: lead.status, ownerRole, inAutoSale });
  if (!decision.redistribute) return false;

  const redistributed = await redistributeLead({ tenantId: input.tenantId, lead, actorId, now: input.now, cycleKey, waitingMinutes: waiting.waitingMinutes });
  if (!redistributed) return false;
  const sent = new Set<string>();
  for (const group of STAGE_AUDIENCE.reassign) {
    for (const recipientId of audience[group]) {
      if (sent.has(recipientId)) continue;
      sent.add(recipientId);
      const notice = guardNotice({ stage: "reassign", audience: group, leadName: lead.nome, brokerName, minutes: waiting.waitingMinutes, redistributed: true });
      await publishNotification({
        capability: "lead_waiting_reply",
        tenantId: input.tenantId,
        recipientUserId: recipientId,
        leadId: lead.id,
        type: "lead_waiting_reply",
        title: notice.title,
        message: notice.message,
        pushTitle: notice.pushTitle,
        pushBody: notice.pushBody,
        url: `/leads/${lead.id}`,
        tag: `lead-${lead.id}`,
        idempotencyKey: `response-guard:${lead.id}:${cycleKey}:redistributed:${recipientId}`,
      }).catch((error) => console.warn("[response-guard] notice_failed", { leadId: lead.id, stage: "reassign", error: errorText(error) }));
    }
  }
  return true;
}

/** "Ana" de "Ana Paula Lima". */
function firstWord(name: string | null | undefined, fallback: string) {
  return name?.trim().split(/\s+/)[0] || fallback;
}

/** "29/11" no fuso de São Paulo. */
function dayLabel(value: string | null) {
  if (!value) return "a distribuição";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(new Date(value));
}

/**
 * WhatsApp do corretor (30/11): "voltou a chamar" na hora, ou "esperando" a partir do 1º degrau (15 min úteis).
 * Só pelo número da empresa (WAHA) e só com o aviso da equipe nesse canal; nunca cai para outro canal.
 * Limites e marca "desde" em broker-whatsapp-rules.ts. Marca antes de enfileirar: nunca repete.
 */
async function notifyBrokersOnWhatsapp(input: { tenantId: string; now: Date; withinBusinessHours: boolean; cycles: readonly GuardCycle[] }): Promise<number> {
  const { tenantId, now } = input;
  const enabled = isBrokerWhatsappEnabled(await getSystemSetting(brokerWhatsappSettingKey(tenantId)).catch(() => null));
  if (!enabled || !input.withinBusinessHours) return 0;

  // Marca "desde": na 1ª rodada vale agora; nada que começou antes recebe WhatsApp.
  const rawSince = await getSystemSetting(brokerWhatsappSinceKey(tenantId)).catch(() => null);
  let since = rawSince && Number.isFinite(Date.parse(rawSince)) ? new Date(rawSince) : null;
  if (!since) {
    await setSystemSetting(brokerWhatsappSinceKey(tenantId), now.toISOString(), now);
    since = now;
  }

  const candidates: (BrokerWhatsappCandidate & { cycle: GuardCycle })[] = [];
  for (const cycle of [...input.cycles].sort((a, b) => b.waiting.waitingMinutes - a.waiting.waitingMinutes)) {
    if (cycle.waiting.stage === "reassign") continue;
    const kind = brokerWhatsappKind({ cycleStartedAt: cycle.lead.assessment.cycleStartedAt, assignedAt: cycle.lead.assignedAt, stage: cycle.waiting.stage, repliesToPerson: cycle.lead.assessment.repliesToPerson, previousMessageAt: cycle.lead.assessment.previousMessageAt });
    if (!kind) continue;
    candidates.push({ leadId: cycle.lead.leadId, brokerId: cycle.lead.brokerId, cycleKey: cycle.cycleKey, cycleStartedAt: cycle.lead.assessment.cycleStartedAt, kind, cycle });
  }
  if (!candidates.length) return 0;
  // 03/12, pedido do Vinicios: todo aviso de cliente esperando no WhatsApp do corretor travado por enquanto.
  if (CUSTOMER_WAITING_WHATSAPP_PAUSED) return 0;

  const { getCompanyNumberState, getTeamNoticeSetting } = await import("@/features/team-notices/service");
  const { companyNumberUsable } = await import("@/features/team-notices/decision");
  const { teamNoticeByKey } = await import("@/features/team-notices/catalog");
  const number = await getCompanyNumberState(tenantId).catch(() => null);
  if (!companyNumberUsable(number, now).usable) {
    console.info("[response-guard] broker_whatsapp_no_company_number", { tenantId, candidates: candidates.length });
    return 0;
  }
  const noticeOn = new Map<string, boolean>();
  for (const key of ["LEAD_WAITING_REPLY", "LEAD_CLIENT_RETURNED"] as const) {
    const notice = teamNoticeByKey(key);
    const setting = notice ? await getTeamNoticeSetting(tenantId, notice).catch(() => null) : null;
    noticeOn.set(key, Boolean(setting?.enabled && setting.channel === "company_number"));
  }

  const db = getDatabase();
  const keys = candidates.map((candidate) => brokerWhatsappKey(candidate.cycleKey));
  const [sentRows, hourRows] = await Promise.all([
    db.select({ key: sql<string>`${schema.auditLogs.metadata}->>'key'` }).from(schema.auditLogs).where(and(
      eq(schema.auditLogs.entidade, "lead"),
      eq(schema.auditLogs.acao, BROKER_WHATSAPP_ACTION),
      inArray(schema.auditLogs.entidadeId, [...new Set(candidates.map((candidate) => candidate.leadId))]),
      gte(schema.auditLogs.createdAt, new Date(now.getTime() - (LOOKBACK_DAYS + 1) * 86_400_000)),
    )),
    db.select({ brokerId: sql<string>`${schema.auditLogs.metadata}->>'brokerId'`, total: sql<number>`count(*)::int` }).from(schema.auditLogs).where(and(
      eq(schema.auditLogs.entidade, "lead"),
      eq(schema.auditLogs.acao, BROKER_WHATSAPP_ACTION),
      gte(schema.auditLogs.createdAt, new Date(now.getTime() - 3_600_000)),
      sql`${schema.auditLogs.metadata}->>'tenantId' = ${tenantId}`,
    )).groupBy(sql`${schema.auditLogs.metadata}->>'brokerId'`),
  ]);
  const plan = planBrokerWhatsapp({
    candidates,
    enabled,
    withinBusinessHours: input.withinBusinessHours,
    since,
    alreadySent: new Set(sentRows.map((row) => row.key).filter((key) => keys.includes(key))),
    sentLastHourByBroker: new Map(hourRows.map((row) => [String(row.brokerId), Number(row.total ?? 0)])),
  });
  if (Object.keys(plan.skipped).length) console.info("[response-guard] broker_whatsapp_skipped", { tenantId, ...plan.skipped });
  if (!plan.send.length) return 0;

  const { enqueueMetaTemplateMessage } = await import("@/features/communication-channels/outbound-service");
  const { getUserNotificationPreferences } = await import("@/features/notifications/preferences");
  const { shouldDeliverNotification } = await import("@/features/notifications/preferences-core");
  const actorId = await resolveSystemUserId(tenantId);
  const byLead = new Map(candidates.map((candidate) => [candidate.cycleKey, candidate.cycle]));
  let queued = 0;
  for (const item of plan.send) {
    const cycle = byLead.get(item.cycleKey)!;
    const noticeKey = item.kind === "returned" ? "LEAD_CLIENT_RETURNED" : "LEAD_WAITING_REPLY";
    if (!noticeOn.get(noticeKey)) continue;
    if (item.kind === "returned" && CLIENT_RETURNED_WHATSAPP_PAUSED) continue;
    try {
      const lead = await loadLead(tenantId, item.leadId);
      if (!lead || lead.corretorId !== item.brokerId) continue;
      const [broker] = await db.select({ name: schema.user.name, phone: schema.brokerProfiles.phone })
        .from(schema.user)
        .leftJoin(schema.brokerProfiles, and(eq(schema.brokerProfiles.userId, schema.user.id), eq(schema.brokerProfiles.tenantId, tenantId)))
        .where(eq(schema.user.id, item.brokerId)).limit(1);
      if (!broker?.phone) continue;
      const capability = item.kind === "returned" ? "lead_client_returned" : "lead_waiting_reply";
      if (!shouldDeliverNotification(await getUserNotificationPreferences(item.brokerId).catch(() => null), capability, "whatsapp")) continue;
      const key = brokerWhatsappKey(item.cycleKey);
      // Marca primeiro: uma falha depois nunca faz o mesmo ciclo sair duas vezes.
      await db.insert(schema.auditLogs).values({
        id: randomUUID(),
        userId: actorId,
        entidade: "lead",
        entidadeId: item.leadId,
        acao: BROKER_WHATSAPP_ACTION,
        metadata: { key, tenantId, brokerId: item.brokerId, cycleKey: item.cycleKey, kind: item.kind, waitingBusinessMinutes: cycle.waiting.waitingMinutes },
        createdAt: now,
      });
      const brokerFirst = firstWord(broker.name, "Corretor(a)");
      const leadName = lead.nome?.trim() || "Seu cliente";
      await enqueueMetaTemplateMessage({
        tenantId,
        recipientType: "user",
        recipientId: item.brokerId,
        destinationPhone: broker.phone,
        purpose: item.kind === "returned" ? "leadClientReturned" : "leadWaitingReply",
        variables: item.kind === "returned"
          ? [brokerFirst, leadName, dayLabel(cycle.lead.assignedAt), item.leadId]
          : [brokerFirst, leadName, formatWaitMinutes(Math.max(cycle.waiting.waitingMinutes, 1)), item.leadId],
        requestedBy: null,
        idempotencyKey: key,
      });
      queued += 1;
    } catch (error) {
      console.warn("[response-guard] broker_whatsapp_lead_failed", { tenantId, leadId: item.leadId, error: errorText(error) });
    }
  }
  return queued;
}

/**
 * Solta o lead e redistribui pela fila sem o corretor antigo, no padrão da troca do pós-venda
 * (post-sale-audit/handoff.ts). Só solta se o lead ainda está com o mesmo corretor.
 */
async function redistributeLead(input: { tenantId: string; lead: LeadDetail; actorId: string; now: Date; cycleKey: string; waitingMinutes: number }) {
  const db = getDatabase();
  const previousBrokerId = input.lead.corretorId;
  if (!previousBrokerId) return false;
  const reason = `Cliente sem resposta há ${input.waitingMinutes} minutos úteis.`;
  const released = await db.transaction(async (tx) => {
    const [row] = await tx.update(schema.leads)
      .set({ ...buildDeclinedLeadReleaseUpdate(input.now), redistributionCount: sql`${schema.leads.redistributionCount} + 1` })
      .where(and(
        eq(schema.leads.id, input.lead.id),
        eq(schema.leads.tenantId, input.tenantId),
        eq(schema.leads.corretorId, previousBrokerId),
        isNull(schema.leads.deletedAt),
      ))
      .returning({ id: schema.leads.id });
    if (!row) return false;
    await tx.update(schema.leadAssignmentAttempts)
      .set({ status: "released", releasedAt: input.now, releaseReason: reason })
      .where(and(
        eq(schema.leadAssignmentAttempts.tenantId, input.tenantId),
        eq(schema.leadAssignmentAttempts.leadId, input.lead.id),
        eq(schema.leadAssignmentAttempts.brokerId, previousBrokerId),
        eq(schema.leadAssignmentAttempts.status, "open"),
      ));
    // O evento guarda o corretor antigo: a distribuição o deixa de fora das ofertas deste lead.
    await tx.insert(schema.leadDistributionEvents).values({
      id: randomUUID(),
      tenantId: input.tenantId,
      leadId: input.lead.id,
      fromBranchId: input.lead.branchId,
      toBranchId: input.lead.branchId,
      fromQueueId: input.lead.queueId,
      toQueueId: input.lead.queueId,
      previousOwnerId: previousBrokerId,
      newOwnerId: null,
      action: "returned_to_queue",
      source: RESPONSE_GUARD_DISTRIBUTION_SOURCE,
      strategy: "automatic",
      reason,
      actorId: input.actorId,
      metadata: { cycleKey: input.cycleKey, waitingBusinessMinutes: input.waitingMinutes, excludedBrokerId: previousBrokerId },
      createdAt: input.now,
    });
    await tx.insert(schema.auditLogs).values({
      id: randomUUID(),
      userId: input.actorId,
      entidade: "lead",
      entidadeId: input.lead.id,
      acao: RESPONSE_GUARD_REDISTRIBUTED_ACTION,
      metadata: { source: "customer_waiting", cycleKey: input.cycleKey, previousBrokerId, waitingBusinessMinutes: input.waitingMinutes },
      createdAt: input.now,
    });
    await tx.insert(schema.leadInteractions).values({
      id: `customer-waiting-redistribute-${input.lead.id}-${input.cycleKey}`,
      leadId: input.lead.id,
      userId: input.actorId,
      tipo: "system_alert",
      conteudo: guardTimelineNote({ leadName: input.lead.nome, minutes: input.waitingMinutes }),
      metadata: { source: "customer_waiting", cycleKey: input.cycleKey, previousBrokerId },
      createdAt: input.now,
    }).onConflictDoNothing();
    return true;
  });
  if (!released) return false;
  try {
    const { enqueueAndProcessLeadDistribution } = await import("@/features/lead-distribution/jobs");
    await enqueueAndProcessLeadDistribution({ tenantId: input.tenantId, leadId: input.lead.id, source: "customer_waiting" });
  } catch (error) {
    // O lead já está na fila: o job de distribuição tenta de novo.
    console.error("[response-guard] distribution_failed", { leadId: input.lead.id, error: errorText(error) });
  }
  return true;
}

/** Mesmo canal em que o cliente escreveu: número oficial Meta da empresa ou WAHA com execução aberta. WhatsApp do corretor não serve. */
async function resolveReplyChannel(tenantId: string, leadId: string): Promise<AfterHoursChannel> {
  const db = getDatabase();
  const [last] = await db.select({
    communicationChannelId: schema.whatsappMessages.communicationChannelId,
    wahaNumberId: schema.whatsappMessages.wahaNumberId,
    whatsappConnectionId: schema.whatsappMessages.whatsappConnectionId,
  }).from(schema.whatsappMessages)
    .where(and(eq(schema.whatsappMessages.tenantId, tenantId), eq(schema.whatsappMessages.leadId, leadId), inArray(schema.whatsappMessages.direction, [...INBOUND])))
    .orderBy(desc(schema.whatsappMessages.sentAt)).limit(1);
  if (!last || last.whatsappConnectionId) return null;
  if (last.communicationChannelId) {
    const [channel] = await db.select({ id: schema.communicationChannels.id, provider: schema.communicationChannels.provider, channelType: schema.communicationChannels.channelType, ownerUserId: schema.communicationChannels.ownerUserId, status: schema.communicationChannels.status })
      .from(schema.communicationChannels)
      .where(and(eq(schema.communicationChannels.id, last.communicationChannelId), eq(schema.communicationChannels.tenantId, tenantId))).limit(1);
    if (channel && channel.provider === "meta_cloud" && channel.channelType === "shared" && !channel.ownerUserId && channel.status === "active") return { type: "meta", ref: channel.id };
    return null;
  }
  if (last.wahaNumberId) {
    const [run] = await db.select({ id: schema.wahaCadenceRuns.id }).from(schema.wahaCadenceRuns)
      .where(and(
        eq(schema.wahaCadenceRuns.tenantId, tenantId),
        eq(schema.wahaCadenceRuns.recipientType, "lead"),
        eq(schema.wahaCadenceRuns.recipientId, leadId),
        eq(schema.wahaCadenceRuns.wahaNumberId, last.wahaNumberId),
      ))
      .orderBy(desc(schema.wahaCadenceRuns.createdAt)).limit(1);
    return run ? { type: "waha", ref: run.id } : null;
  }
  return null;
}

async function replyAfterHours(input: { tenantId: string; settings: ResponseGuardSettings; now: Date; lead: CustomerWaitingLead; messageId: string; alreadySent: boolean }) {
  if (input.alreadySent) return false;
  const channel = await resolveReplyChannel(input.tenantId, input.lead.leadId);
  const decision = decideAfterHoursReply({ settings: input.settings, withinBusinessHours: false, assessment: input.lead.assessment, alreadySent: false, channel });
  if (!decision.send || !channel) return false;
  // A IA já perguntou neste ciclo se o corretor falou com o cliente (pergunta automática ou R0): sem segunda mensagem.
  const [askedThisCycle] = await getDatabase().select({ id: schema.postSaleSurveys.id }).from(schema.postSaleSurveys).where(and(
    eq(schema.postSaleSurveys.tenantId, input.tenantId),
    eq(schema.postSaleSurveys.leadId, input.lead.leadId),
    eq(schema.postSaleSurveys.ruleKey, "R0"),
    gte(schema.postSaleSurveys.createdAt, new Date(input.lead.assessment.cycleStartedAt)),
    sql`${schema.postSaleSurveys.status} not in ('failed', 'skipped')`,
  )).limit(1);
  if (askedThisCycle) return false;
  const lead = await loadLead(input.tenantId, input.lead.leadId);
  if (!lead) return false;
  const db = getDatabase();
  // IA › Agentes (30/11/2026): com a chave desligada (padrão) é o texto de sempre; qualquer falha também.
  const defaultBody = afterHoursReplyText(lead.nome);
  const body = await overlayIfEnabled(input.tenantId, defaultBody, async () => (await import("@/features/ai-agents/overlay")).overlayAfterHoursText(input.tenantId, defaultBody, { leadId: lead.id, leadName: lead.nome }), { label: "after_hours", accept: (value) => typeof value === "string" && value.trim().length > 0 });
  // Gravada antes do envio com id fixo por ciclo: duas rodadas nunca mandam duas vezes.
  const [claimed] = await db.insert(schema.whatsappMessages).values({
    id: input.messageId,
    tenantId: input.tenantId,
    leadId: lead.id,
    senderRole: "assistant",
    provider: channel.type === "meta" ? "meta_cloud" : "waha",
    communicationChannelId: channel.type === "meta" ? channel.ref : null,
    phone: lead.telefone,
    direction: "outbound",
    body,
    sentAt: input.now,
  }).onConflictDoNothing().returning({ id: schema.whatsappMessages.id });
  if (!claimed) return false;

  let providerMessageId: string | null = null;
  try {
    if (channel.type === "waha") {
      const { enqueueWahaAiReply } = await import("@/features/waha-cadence/service");
      providerMessageId = await enqueueWahaAiReply({ tenantId: input.tenantId, runId: channel.ref, body });
    } else {
      const [row] = await db.select().from(schema.communicationChannels)
        .where(and(eq(schema.communicationChannels.id, channel.ref), eq(schema.communicationChannels.tenantId, input.tenantId))).limit(1);
      if (!row) throw new Error("meta_channel_unavailable");
      const { sendMetaCloudChannelText } = await import("@/features/communication-channels/service");
      const { resolveCanonicalWhatsAppDestination } = await import("@/features/communication-channels/phone-resolution");
      const to = (await resolveCanonicalWhatsAppDestination({ tenantId: input.tenantId, phone: lead.telefone, leadId: lead.id })) ?? lead.telefone;
      const sent = await sendMetaCloudChannelText({ channel: row, to, body });
      if (!sent.messageId) throw new Error("meta_not_sent");
      providerMessageId = sent.messageId;
    }
  } catch (error) {
    console.warn("[response-guard] after_hours_send_failed", { tenantId: input.tenantId, leadId: lead.id, channel: channel.type, error: errorText(error) });
  }
  await db.update(schema.whatsappMessages)
    .set(providerMessageId ? { providerStatus: "sent", messageId: providerMessageId } : { providerStatus: "failed" })
    .where(and(eq(schema.whatsappMessages.id, input.messageId), eq(schema.whatsappMessages.tenantId, input.tenantId)));
  await db.insert(schema.auditLogs).values({
    id: randomUUID(),
    userId: await resolveSystemUserId(input.tenantId),
    entidade: "lead",
    entidadeId: lead.id,
    acao: RESPONSE_GUARD_AFTER_HOURS_ACTION,
    metadata: { channel: channel.type, sent: Boolean(providerMessageId), cycleStartedAt: input.lead.assessment.cycleStartedAt },
    createdAt: input.now,
  }).catch(() => undefined);
  return Boolean(providerMessageId);
}

/**
 * Alerta "Lead sem corretor" (queue_no_broker) promovido a push: lead esperando corretor na fila há mais de 15 min
 * avisa o gestor da unidade e a direção, uma vez por lead e por dia (chave de idempotência da notificação).
 */
async function notifyQueueNoBroker(tenantId: string, now: Date) {
  const db = getDatabase();
  const waitingSince = sql<Date>`coalesce(${schema.leads.distributionUpdatedAt}, ${schema.leads.createdAt})`;
  const leads = await db.select({ id: schema.leads.id, nome: schema.leads.nome, branchId: schema.leads.branchId, since: waitingSince })
    .from(schema.leads)
    .where(and(
      eq(schema.leads.tenantId, tenantId),
      isNull(schema.leads.deletedAt),
      isNull(schema.leads.archivedAt),
      isNull(schema.leads.corretorId),
      inArray(schema.leads.distributionStatus, [...QUEUE_WAITING_STATES]),
      lte(waitingSince, new Date(now.getTime() - QUEUE_NO_BROKER_MINUTES * 60_000)),
      gte(waitingSince, new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000)),
      visibleToManagement(),
    ))
    .orderBy(waitingSince)
    .limit(QUEUE_NO_BROKER_LIMIT);
  if (!leads.length) return 0;
  const people = await db.select({ userId: schema.tenantMemberships.userId, role: schema.tenantMemberships.role, branchId: schema.tenantMemberships.branchId })
    .from(schema.tenantMemberships)
    .where(and(eq(schema.tenantMemberships.tenantId, tenantId), eq(schema.tenantMemberships.status, "active"), inArray(schema.tenantMemberships.role, ["director", "manager"])));
  let notified = 0;
  for (const lead of leads) {
    const minutes = Math.max(QUEUE_NO_BROKER_MINUTES, Math.floor((now.getTime() - new Date(lead.since).getTime()) / 60_000));
    // Gestor só recebe o que é da unidade dele; lead sem unidade vai só para a direção.
    const recipients = people.filter((person) => person.role === "director" || (lead.branchId && person.branchId === lead.branchId));
    for (const person of recipients) {
      const notice = queueNoBrokerNotice({ leadName: lead.nome, minutes, audience: person.role === "director" ? "director" : "manager" });
      await publishNotification({
        capability: "lead_queue_no_broker",
        tenantId,
        recipientUserId: person.userId,
        leadId: lead.id,
        type: "lead_queue_no_broker",
        title: notice.title,
        message: notice.message,
        pushTitle: notice.pushTitle,
        pushBody: notice.pushBody,
        url: `/leads/${lead.id}`,
        tag: `lead-${lead.id}`,
        idempotencyKey: queueNoBrokerKey(lead.id, person.userId, now),
      }).catch((error) => console.warn("[response-guard] queue_notice_failed", { leadId: lead.id, error: errorText(error) }));
    }
    notified += 1;
  }
  return notified;
}

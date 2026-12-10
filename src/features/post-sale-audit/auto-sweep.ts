import "server-only";

import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, notInArray, sql } from "drizzle-orm";

import { enqueueMetaTemplateMessage, enqueuePostSaleSurveyWahaMessage } from "@/features/communication-channels/outbound-service";
import { getFeatureFlag, getSystemSetting } from "@/features/system-settings/queries";
import { isPostSaleBusinessHours, nextPostSaleBusinessOpening } from "./business-calendar";
import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";
import { withJobLease } from "@/shared/db/job-lease";
import { FEATURE_FLAGS } from "@/shared/feature-flags/catalog";
import { resolveSystemUserId } from "@/shared/tenant/system-user";

import { resolvePostSaleAudience, type PostSaleRecipient } from "./audience";
import {
  addBusinessDaysToDateKey,
  AUTO_RULE_DEFINITIONS,
  AUTO_RULE_KEYS,
  AUTO_RULE_LIMITS,
  AUTO_RULE_OPEN_STATUSES,
  AUTO_RULE_PROMISE_DAYS,
  autoRuleConversationSkip,
  stageAdvancedSince,
  R1_LOOKBACK_DAYS,
  type AutoRuleConversationMessage,
  AUTO_RULE_SKIP_LABELS,
  allocateAutoRuleQuotas,
  autoRuleMilestoneFloor,
  autoRuleRemainingCapacity,
  decideAutoRuleCandidate,
  effectiveAutoRuleDailyLimit,
  parseTenantAutoDailyLimit,
  postSaleAutoDailyLimitKey,
  saoPauloDateKey,
  type AutoRuleKey,
  type AutoRuleSettings,
  type AutoRuleSkipReason,
} from "./auto-rules";
import { autoRuleCampaignId, autoRuleSurveyId } from "./auto-rule-ids";
import { loadAutoRules, loadTenantsWithEnabledAutoRules } from "./auto-rules-store";
import { firstName, POST_SALE_EXCLUSION_LABELS, renderPostSaleOpeningMessage, type PostSaleExclusionReason } from "./rules";
import { POST_SALE_META_TEMPLATE, POST_SALE_WAHA_OPENING_DEFAULT } from "./template-contract";
import { frequencyBlock, FREQUENCY_LIMITS, type FrequencyOpening } from "./frequency-guard";
import { c1TouchForStatus, CLOSING_STATUSES, renderTouchText, touchOpeningState, type OpeningTouch } from "./touches";
import { postSalePackStatus, postSalePackTemplate, POST_SALE_TEMPLATE_PACK, type PostSaleTouch } from "./template-pack";

const CANDIDATE_LIMIT = 1000;
const AUDIENCE_CHUNK = 400;
/** Conta para o limite do dia: tudo que foi ou vai ser enviado (falha e ignorado não contam). */
const COUNTED_STATUSES = ["queued", "sent", "answering", "completed", "no_reply", "opted_out"];

type AutoRuleRecipient = PostSaleRecipient & { milestoneAt: Date; leadStatus: string };

export type AutoRuleSelection = {
  key: AutoRuleKey;
  sendDay: string;
  candidates: number;
  skipped: Partial<Record<AutoRuleSkipReason, number>>;
  excluded: Partial<Record<PostSaleExclusionReason, number>>;
  recipients: AutoRuleRecipient[];
};

export type PostSaleAutoSweepResult = {
  tenants: number;
  started: number;
  rules: Partial<Record<AutoRuleKey, { candidates: number; eligible: number; started: number; limitReached: boolean }>>;
  alreadyStarted: number;
  enqueueFailed: number;
  scheduled: boolean;
  recovered?: { retried: number; released: number };
  budgetExhausted?: boolean;
  skipped?: "slot" | "flag";
  lease?: "busy";
};

/** Contexto de leitura da empresa inteira, para o seletor (igual ao de um diretor, sem usuário real). */
function tenantWideContext(tenantId: string, userId: string): TenantContext {
  return { tenantId, userId, role: "director", jobTitle: "director", branchId: null, customRoleId: null };
}

/** Dentro do horário comercial envia agora; fora dele (noite, fim de semana, feriado) só agenda para a próxima abertura (dia útil, 08h). */
export function autoRuleSchedule(now: Date) {
  const within = isPostSaleBusinessHours(now);
  const sendAt = within ? undefined : nextPostSaleBusinessOpening(now);
  return { within, sendAt, sendDay: saoPauloDateKey(sendAt ?? now) };
}

function bump<K extends string>(record: Partial<Record<K, number>>, key: K, by = 1) {
  record[key] = (record[key] ?? 0) + by;
}

/**
 * Seletor de uma regra (também usado na prévia): leads que bateram o marco + atraso no dia de
 * envio, filtros, piloto, regras próprias da regra e as proteções comuns do pós-venda (opt-out,
 * número inválido ou errado, conversa humana nas últimas 24 h, 30 dias entre conversas, sem
 * corretor, canal de origem e template aprovado). Não grava nada.
 */
export async function selectAutoRuleRecipients(input: {
  tenantId: string;
  settings: AutoRuleSettings;
  sendDay: string;
  now: Date;
  context: TenantContext;
  ignoreEnabled?: boolean;
}): Promise<AutoRuleSelection> {
  const db = getDatabase();
  const { tenantId, settings, sendDay, now } = input;
  const definition = AUTO_RULE_DEFINITIONS[settings.key];
  // C1 (R1, 10/12/2026): janela fixa de 7 dias, sem vencer por prazo; as outras regras seguem o dia útil + tolerância.
  const floor = settings.key === "R1" || settings.key === "C2" ? new Date(now.getTime() - R1_LOOKBACK_DAYS * 86_400_000) : autoRuleMilestoneFloor(sendDay, settings.delayBusinessDays);
  const milestoneColumn = definition.milestone === "accepted" ? schema.leads.assignedAt : schema.leads.stageEnteredAt;
  const selection: AutoRuleSelection = { key: settings.key, sendDay, candidates: 0, skipped: {}, excluded: {}, recipients: [] };

  const rows = await db.select({
    id: schema.leads.id,
    status: schema.leads.status,
    tipo: schema.leads.tipo,
    queueId: schema.leads.queueId,
    branchId: sql<string | null>`coalesce(${schema.leads.branchId}, ${schema.leadQueues.branchId})`,
    brokerId: schema.leads.corretorId,
    distributionStatus: schema.leads.distributionStatus,
    assignmentSource: schema.leads.assignmentSource,
    motivoPerda: schema.leads.motivoPerda,
    lossCategory: schema.leads.lossCategory,
    milestoneAt: milestoneColumn,
    ownerRole: schema.tenantMemberships.role,
  })
    .from(schema.leads)
    .leftJoin(schema.leadQueues, and(eq(schema.leadQueues.id, schema.leads.queueId), eq(schema.leadQueues.tenantId, schema.leads.tenantId)))
    .leftJoin(schema.tenantMemberships, and(eq(schema.tenantMemberships.userId, schema.leads.corretorId), eq(schema.tenantMemberships.tenantId, schema.leads.tenantId)))
    .where(and(
      eq(schema.leads.tenantId, tenantId),
      isNull(schema.leads.deletedAt),
      isNull(schema.leads.archivedAt),
      definition.milestone === "accepted"
        ? and(inArray(schema.leads.status, [...AUTO_RULE_OPEN_STATUSES]), eq(schema.leads.distributionStatus, "assigned"), isNotNull(schema.leads.corretorId))
        : definition.milestone === "closing"
          ? and(inArray(schema.leads.status, [...CLOSING_STATUSES]), isNotNull(schema.leads.corretorId))
          : eq(schema.leads.status, definition.milestone),
      isNotNull(milestoneColumn),
      gte(milestoneColumn, floor),
      lte(milestoneColumn, now),
    ))
    // Newest first (24/11): with more than CANDIDATE_LIMIT leads in the window, oldest-first filled the
    // whole page with stale milestones and the leads due today (yesterday's) never came in.
    .orderBy(desc(milestoneColumn), desc(schema.leads.id))
    .limit(CANDIDATE_LIMIT);
  selection.candidates = rows.length;
  if (!rows.length) return selection;
  const leadIds = rows.map((row) => row.id);

  // C2: o marco é a primeira entrada em fechamento (passar de Documentação para Em análise não manda de novo).
  // Lead que já tinha entrado em fechamento antes da janela fica de fora: a confirmação dele já saiu ou perdeu o contexto.
  const firstClosing = new Map<string, Date>();
  if (definition.milestone === "closing") {
    const history = await db.select({ leadId: schema.leadStageHistory.leadId, at: sql<Date | null>`min(${schema.leadStageHistory.changedAt})` })
      .from(schema.leadStageHistory)
      .where(and(eq(schema.leadStageHistory.tenantId, tenantId), inArray(schema.leadStageHistory.leadId, leadIds), inArray(schema.leadStageHistory.toStatus, [...CLOSING_STATUSES])))
      .groupBy(schema.leadStageHistory.leadId);
    for (const row of history) if (row.at) firstClosing.set(row.leadId, new Date(row.at));
  }
  // R4: o motivo dado pelo corretor também fica no histórico de etapas (texto livre).
  const lossReasons = new Map<string, string[]>();
  if (definition.milestone === "lost") {
    const history = await db.select({ leadId: schema.leadStageHistory.leadId, reason: schema.leadStageHistory.reason, lossCode: schema.leadStageHistory.lossCode })
      .from(schema.leadStageHistory)
      .where(and(eq(schema.leadStageHistory.tenantId, tenantId), inArray(schema.leadStageHistory.leadId, leadIds), eq(schema.leadStageHistory.toStatus, "lost")))
      .orderBy(desc(schema.leadStageHistory.changedAt));
    for (const row of history) {
      const list = lossReasons.get(row.leadId) ?? [];
      list.push(...[row.reason, row.lossCode].filter((value): value is string => Boolean(value)));
      lossReasons.set(row.leadId, list);
    }
  }
  // R2: não sai se a R1 deste lead foi respondida há pouco.
  const lastR1Answer = new Map<string, Date>();
  if (settings.key === "R2") {
    const answered = await db.select({ leadId: schema.postSaleSurveys.leadId, at: schema.postSaleSurveys.lastReplyAt })
      .from(schema.postSaleSurveys)
      .where(and(
        eq(schema.postSaleSurveys.tenantId, tenantId),
        inArray(schema.postSaleSurveys.leadId, leadIds),
        eq(schema.postSaleSurveys.ruleKey, "R1"),
        isNotNull(schema.postSaleSurveys.lastReplyAt),
        gte(schema.postSaleSurveys.lastReplyAt, new Date(now.getTime() - AUTO_RULE_LIMITS.r2SkipIfR1AnsweredDays * 86_400_000)),
      ));
    for (const row of answered) {
      if (row.at && (!lastR1Answer.has(row.leadId) || lastR1Answer.get(row.leadId)! < row.at)) lastR1Answer.set(row.leadId, row.at);
    }
  }

  const milestones = new Map<string, Date>();
  const leadStatuses = new Map(rows.map((row) => [row.id, row.status]));
  for (const row of rows) {
    if (!row.milestoneAt) continue;
    const firstEntry = firstClosing.get(row.id);
    if (firstEntry && firstEntry < row.milestoneAt) {
      if (firstEntry < floor) { bump(selection.skipped, "stale"); continue; }
      row.milestoneAt = firstEntry;
    }
    const decision = decideAutoRuleCandidate({
      settings,
      lead: {
        status: row.status,
        queueId: row.queueId,
        branchId: row.branchId,
        tipo: row.tipo,
        brokerId: row.brokerId,
        ownerRole: row.ownerRole,
        distributionStatus: row.distributionStatus,
        assignmentSource: row.assignmentSource,
        lossTexts: [row.motivoPerda, row.lossCategory, ...(lossReasons.get(row.id) ?? [])],
      },
      milestoneAt: row.milestoneAt,
      sendDay,
      lastR1AnswerAt: lastR1Answer.get(row.id) ?? null,
      now,
      ignoreEnabled: input.ignoreEnabled,
    });
    if (!decision.ok) {
      bump(selection.skipped, decision.skip);
      continue;
    }
    if (!milestones.has(row.id)) milestones.set(row.id, row.milestoneAt);
  }
  // Conversa do lead (01/12/2026): R1 e R2 não saem com conversa em andamento, retorno agendado ou combinado.
  // C1 (R1) vai para todo lead aceito: conversa em andamento só adia (proteção de frequência abaixo), não pula.
  if (definition.milestone === "accepted" && settings.key !== "R1" && milestones.size) {
    const ids = [...milestones.keys()];
    const since = new Date(now.getTime() - AUTO_RULE_PROMISE_DAYS * 86_400_000);
    const [recentMessages, followUps, advances] = await Promise.all([
      db.select({ leadId: schema.whatsappMessages.leadId, direction: schema.whatsappMessages.direction, senderRole: schema.whatsappMessages.senderRole, sentAt: schema.whatsappMessages.sentAt, body: schema.whatsappMessages.body })
        .from(schema.whatsappMessages)
        .where(and(
          eq(schema.whatsappMessages.tenantId, tenantId),
          inArray(schema.whatsappMessages.leadId, ids),
          inArray(schema.whatsappMessages.direction, ["incoming", "inbound", "outgoing", "outbound"]),
          gte(schema.whatsappMessages.sentAt, since),
          lte(schema.whatsappMessages.sentAt, now),
        )),
      db.select({ leadId: schema.leadTasks.leadId, dueAt: sql<Date | null>`max(${schema.leadTasks.dueAt})` })
        .from(schema.leadTasks)
        .where(and(eq(schema.leadTasks.tenantId, tenantId), inArray(schema.leadTasks.leadId, ids), isNull(schema.leadTasks.completedAt), isNotNull(schema.leadTasks.dueAt)))
        .groupBy(schema.leadTasks.leadId),
      db.select({ leadId: schema.leadStageHistory.leadId, toStatus: schema.leadStageHistory.toStatus, changedAt: schema.leadStageHistory.changedAt })
        .from(schema.leadStageHistory)
        .where(and(eq(schema.leadStageHistory.tenantId, tenantId), inArray(schema.leadStageHistory.leadId, ids), notInArray(schema.leadStageHistory.toStatus, ["new", "distributed", "in_contact"]))),
    ]);
    const historyByLead = new Map<string, { toStatus: string; changedAt: Date }[]>();
    for (const row of advances) {
      const list = historyByLead.get(row.leadId) ?? [];
      list.push({ toStatus: row.toStatus, changedAt: new Date(row.changedAt) });
      historyByLead.set(row.leadId, list);
    }
    const byLead = new Map<string, AutoRuleConversationMessage[]>();
    for (const message of recentMessages) {
      if (!message.leadId || !message.sentAt) continue;
      const list = byLead.get(message.leadId) ?? [];
      list.push({ direction: message.direction, senderRole: message.senderRole, sentAt: new Date(message.sentAt), body: message.body });
      byLead.set(message.leadId, list);
    }
    const followUpByLead = new Map(followUps.map((row) => [row.leadId, row.dueAt ? new Date(row.dueAt) : null]));
    for (const id of ids) {
      // Avançou de etapa depois de cair para o corretor (mesmo que tenha voltado): não é cliente sem resposta.
      if (stageAdvancedSince(historyByLead.get(id) ?? [], milestones.get(id) ?? null)) {
        bump(selection.skipped, "advanced_stage");
        milestones.delete(id);
        continue;
      }
      const reason = autoRuleConversationSkip({ messages: byLead.get(id) ?? [], openFollowUpAt: followUpByLead.get(id) ?? null, now });
      if (!reason) continue;
      bump(selection.skipped, reason);
      milestones.delete(id);
    }
  }
  // Proteção de frequência (10/12/2026): uma conversa por vez, 3 dias úteis entre aberturas, no máximo 3 em 30 dias,
  // espera 4 h depois de conversa com o corretor e 24 h depois de outra mensagem automática. Só adia, nunca descarta.
  if (milestones.size) {
    const ids = [...milestones.keys()];
    const [openings, exchanges, automations] = await Promise.all([
      db.select({ leadId: schema.postSaleSurveys.leadId, createdAt: schema.postSaleSurveys.createdAt, sentAt: schema.postSaleSurveys.sentAt, status: schema.postSaleSurveys.status, reminderAt: schema.postSaleSurveys.reminderSentAt })
        .from(schema.postSaleSurveys)
        .where(and(eq(schema.postSaleSurveys.tenantId, tenantId), inArray(schema.postSaleSurveys.leadId, ids), gte(schema.postSaleSurveys.createdAt, new Date(now.getTime() - 30 * 86_400_000)))),
      db.select({ leadId: schema.whatsappMessages.leadId, at: sql<Date | null>`max(${schema.whatsappMessages.sentAt})` })
        .from(schema.whatsappMessages)
        .where(and(
          eq(schema.whatsappMessages.tenantId, tenantId),
          inArray(schema.whatsappMessages.leadId, ids),
          gte(schema.whatsappMessages.sentAt, new Date(now.getTime() - FREQUENCY_LIMITS.brokerTalkingHours * 3_600_000)),
          lte(schema.whatsappMessages.sentAt, now),
          sql`(${schema.whatsappMessages.direction} in ('incoming', 'inbound') or (${schema.whatsappMessages.direction} in ('outgoing', 'outbound') and coalesce(${schema.whatsappMessages.senderRole}, '') not in ('assistant', 'system')))`,
        ))
        .groupBy(schema.whatsappMessages.leadId),
      db.select({ leadId: schema.whatsappMessages.leadId, at: sql<Date | null>`max(${schema.whatsappMessages.sentAt})` })
        .from(schema.whatsappMessages)
        .where(and(
          eq(schema.whatsappMessages.tenantId, tenantId),
          inArray(schema.whatsappMessages.leadId, ids),
          gte(schema.whatsappMessages.sentAt, new Date(now.getTime() - FREQUENCY_LIMITS.otherCadenceHours * 3_600_000)),
          lte(schema.whatsappMessages.sentAt, now),
          inArray(schema.whatsappMessages.direction, ["outgoing", "outbound"]),
          inArray(schema.whatsappMessages.senderRole, ["assistant", "system"]),
        ))
        .groupBy(schema.whatsappMessages.leadId),
    ]);
    const openingsByLead = new Map<string, FrequencyOpening[]>();
    for (const row of openings) {
      const list = openingsByLead.get(row.leadId) ?? [];
      list.push({ at: new Date(row.sentAt ?? row.createdAt), status: row.status, reminderAt: row.reminderAt ? new Date(row.reminderAt) : null });
      openingsByLead.set(row.leadId, list);
    }
    const exchangeByLead = new Map(exchanges.filter((row) => row.leadId && row.at).map((row) => [row.leadId!, new Date(row.at!)]));
    const automationByLead = new Map(automations.filter((row) => row.leadId && row.at).map((row) => [row.leadId!, new Date(row.at!)]));
    // Pesquisa de pós-venda também sai como mensagem automática: não conta como "outra cadência".
    for (const id of ids) {
      const ownOpenings = openingsByLead.get(id) ?? [];
      const lastOwn = ownOpenings.reduce<number>((latest, opening) => Math.max(latest, opening.at.getTime(), opening.reminderAt?.getTime() ?? 0), 0);
      const automation = automationByLead.get(id) ?? null;
      const block = frequencyBlock({
        now,
        openings: ownOpenings,
        lastExchangeAt: exchangeByLead.get(id) ?? null,
        lastOtherAutomationAt: automation && Math.abs(automation.getTime() - lastOwn) > 5 * 60_000 ? automation : null,
        closing: settings.key === "C2",
      });
      if (!block) continue;
      bump(selection.skipped, block);
      milestones.delete(id);
    }
  }
  const eligibleIds = [...milestones.keys()];
  for (let index = 0; index < eligibleIds.length; index += AUDIENCE_CHUNK) {
    const chunk = eligibleIds.slice(index, index + AUDIENCE_CHUNK);
    const preview = await resolvePostSaleAudience(input.context, { kind: "leadIds", leadIds: chunk }, now, { cooldownDays: 0, failedOpeningGraceDays: AUTO_RULE_LIMITS.failedOpeningGraceDays, humanActiveHours: FREQUENCY_LIMITS.brokerTalkingHours, acceptPackTemplates: true });
    for (const [reason, count] of Object.entries(preview.excluded) as Array<[PostSaleExclusionReason, number]>) {
      if (count > 0) bump(selection.excluded, reason, count);
    }
    for (const recipient of preview.recipients) selection.recipients.push({ ...recipient, milestoneAt: milestones.get(recipient.leadId)!, leadStatus: leadStatuses.get(recipient.leadId) ?? "" });
  }
  selection.recipients.sort((a, b) => a.milestoneAt.getTime() - b.milestoneAt.getTime());
  return selection;
}

/** Limite da empresa por dia (25/11): o que o diretor escolheu, ou o padrão. */
export async function loadTenantAutoDailyLimit(tenantId: string) {
  return parseTenantAutoDailyLimit(await getSystemSetting(postSaleAutoDailyLimitKey(tenantId)).catch(() => null));
}

/** Quantas conversas a régua já abriu no dia de envio, por regra (campanhas do dia). */
async function usageForDay(tenantId: string, sendDay: string) {
  const campaignIds = AUTO_RULE_KEYS.map((key) => autoRuleCampaignId(tenantId, key, sendDay));
  const rows = await getDatabase().select({ ruleKey: schema.postSaleSurveys.ruleKey, total: sql<number>`count(*)::int` })
    .from(schema.postSaleSurveys)
    .where(and(eq(schema.postSaleSurveys.tenantId, tenantId), inArray(schema.postSaleSurveys.campaignId, campaignIds), inArray(schema.postSaleSurveys.status, COUNTED_STATUSES)))
    .groupBy(schema.postSaleSurveys.ruleKey);
  const byRule = new Map<string, number>(rows.map((row) => [row.ruleKey ?? "", Number(row.total)]));
  return { byRule, total: [...byRule.values()].reduce((sum, value) => sum + value, 0) };
}

async function ensureAutoCampaign(tenantId: string, key: AutoRuleKey, sendDay: string, createdBy: string, now: Date) {
  const id = autoRuleCampaignId(tenantId, key, sendDay);
  const [year, month, day] = sendDay.split("-");
  await getDatabase().insert(schema.postSaleCampaigns).values({
    id,
    tenantId,
    name: `${key} ${AUTO_RULE_DEFINITIONS[key].label} ${day}/${month}/${year}`,
    audience: { kind: "rule", ruleKey: key, sendDay },
    kind: "auto",
    ruleKey: key,
    openingMessage: POST_SALE_WAHA_OPENING_DEFAULT,
    createdBy,
    status: "running",
    totals: {},
    createdAt: now,
    startedAt: now,
  }).onConflictDoNothing();
  return id;
}

type AutoSurveyState = { rule?: string; opening?: string; variables?: string[]; templateName?: string };

/** Modelos do pacote aprovados (e iguais ao texto do pacote) em cada número Meta da empresa. */
async function loadApprovedPackTouches(tenantId: string) {
  const db = getDatabase();
  const [channels, templates] = await Promise.all([
    db.select({ id: schema.communicationChannels.id, wabaId: schema.communicationChannels.wabaId }).from(schema.communicationChannels).where(eq(schema.communicationChannels.tenantId, tenantId)),
    db.select({
      wabaId: schema.metaWhatsAppTemplates.wabaId,
      name: schema.metaWhatsAppTemplates.name,
      status: schema.metaWhatsAppTemplates.status,
      language: schema.metaWhatsAppTemplates.language,
      category: schema.metaWhatsAppTemplates.category,
      bodyText: schema.metaWhatsAppTemplates.bodyText,
      variables: schema.metaWhatsAppTemplates.variablesJson,
      buttons: schema.metaWhatsAppTemplates.buttonsJson,
    }).from(schema.metaWhatsAppTemplates).where(and(eq(schema.metaWhatsAppTemplates.tenantId, tenantId), inArray(schema.metaWhatsAppTemplates.name, POST_SALE_TEMPLATE_PACK.map((template) => template.name)))),
  ]);
  const byWaba = new Map<string, Set<PostSaleTouch>>();
  for (const template of POST_SALE_TEMPLATE_PACK) {
    for (const row of templates.filter((item) => item.name === template.name)) {
      if (postSalePackStatus(template, row) !== "approved") continue;
      const set = byWaba.get(row.wabaId) ?? new Set<PostSaleTouch>();
      set.add(template.touch);
      byWaba.set(row.wabaId, set);
    }
  }
  return new Map(channels.map((channel) => [channel.id, channel.wabaId ? byWaba.get(channel.wabaId) ?? new Set<PostSaleTouch>() : new Set<PostSaleTouch>()]));
}

/**
 * Abertura da C1 (R1 desde 10/12/2026): a mensagem da etapa do lead, já com a pergunta. No Meta só sai o modelo
 * aprovado naquele número (variante da etapa, senão a de contato); sem nenhum, volta para a apresentação antiga.
 */
export function chooseC1Opening(input: { channelType: "meta" | "waha"; leadStatus: string; approved: ReadonlySet<PostSaleTouch> | undefined; rule?: AutoRuleKey }): OpeningTouch | null {
  // C2: só o modelo de fechamento; sem ele aprovado no número, sai a apresentação antiga e a conversa pergunta depois.
  if (input.rule === "C2") return input.channelType === "waha" || input.approved?.has("C2") ? "C2" : null;
  const wanted = c1TouchForStatus(input.leadStatus) ?? "C1_contato";
  if (input.channelType === "waha") return wanted;
  if (input.approved?.has(wanted)) return wanted;
  return input.approved?.has("C1_contato") ? "C1_contato" : null;
}

/**
 * Recuperação (igual à R0): survey automático gravado como "queued" sem mensagem na fila quer dizer que
 * o processo parou entre a gravação e o envio. Depois de 2 min tenta de novo com a mesma chave do outbox
 * (nunca uma segunda mensagem); sem canal, sem texto ou com mais de 2 dias, marca como "failed" e libera o lead.
 */
async function recoverStuckAutoSurveys(now: Date) {
  const db = getDatabase();
  const stuck = await db.select({
    id: schema.postSaleSurveys.id,
    tenantId: schema.postSaleSurveys.tenantId,
    campaignId: schema.postSaleSurveys.campaignId,
    leadId: schema.postSaleSurveys.leadId,
    phone: schema.postSaleSurveys.phone,
    channelType: schema.postSaleSurveys.channelType,
    channelRef: schema.postSaleSurveys.channelRef,
    createdAt: schema.postSaleSurveys.createdAt,
    answers: schema.postSaleSurveys.answers,
  }).from(schema.postSaleSurveys).where(and(
    inArray(schema.postSaleSurveys.ruleKey, [...AUTO_RULE_KEYS]),
    eq(schema.postSaleSurveys.status, "queued"),
    isNull(schema.postSaleSurveys.outboundId),
    lt(schema.postSaleSurveys.createdAt, new Date(now.getTime() - 2 * 60_000)),
  )).limit(30);
  let retried = 0;
  let released = 0;
  const { sendAt } = autoRuleSchedule(now);
  for (const survey of stuck) {
    const release = async (reason: string) => {
      await db.update(schema.postSaleSurveys).set({ status: "failed", skipReason: reason })
        .where(and(eq(schema.postSaleSurveys.id, survey.id), eq(schema.postSaleSurveys.tenantId, survey.tenantId), eq(schema.postSaleSurveys.status, "queued"), isNull(schema.postSaleSurveys.outboundId)));
      released += 1;
    };
    const state = ((survey.answers as { auto?: AutoSurveyState } | null)?.auto ?? {}) as AutoSurveyState;
    if (now.getTime() - survey.createdAt.getTime() > 2 * 86_400_000) { await release("envio interrompido; régua antiga demais para reenviar"); continue; }
    if (!survey.channelType || !survey.channelRef) { await release("envio interrompido; canal indisponível"); continue; }
    try {
      const requestedBy = await resolveSystemUserId(survey.tenantId);
      const idempotencyKey = `post-sale:${survey.campaignId}:${survey.leadId}`;
      let outbound: { id: string; status: string };
      if (survey.channelType === "waha") {
        if (!state.opening) { await release("envio interrompido; texto de abertura indisponível"); continue; }
        outbound = await enqueuePostSaleSurveyWahaMessage({ tenantId: survey.tenantId, leadId: survey.leadId, wahaNumberId: survey.channelRef, destinationPhone: survey.phone, body: state.opening, requestedBy, idempotencyKey, scheduledAt: sendAt });
      } else {
        if (!Array.isArray(state.variables) || state.variables.length !== 3) { await release("envio interrompido; variáveis do template indisponíveis"); continue; }
        outbound = await enqueueMetaTemplateMessage({ tenantId: survey.tenantId, channelId: survey.channelRef, recipientType: "lead", recipientId: survey.leadId, destinationPhone: survey.phone, purpose: "postSaleSurvey", variables: state.variables, requestedBy, idempotencyKey, scheduledAt: sendAt, requireApprovedMetaTemplate: true, templateName: state.templateName ?? POST_SALE_META_TEMPLATE.name, strictSourceChannel: true });
      }
      const failed = ["failed", "cancelled", "expired", "skipped"].includes(outbound.status);
      await db.update(schema.postSaleSurveys).set({ outboundId: outbound.id, ...(failed ? { status: "failed", skipReason: "falha ao reenviar a abertura" } : {}) })
        .where(and(eq(schema.postSaleSurveys.id, survey.id), eq(schema.postSaleSurveys.tenantId, survey.tenantId)));
      retried += 1;
    } catch (error) {
      console.warn("[post-sale-auto] recovery_failed", { tenantId: survey.tenantId, surveyId: survey.id, error: error instanceof Error ? error.message.slice(0, 160) : "unknown" });
      await release("envio interrompido; canal indisponível");
    }
  }
  return { retried, released };
}

/** O job roda a cada 5 min (cliente aguardando); a régua só a cada 15 min: minutos 0 a 4 de cada quarto de hora. */
export function isAutoRuleSlot(now: Date) {
  return now.getUTCMinutes() % 15 < 5;
}

/**
 * Motor da régua automática (Fase 4). Roda dentro do job /api/internal/jobs/customer-waiting, a cada
 * 15 min. Para cada empresa com regra ligada: seleciona, aplica limites (regra, piloto e empresa) e
 * enfileira a abertura pelo canal de origem. Fora do horário comercial só agenda para a abertura
 * seguinte. Idempotente: campanha por empresa, regra e dia; survey por lead, regra e marco; chave do
 * outbox `post-sale:<campanha>:<lead>`. Sem nota na linha do tempo do lead (o corretor não vê).
 */
export async function runPostSaleAutoSweep(now = new Date(), options: { force?: boolean; budgetMs?: number } = {}): Promise<PostSaleAutoSweepResult> {
  const empty: PostSaleAutoSweepResult = { tenants: 0, started: 0, rules: {}, alreadyStarted: 0, enqueueFailed: 0, scheduled: false };
  if (!options.force && !isAutoRuleSlot(now)) return { ...empty, skipped: "slot" };
  if (await getFeatureFlag(FEATURE_FLAGS.POST_SALE_AUDIT).catch(() => "false") !== "true") return { ...empty, skipped: "flag" };
  const deadline = Date.now() + (options.budgetMs ?? 40_000);
  const leased = await withJobLease("post-sale-auto", 100_000, async () => {
    const result: PostSaleAutoSweepResult = { ...empty, rules: {} };
    const recovered = await recoverStuckAutoSurveys(now).catch(() => null);
    if (recovered && (recovered.retried || recovered.released)) result.recovered = recovered;
    const tenantIds = await loadTenantsWithEnabledAutoRules();
    for (const tenantId of tenantIds) {
      if (Date.now() > deadline) { result.budgetExhausted = true; break; }
      result.tenants += 1;
      await runTenant(tenantId, now, deadline, result).catch((error) => console.error("[post-sale-auto] tenant_failed", { tenantId, error: error instanceof Error ? error.message.slice(0, 160) : "unknown" }));
    }
    return result;
  });
  return leased.acquired ? leased.value : { ...empty, lease: "busy" };
}

/**
 * Envio forçado pelo diretor (24/11): uma regra para os leads cujo marco caiu num dia (ex.: R1 de todos
 * os aceitos ontem), sem o limite diário. Mesmo seletor, filtros, canal, texto e idempotência do motor:
 * quem já recebeu não recebe de novo. O que sai conta no uso do dia, então o motor não soma outro lote.
 */
export async function forcePostSaleAutoRuleForMilestoneDay(input: { tenantId: string; key: AutoRuleKey; milestoneDay: string; now?: Date }) {
  const now = input.now ?? new Date();
  const result: PostSaleAutoSweepResult = { tenants: 1, started: 0, rules: {}, alreadyStarted: 0, enqueueFailed: 0, scheduled: false };
  const leased = await withJobLease("post-sale-auto", 300_000, async () => {
    await runTenant(input.tenantId, now, Date.now() + 240_000, result, { keys: [input.key], milestoneDay: input.milestoneDay, ignoreLimits: true });
    return result;
  });
  return leased.acquired ? leased.value : { ...result, lease: "busy" as const };
}

type RunTenantFilter = { keys?: AutoRuleKey[]; milestoneDay?: string; ignoreLimits?: boolean };

async function runTenant(tenantId: string, now: Date, deadline: number, result: PostSaleAutoSweepResult, filter: RunTenantFilter = {}) {
  const db = getDatabase();
  const [tenant] = await db.select({ name: schema.tenants.name, status: schema.tenants.status }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).limit(1);
  if (!tenant || tenant.status !== "active") return;
  const state = await loadAutoRules(tenantId);
  const enabled = state.rules.filter((rule) => rule.enabled && (!filter.keys || filter.keys.includes(rule.key)));
  if (!state.ready || !enabled.length) return;
  const { sendAt, sendDay } = autoRuleSchedule(now);
  result.scheduled ||= Boolean(sendAt);
  const usage = await usageForDay(tenantId, sendDay);
  const tenantDailyLimit = await loadTenantAutoDailyLimit(tenantId);
  let usedByTenant = usage.total;
  if (!filter.ignoreLimits && usedByTenant >= tenantDailyLimit) return;
  const systemUserId = await resolveSystemUserId(tenantId);
  const context = tenantWideContext(tenantId, systemUserId);
  const [config] = await db.select({ assistantName: schema.aiQualificationConfigs.assistantName }).from(schema.aiQualificationConfigs).where(eq(schema.aiQualificationConfigs.tenantId, tenantId)).limit(1);
  const companyName = tenant.name?.trim() || "nossa equipe";
  const assistantName = config?.assistantName?.trim() || "equipe de qualidade";

  // 1) Seleciona todas as regras ligadas. 2) Divide as vagas do dia entre elas (25/11: antes a R1 ocupava tudo).
  // 3) Envia cada regra até a parte dela.
  const planned: Array<{ settings: AutoRuleSettings; selection: AutoRuleSelection; stats: { candidates: number; eligible: number; started: number; limitReached: boolean } }> = [];
  for (const settings of enabled) {
    if (Date.now() > deadline) { result.budgetExhausted = true; break; }
    const usedByRule = usage.byRule.get(settings.key) ?? 0;
    const stats = { candidates: 0, eligible: 0, started: 0, limitReached: false };
    result.rules[settings.key] = stats;
    if (!filter.ignoreLimits && autoRuleRemainingCapacity({ settings, usedByRule, usedByTenant, tenantDailyLimit }) <= 0) { stats.limitReached = true; continue; }
    const selection = await selectAutoRuleRecipients({ tenantId, settings, sendDay, now, context });
    if (filter.milestoneDay) selection.recipients = selection.recipients.filter((recipient) => saoPauloDateKey(recipient.milestoneAt) === filter.milestoneDay);
    stats.candidates = selection.candidates;
    stats.eligible = selection.recipients.length;
    if (selection.recipients.length) planned.push({ settings, selection, stats });
  }
  const quotas = allocateAutoRuleQuotas(tenantDailyLimit - usedByTenant, planned.map(({ settings, selection }) => ({
    key: settings.key,
    wanted: Math.min(selection.recipients.length, Math.max(0, effectiveAutoRuleDailyLimit(settings) - (usage.byRule.get(settings.key) ?? 0))),
  })));

  // Um lead, uma abertura por rodada (02/12/2026, caso Ruan Bruno): as regras são selecionadas antes de qualquer envio,
  // então o mesmo lead podia sair na R1 (aceite novo) e na R2 (aceite antigo). Vale a 1ª regra da lista.
  const startedLeads = new Set<string>();
  // C2 primeiro (10/12/2026, "um toque engole o outro"): o lead em fechamento recebe a confirmação de fechamento, não a de contato.
  planned.sort((a, b) => Number(b.settings.key === "C2") - Number(a.settings.key === "C2"));
  const approvedPack = planned.some(({ settings }) => settings.key === "R1" || settings.key === "C2") ? await loadApprovedPackTouches(tenantId) : new Map<string, Set<PostSaleTouch>>();
  for (const { settings, selection, stats } of planned) {
    if (Date.now() > deadline) { result.budgetExhausted = true; return; }
    let usedByRule = usage.byRule.get(settings.key) ?? 0;
    let quotaLeft = filter.ignoreLimits ? Number.POSITIVE_INFINITY : quotas.get(settings.key) ?? 0;
    if (quotaLeft <= 0) { stats.limitReached = true; continue; }
    const brokerIds = [...new Set(selection.recipients.map((recipient) => recipient.brokerId))];
    const brokers = await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, brokerIds));
    const brokerNames = new Map(brokers.map((broker) => [broker.id, firstName(broker.name)]));
    let campaignId: string | null = null;

    for (const recipient of selection.recipients) {
      if (Date.now() > deadline) { result.budgetExhausted = true; return; }
      if (startedLeads.has(recipient.leadId)) { result.alreadyStarted += 1; continue; }
      if (!filter.ignoreLimits && (quotaLeft <= 0 || autoRuleRemainingCapacity({ settings, usedByRule, usedByTenant, tenantDailyLimit }) <= 0)) { stats.limitReached = true; break; }
      campaignId ??= await ensureAutoCampaign(tenantId, settings.key, sendDay, systemUserId, now);
      const surveyId = autoRuleSurveyId(tenantId, recipient.leadId, settings.key, recipient.milestoneAt);
      const brokerName = brokerNames.get(recipient.brokerId) ?? "nosso corretor";
      const touch = settings.key === "R1" || settings.key === "C2" ? chooseC1Opening({ channelType: recipient.channelType, leadStatus: recipient.leadStatus, approved: approvedPack.get(recipient.channelRef), rule: settings.key }) : null;
      const touchState = touch ? touchOpeningState(touch, brokerName) : null;
      const opening = touch
        ? renderTouchText(touch, { lead: firstName(recipient.name), company: companyName, broker: brokerName })
        : renderPostSaleOpeningMessage(POST_SALE_WAHA_OPENING_DEFAULT, { nome: firstName(recipient.name), assistente: assistantName, empresa: companyName, corretor: brokerName });
      const variables = [firstName(recipient.name), companyName, brokerName];
      const templateName = touch ? postSalePackTemplate(touch).name : POST_SALE_META_TEMPLATE.name;
      const [inserted] = await db.insert(schema.postSaleSurveys).values({
        id: surveyId,
        tenantId,
        campaignId,
        leadId: recipient.leadId,
        brokerId: recipient.brokerId,
        phone: recipient.phone,
        status: "queued",
        step: touchState?.step ?? 0,
        // Texto, variáveis e modelo guardados para a recuperação reenviar exatamente a mesma abertura. Na C1 a mensagem
        // já fez a pergunta: a conversa começa na etapa dela, no roteiro da variante (R1 contato, R2 cotação e decisão).
        answers: {
          auto: { rule: settings.key, milestone: AUTO_RULE_DEFINITIONS[settings.key].milestone, milestoneAt: recipient.milestoneAt.toISOString(), sendDay, opening, variables, templateName, ...(touch && touchState ? { touch, script: touchState.script } : {}) },
          ...(touchState ? { lastQuestion: touchState.question } : {}),
        },
        channelType: recipient.channelType,
        channelRef: recipient.channelRef,
        ruleKey: settings.key,
        createdAt: now,
      }).onConflictDoNothing().returning({ id: schema.postSaleSurveys.id });
      if (!inserted) { result.alreadyStarted += 1; continue; }
      startedLeads.add(recipient.leadId);
      usedByRule += 1;
      usedByTenant += 1;
      quotaLeft -= 1;

      const idempotencyKey = `post-sale:${campaignId}:${recipient.leadId}`;
      try {
        const outbound = recipient.channelType === "waha"
          ? await enqueuePostSaleSurveyWahaMessage({ tenantId, leadId: recipient.leadId, wahaNumberId: recipient.channelRef, destinationPhone: recipient.phone, body: opening, requestedBy: systemUserId, idempotencyKey, scheduledAt: sendAt })
          : await enqueueMetaTemplateMessage({ tenantId, channelId: recipient.channelRef, recipientType: "lead", recipientId: recipient.leadId, destinationPhone: recipient.phone, purpose: "postSaleSurvey", variables, requestedBy: systemUserId, idempotencyKey, scheduledAt: sendAt, requireApprovedMetaTemplate: true, templateName, strictSourceChannel: true });
        const failed = ["failed", "cancelled", "expired"].includes(outbound.status);
        await db.update(schema.postSaleSurveys).set({
          outboundId: outbound.id,
          ...(failed ? { status: "failed", skipReason: "falha ao enfileirar o canal de origem" } : outbound.status === "skipped" ? { status: "skipped", skipReason: "número de origem indisponível" } : {}),
        }).where(and(eq(schema.postSaleSurveys.id, surveyId), eq(schema.postSaleSurveys.tenantId, tenantId)));
        if (failed || outbound.status === "skipped") {
          usedByRule -= 1;
          usedByTenant -= 1;
          quotaLeft += 1;
          result.enqueueFailed += 1;
          continue;
        }
      } catch (error) {
        const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code) : "";
        const reason = code === "FIRST_CONTACT_TEMPLATE_UNAVAILABLE" ? "template de pós-venda ainda não aprovado" : "número de origem indisponível";
        await db.update(schema.postSaleSurveys).set({ status: "skipped", skipReason: reason })
          .where(and(eq(schema.postSaleSurveys.id, surveyId), eq(schema.postSaleSurveys.tenantId, tenantId), isNull(schema.postSaleSurveys.outboundId)));
        console.warn("[post-sale-auto] enqueue_failed", { tenantId, leadId: recipient.leadId, rule: settings.key, error: error instanceof Error ? error.message.slice(0, 160) : "unknown" });
        usedByRule -= 1;
        usedByTenant -= 1;
        quotaLeft += 1;
        result.enqueueFailed += 1;
        continue;
      }

      await db.update(schema.postSaleCampaigns).set({
        totals: sql`jsonb_set(coalesce(${schema.postSaleCampaigns.totals}, '{}'::jsonb), '{queued}', to_jsonb(coalesce((${schema.postSaleCampaigns.totals}->>'queued')::int, 0) + 1))`,
      }).where(and(eq(schema.postSaleCampaigns.id, campaignId), eq(schema.postSaleCampaigns.tenantId, tenantId)));
      // Sem nota na linha do tempo: o corretor lê a linha do tempo (mesma regra da R0). A auditoria guarda o rastro.
      await db.insert(schema.auditLogs).values({
        id: randomUUID(),
        userId: systemUserId,
        entidade: "lead",
        entidadeId: recipient.leadId,
        acao: "post_sale.auto.started",
        metadata: { surveyId, campaignId, ruleKey: settings.key, milestoneAt: recipient.milestoneAt.toISOString(), sendDay, channelType: recipient.channelType, scheduled: Boolean(sendAt) },
        createdAt: now,
      });
      stats.started += 1;
      result.started += 1;
    }
  }
}

export type AutoRulePreview = {
  key: AutoRuleKey;
  sendDay: string;
  candidates: number;
  eligible: number;
  wouldSend: number;
  limit: number;
  skipped: Array<{ reason: string; count: number }>;
  excluded: Array<{ reason: string; count: number }>;
};

/**
 * Prévia "amanhã sairiam N mensagens": roda o seletor para o próximo dia útil com as configurações
 * em edição (como se a regra estivesse ligada) e aplica o limite do dia. Não grava nada.
 */
export async function previewAutoRule(context: TenantContext, settings: AutoRuleSettings, now = new Date()): Promise<AutoRulePreview> {
  const sendDay = addBusinessDaysToDateKey(saoPauloDateKey(now), 1);
  const selection = await selectAutoRuleRecipients({ tenantId: context.tenantId, settings, sendDay, now, context, ignoreEnabled: true });
  const limit = Math.min(effectiveAutoRuleDailyLimit(settings), await loadTenantAutoDailyLimit(context.tenantId));
  const ignored: AutoRuleSkipReason[] = ["early", "stale", "disabled"];
  return {
    key: settings.key,
    sendDay,
    candidates: selection.candidates - ignored.reduce((sum, reason) => sum + (selection.skipped[reason] ?? 0), 0),
    eligible: selection.recipients.length,
    wouldSend: Math.min(selection.recipients.length, limit),
    limit,
    skipped: (Object.entries(selection.skipped) as Array<[AutoRuleSkipReason, number]>).filter(([reason, count]) => count > 0 && !ignored.includes(reason)).map(([reason, count]) => ({ reason: AUTO_RULE_SKIP_LABELS[reason], count })),
    excluded: (Object.entries(selection.excluded) as Array<[PostSaleExclusionReason, number]>).filter(([, count]) => count > 0).map(([reason, count]) => ({ reason: reason === "recent_survey" ? `pesquisado nos últimos ${AUTO_RULE_LIMITS.cooldownDays} dias` : POST_SALE_EXCLUSION_LABELS[reason], count })),
  };
}

export type AutoRuleTodayItem = {
  key: AutoRuleKey;
  label: string;
  enabled: boolean;
  /** Dia em que sai (hoje no horário comercial; senão a próxima abertura). */
  sendDay: string;
  /** Já abertas pela regra nesse dia. */
  alreadySent: number;
  /** Prontos para receber agora, antes dos limites. */
  eligible: number;
  /** O que o motor ainda manda nesse dia, com os limites da regra e da empresa. */
  wouldSend: number;
  limit: number;
  /** Prontos por dia do marco (ex.: aceitos em 23/11), para o envio forçado de um dia. */
  byMilestoneDay: Array<{ day: string; count: number }>;
};

/**
 * "O que sai hoje" (24/11): para cada regra ligada, quem está pronto agora e quanto o motor ainda manda no
 * dia, somando o que já saiu. Mesmo seletor do motor. Não grava nada.
 */
export async function previewAutoRulesToday(context: TenantContext, now = new Date()): Promise<{ ready: boolean; sendDay: string; withinHours: boolean; tenantUsed: number; tenantLimit: number; rules: AutoRuleTodayItem[] }> {
  const state = await loadAutoRules(context.tenantId);
  const { sendDay, within } = autoRuleSchedule(now);
  const tenantLimit = await loadTenantAutoDailyLimit(context.tenantId);
  if (!state.ready) return { ready: false, sendDay, withinHours: within, tenantUsed: 0, tenantLimit, rules: [] };
  const usage = await usageForDay(context.tenantId, sendDay);
  const rules: AutoRuleTodayItem[] = [];
  for (const settings of state.rules) {
    const alreadySent = usage.byRule.get(settings.key) ?? 0;
    const limit = Math.min(effectiveAutoRuleDailyLimit(settings), tenantLimit);
    const base: AutoRuleTodayItem = { key: settings.key, label: AUTO_RULE_DEFINITIONS[settings.key].label, enabled: settings.enabled, sendDay, alreadySent, eligible: 0, wouldSend: 0, limit, byMilestoneDay: [] };
    if (!settings.enabled) { rules.push(base); continue; }
    const selection = await selectAutoRuleRecipients({ tenantId: context.tenantId, settings, sendDay, now, context });
    const days = new Map<string, number>();
    for (const recipient of selection.recipients) {
      const day = saoPauloDateKey(recipient.milestoneAt);
      days.set(day, (days.get(day) ?? 0) + 1);
    }
    rules.push({ ...base, eligible: selection.recipients.length, byMilestoneDay: [...days].map(([day, count]) => ({ day, count })).sort((a, b) => b.day.localeCompare(a.day)) });
  }
  // Mesma divisão do motor (25/11): cada regra ligada ganha a parte dela das vagas que sobram no dia.
  const quotas = allocateAutoRuleQuotas(tenantLimit - usage.total, rules.filter((rule) => rule.enabled).map((rule) => {
    const settings = state.rules.find((item) => item.key === rule.key)!;
    return { key: rule.key, wanted: Math.min(rule.eligible, Math.max(0, effectiveAutoRuleDailyLimit(settings) - rule.alreadySent)) };
  }));
  for (const rule of rules) rule.wouldSend = quotas.get(rule.key) ?? 0;
  return { ready: true, sendDay, withinHours: within, tenantUsed: usage.total, tenantLimit, rules };
}

/** Quem volta pelo formulário pode ser perguntado de novo depois disso (a régua usa 30 dias). */
const REENTRY_COOLDOWN_DAYS = 7;

export type ReentryPostSaleResult = { started: true; surveyId: string } | { started: false; reason: string };

/**
 * Lead com corretor que manda outro formulário (07/12/2026): o pós-venda pergunta ao cliente se o corretor entrou
 * em contato. É a mesma abertura da R1 ("Checagem de atendimento"), pelo número da conversa (modelo
 * pos_venda_apresentacao na Meta, texto no WAHA), então a resposta segue o fluxo da R1 e a troca de corretor
 * continua atrás da chave da empresa. Vale com a régua automática desligada, mas respeita as proteções dela:
 * opt-out, conversa de pós-venda recente, conversa em andamento com o corretor e retorno combinado.
 * Conta no limite do dia da R1.
 */
export async function askBrokerContactOnReentry(input: { tenantId: string; leadId: string; now?: Date }): Promise<ReentryPostSaleResult> {
  const now = input.now ?? new Date();
  const { tenantId, leadId } = input;
  if (await getFeatureFlag(FEATURE_FLAGS.POST_SALE_AUDIT).catch(() => "false") !== "true") return { started: false, reason: "o pós-venda está desligado pelo administrador." };
  const db = getDatabase();
  const [lead] = await db.select({ assignedAt: schema.leads.assignedAt }).from(schema.leads)
    .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, tenantId))).limit(1);
  if (!lead) return { started: false, reason: "lead não encontrado." };

  const since = new Date(now.getTime() - AUTO_RULE_PROMISE_DAYS * 86_400_000);
  const [messages, followUp, advances] = await Promise.all([
    db.select({ direction: schema.whatsappMessages.direction, senderRole: schema.whatsappMessages.senderRole, sentAt: schema.whatsappMessages.sentAt, body: schema.whatsappMessages.body })
      .from(schema.whatsappMessages)
      .where(and(eq(schema.whatsappMessages.tenantId, tenantId), eq(schema.whatsappMessages.leadId, leadId), inArray(schema.whatsappMessages.direction, ["incoming", "inbound", "outgoing", "outbound"]), gte(schema.whatsappMessages.sentAt, since), lte(schema.whatsappMessages.sentAt, now))),
    db.select({ dueAt: sql<Date | null>`max(${schema.leadTasks.dueAt})` })
      .from(schema.leadTasks)
      .where(and(eq(schema.leadTasks.tenantId, tenantId), eq(schema.leadTasks.leadId, leadId), isNull(schema.leadTasks.completedAt), isNotNull(schema.leadTasks.dueAt))),
    db.select({ toStatus: schema.leadStageHistory.toStatus, changedAt: schema.leadStageHistory.changedAt })
      .from(schema.leadStageHistory)
      .where(and(eq(schema.leadStageHistory.tenantId, tenantId), eq(schema.leadStageHistory.leadId, leadId), notInArray(schema.leadStageHistory.toStatus, ["new", "distributed", "in_contact"]))),
  ]);
  if (stageAdvancedSince(advances.map((row) => ({ toStatus: row.toStatus, changedAt: new Date(row.changedAt) })), lead.assignedAt ? new Date(lead.assignedAt) : null)) {
    return { started: false, reason: AUTO_RULE_SKIP_LABELS.advanced_stage.toLowerCase() };
  }
  const conversation = autoRuleConversationSkip({
    messages: messages.filter((message) => message.sentAt).map((message) => ({ direction: message.direction, senderRole: message.senderRole, sentAt: new Date(message.sentAt), body: message.body })),
    openFollowUpAt: followUp[0]?.dueAt ? new Date(followUp[0].dueAt) : null,
    now,
  });
  if (conversation) return { started: false, reason: AUTO_RULE_SKIP_LABELS[conversation].toLowerCase() };

  const systemUserId = await resolveSystemUserId(tenantId);
  const preview = await resolvePostSaleAudience(tenantWideContext(tenantId, systemUserId), { kind: "leadIds", leadIds: [leadId] }, now, { cooldownDays: REENTRY_COOLDOWN_DAYS, failedOpeningGraceDays: AUTO_RULE_LIMITS.failedOpeningGraceDays });
  const recipient = preview.recipients[0];
  if (!recipient) {
    const excluded = (Object.entries(preview.excluded) as Array<[PostSaleExclusionReason, number]>).find(([, count]) => count > 0)?.[0];
    return { started: false, reason: excluded ? POST_SALE_EXCLUSION_LABELS[excluded].toLowerCase() : "o lead não pode receber o pós-venda agora." };
  }

  const { sendAt, sendDay } = autoRuleSchedule(now);
  const [tenant] = await db.select({ name: schema.tenants.name }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).limit(1);
  const [config] = await db.select({ assistantName: schema.aiQualificationConfigs.assistantName }).from(schema.aiQualificationConfigs).where(eq(schema.aiQualificationConfigs.tenantId, tenantId)).limit(1);
  const [broker] = await db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, recipient.brokerId)).limit(1);
  const companyName = tenant?.name?.trim() || "nossa equipe";
  const assistantName = config?.assistantName?.trim() || "equipe de qualidade";
  const brokerName = broker?.name?.trim() ? firstName(broker.name) : "nosso corretor";
  const opening = renderPostSaleOpeningMessage(POST_SALE_WAHA_OPENING_DEFAULT, { nome: firstName(recipient.name), assistente: assistantName, empresa: companyName, corretor: brokerName });
  const variables = [firstName(recipient.name), companyName, brokerName];
  const campaignId = await ensureAutoCampaign(tenantId, "R1", sendDay, systemUserId, now);
  const surveyId = autoRuleSurveyId(tenantId, leadId, "R1", now);
  const [inserted] = await db.insert(schema.postSaleSurveys).values({
    id: surveyId,
    tenantId,
    campaignId,
    leadId,
    brokerId: recipient.brokerId,
    phone: recipient.phone,
    status: "queued",
    step: 0,
    answers: { auto: { rule: "R1", milestone: AUTO_RULE_DEFINITIONS.R1.milestone, milestoneAt: now.toISOString(), sendDay, opening, variables, trigger: "reentry" } },
    channelType: recipient.channelType,
    channelRef: recipient.channelRef,
    ruleKey: "R1",
    createdAt: now,
  }).onConflictDoNothing().returning({ id: schema.postSaleSurveys.id });
  if (!inserted) return { started: false, reason: "a pergunta já foi enviada para este formulário." };

  const idempotencyKey = `post-sale:${campaignId}:${leadId}`;
  try {
    const outbound = recipient.channelType === "waha"
      ? await enqueuePostSaleSurveyWahaMessage({ tenantId, leadId, wahaNumberId: recipient.channelRef, destinationPhone: recipient.phone, body: opening, requestedBy: systemUserId, idempotencyKey, scheduledAt: sendAt })
      : await enqueueMetaTemplateMessage({ tenantId, channelId: recipient.channelRef, recipientType: "lead", recipientId: leadId, destinationPhone: recipient.phone, purpose: "postSaleSurvey", variables, requestedBy: systemUserId, idempotencyKey, scheduledAt: sendAt, requireApprovedMetaTemplate: true, templateName: POST_SALE_META_TEMPLATE.name, strictSourceChannel: true });
    const failed = ["failed", "cancelled", "expired"].includes(outbound.status);
    await db.update(schema.postSaleSurveys).set({
      outboundId: outbound.id,
      ...(failed ? { status: "failed", skipReason: "falha ao enfileirar o canal de origem" } : outbound.status === "skipped" ? { status: "skipped", skipReason: "número de origem indisponível" } : {}),
    }).where(and(eq(schema.postSaleSurveys.id, surveyId), eq(schema.postSaleSurveys.tenantId, tenantId)));
    if (failed || outbound.status === "skipped") return { started: false, reason: "o número da conversa não aceitou o envio." };
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code) : "";
    const reason = code === "FIRST_CONTACT_TEMPLATE_UNAVAILABLE" ? "template de pós-venda ainda não aprovado" : "número de origem indisponível";
    await db.update(schema.postSaleSurveys).set({ status: "skipped", skipReason: reason })
      .where(and(eq(schema.postSaleSurveys.id, surveyId), eq(schema.postSaleSurveys.tenantId, tenantId), isNull(schema.postSaleSurveys.outboundId)));
    return { started: false, reason: `${reason}.` };
  }

  await db.update(schema.postSaleCampaigns).set({
    totals: sql`jsonb_set(coalesce(${schema.postSaleCampaigns.totals}, '{}'::jsonb), '{queued}', to_jsonb(coalesce((${schema.postSaleCampaigns.totals}->>'queued')::int, 0) + 1))`,
  }).where(and(eq(schema.postSaleCampaigns.id, campaignId), eq(schema.postSaleCampaigns.tenantId, tenantId)));
  await db.insert(schema.auditLogs).values({
    id: randomUUID(),
    userId: systemUserId,
    entidade: "lead",
    entidadeId: leadId,
    acao: "post_sale.reentry.started",
    metadata: { surveyId, campaignId, ruleKey: "R1", sendDay, channelType: recipient.channelType, scheduled: Boolean(sendAt) },
    createdAt: now,
  });
  return { started: true, surveyId };
}

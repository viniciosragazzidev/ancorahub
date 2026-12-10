import "server-only";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import { getActiveWabaId } from "@/features/communication-channels/message-policy-service";
import { enqueueMetaTemplateMessage, processMetaOutboundBatch } from "@/features/communication-channels/outbound-service";
import { saoPauloHour } from "@/features/qualification-turbo/approaches";
import { companyNameFor } from "@/features/qualification-turbo/service";
import { getSystemSettings } from "@/features/system-settings/queries";
import { getDatabase, schema } from "@/shared/db";
import { withJobLease } from "@/shared/db/job-lease";
import { resolveSystemUserId } from "@/shared/tenant/system-user";

import { inRecoveryHours } from "./cadence-rules";
import { loadReactivationCandidates } from "./reactivation";
import {
  classifyReactivationReply,
  decideReactivation,
  parseReactivationSettings,
  reactivationSecondValue,
  REACTIVATION_TEMPLATES,
  renderReactivationText,
  type ReactivationSettings,
} from "./reactivation-core";
import { getRecoverySettings } from "./settings";
import { touchCostBrl } from "./touch-cost";

const TIME_BUDGET_MS = 30_000;
const SENDS_PER_RUN = 20;
const SETTING_PREFIX = "lead_reactivation.";

export type ReactivationJobResult = { tenants: number; sent: number; failed: number; skipped: number; replies: number; reason?: string };

function rowsOf<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as T[];
}

const spDay = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(date);

/**
 * Reativação de frios (10/12/2026, DEC-197). Roda no job qualification-cadence (Coolify, a cada 2 min), depois da
 * recuperação. DESLIGADA por padrão: só age com a reativação ligada, a conferência jurídica da recuperação registrada
 * e o modelo do grupo aprovado na Meta. Lê as respostas antes de enviar; no máximo 20 envios por run e o limite
 * diário da empresa. Cada toque é reservado em lead_recovery_touches (segmento "reactivation") antes do envio.
 */
export async function runReactivationJob(now = new Date()): Promise<ReactivationJobResult | { skipped: "locked" }> {
  const lease = await withJobLease("lead-reactivation", TIME_BUDGET_MS + 60_000, () => runReactivation(now));
  return lease.acquired ? lease.value : { skipped: "locked" as const };
}

async function runReactivation(now: Date): Promise<ReactivationJobResult> {
  const started = Date.now();
  const result: ReactivationJobResult = { tenants: 0, sent: 0, failed: 0, skipped: 0, replies: 0 };
  const rows = await getSystemSettings().catch(() => []);
  const tenants = rows
    .filter((row) => row.key.startsWith(SETTING_PREFIX))
    .map((row) => ({ tenantId: row.key.slice(SETTING_PREFIX.length), settings: parseReactivationSettings(row.value ?? null) }))
    .filter((row) => row.settings.enabled);
  result.tenants = tenants.length;
  if (!tenants.length) return { ...result, reason: "off" };
  for (const { tenantId, settings } of tenants) {
    try {
      result.replies += await processReplies(tenantId, settings, now);
      if (Date.now() - started > TIME_BUDGET_MS) break;
      const outcome = await sendForTenant(tenantId, settings, now, started);
      result.sent += outcome.sent;
      result.failed += outcome.failed;
      result.skipped += outcome.skipped;
    } catch (error) {
      console.error("[lead-reactivation] tenant_failed", { tenantId, error: error instanceof Error ? error.message.slice(0, 200) : "unknown" });
    }
  }
  return result;
}

async function audit(tenantId: string, leadId: string, acao: string) {
  await getDatabase().insert(schema.auditLogs).values({ id: randomUUID(), userId: await resolveSystemUserId(tenantId), entidade: "lead", entidadeId: leadId, acao, createdAt: new Date() }).catch(() => undefined);
}

async function approvedTemplateNames(tenantId: string) {
  const wabaId = await getActiveWabaId(tenantId);
  if (!wabaId) return new Set<string>();
  const rows = await getDatabase().select({ name: schema.metaWhatsAppTemplates.name }).from(schema.metaWhatsAppTemplates).where(and(
    eq(schema.metaWhatsAppTemplates.tenantId, tenantId),
    eq(schema.metaWhatsAppTemplates.wabaId, wabaId),
    eq(schema.metaWhatsAppTemplates.status, "APPROVED"),
    isNull(schema.metaWhatsAppTemplates.deletedAt),
  ));
  return new Set(rows.map((row) => row.name));
}

async function sendForTenant(tenantId: string, settings: ReactivationSettings, now: Date, started: number) {
  const outcome = { sent: 0, failed: 0, skipped: 0 };
  const recovery = await getRecoverySettings(tenantId);
  // DEC-197: Marketing da reativação só com a conferência jurídica registrada e no horário da recuperação (e a partir das 10h).
  if (!recovery.legalReviewedAt) return outcome;
  if (!inRecoveryHours(now, recovery, null) || saoPauloHour(now) < 10) return outcome;
  const db = getDatabase();
  const [today] = rowsOf<{ count: number }>(await db.execute(sql`
    select count(*)::int as count from lead_recovery_touches
    where tenant_id = ${tenantId} and segment = 'reactivation' and status in ('sent', 'held')
      and (created_at at time zone 'America/Sao_Paulo')::date = ${spDay(now)}::date
  `));
  let budget = Math.min(SENDS_PER_RUN, settings.dailyLimit - (Number(today?.count) || 0));
  if (budget <= 0) return outcome;
  const approved = await approvedTemplateNames(tenantId);
  if (![...Object.values(REACTIVATION_TEMPLATES)].some((template) => approved.has(template.name))) return outcome;
  const empresa = await companyNameFor(tenantId);
  const { candidates, details } = await loadReactivationCandidates(tenantId, now);
  // Quem nunca recebeu vai primeiro; depois quem recebeu há mais tempo.
  candidates.sort((a, b) => (a.lastTouchAt?.getTime() ?? 0) - (b.lastTouchAt?.getTime() ?? 0));
  for (const candidate of candidates) {
    if (budget <= 0 || Date.now() - started > TIME_BUDGET_MS) break;
    const decision = decideReactivation(candidate, settings, now);
    const lead = details.get(candidate.leadId);
    if (!decision.ok) {
      // Grupo de controle: marca uma vez, para medir o efeito (não conta como toque).
      if (decision.reason === "control" && candidate.touches === 0) {
        await db.insert(schema.leadRecoveryTouches).values({ id: randomUUID(), tenantId, leadId: candidate.leadId, segment: "reactivation", step: "r1", attempt: 1, status: "skipped", reason: "control", controlGroup: true })
          .onConflictDoNothing();
      }
      continue;
    }
    const template = REACTIVATION_TEMPLATES[candidate.group];
    if (!lead?.phone || !approved.has(template.name)) {
      outcome.skipped += 1;
      continue;
    }
    const step = `r${candidate.touches + 1}`;
    const touchId = randomUUID();
    const [claimed] = await db.insert(schema.leadRecoveryTouches).values({ id: touchId, tenantId, leadId: candidate.leadId, segment: "reactivation", step, attempt: 1, status: "held", template: template.name, channel: "meta", controlGroup: false })
      .onConflictDoNothing().returning({ id: schema.leadRecoveryTouches.id });
    if (!claimed) continue;
    budget -= 1;
    const nome = lead.name.split(/\s+/)[0] || "Cliente";
    const second = reactivationSecondValue(candidate.group, { brokerName: lead.brokerName, reason: lead.reason });
    const text = renderReactivationText(candidate.group, { nome, corretor: second, motivo: second });
    const sent = await sendTemplate({ tenantId, leadId: candidate.leadId, phone: lead.phone, templateName: template.name, step, variables: [nome, second || empresa, empresa], text });
    await db.update(schema.leadRecoveryTouches).set({ status: sent.ok ? "sent" : "failed", errorCode: sent.ok ? null : sent.errorCode, outboundId: sent.outboundId, messageId: sent.messageId, costBrl: String(sent.ok ? touchCostBrl("marketing", "meta") : 0) })
      .where(and(eq(schema.leadRecoveryTouches.id, touchId), eq(schema.leadRecoveryTouches.tenantId, tenantId)));
    await audit(tenantId, candidate.leadId, sent.ok ? `reactivation.sent:${candidate.group}:${step}` : `reactivation.failed:${candidate.group}:${step}`);
    if (sent.ok) outcome.sent += 1;
    else outcome.failed += 1;
  }
  return outcome;
}

type SendResult = { ok: true; outboundId: string; messageId: string | null } | { ok: false; errorCode: string; outboundId: string | null; messageId: null };

async function sendTemplate(input: { tenantId: string; leadId: string; phone: string; templateName: string; step: string; variables: string[]; text: string }): Promise<SendResult> {
  const db = getDatabase();
  try {
    const queued = await enqueueMetaTemplateMessage({
      tenantId: input.tenantId, recipientType: "lead", recipientId: input.leadId, destinationPhone: input.phone, purpose: "leadQualification",
      variables: input.variables, idempotencyKey: `lead-reactivation:${input.leadId}:${input.step}`, requireApprovedMetaTemplate: true, templateName: input.templateName,
      allowRecoveryMarketing: true,
    });
    await processMetaOutboundBatch(1, input.tenantId, queued.id).catch(() => null);
    const [row] = await db.select({ status: schema.whatsappOutboundMessages.status, errorCode: schema.whatsappOutboundMessages.providerErrorCode, providerMessageId: schema.whatsappOutboundMessages.providerMessageId, channelId: schema.whatsappOutboundMessages.channelId, destinationPhone: schema.whatsappOutboundMessages.destinationPhone })
      .from(schema.whatsappOutboundMessages).where(and(eq(schema.whatsappOutboundMessages.id, queued.id), eq(schema.whatsappOutboundMessages.tenantId, input.tenantId))).limit(1);
    if (row && ["sent", "delivered", "read"].includes(row.status)) {
      await db.insert(schema.whatsappMessages).values({
        id: row.providerMessageId || `reactivation_${input.step}_${input.leadId}`, tenantId: input.tenantId, leadId: input.leadId,
        communicationChannelId: row.channelId ?? undefined, senderRole: "assistant", provider: "meta", phone: row.destinationPhone, direction: "outbound",
        body: input.text, providerStatus: "sent", messageId: row.providerMessageId ?? undefined, sentAt: new Date(),
      }).onConflictDoNothing();
      return { ok: true, outboundId: queued.id, messageId: row.providerMessageId ?? null };
    }
    if (row && ["queued", "pending"].includes(row.status)) {
      // Retida na fila de saída: cancela (poderia sair fora do horário). O toque fica como falha e o lead volta no próximo mês.
      await db.update(schema.whatsappOutboundMessages).set({ status: "cancelled", updatedAt: new Date() })
        .where(and(eq(schema.whatsappOutboundMessages.id, queued.id), eq(schema.whatsappOutboundMessages.tenantId, input.tenantId), inArray(schema.whatsappOutboundMessages.status, ["queued", "pending"])));
      return { ok: false, errorCode: "held", outboundId: queued.id, messageId: null };
    }
    return { ok: false, errorCode: row?.errorCode ?? row?.status ?? "not_sent", outboundId: queued.id, messageId: null };
  } catch (error) {
    return { ok: false, errorCode: error instanceof Error ? error.message.slice(0, 80) : "error", outboundId: null, messageId: null };
  }
}

/**
 * Respostas: a primeira mensagem do cliente depois de cada reativação enviada (até 30 dias). "SAIR" e "Já resolvi"
 * encerram, "Agora não" pausa, o resto é interesse: tarefa para o corretor do lead (se ativo e com "mesmo corretor"
 * ligado); sem corretor, a IA da qualificação já atende a conversa.
 */
async function processReplies(tenantId: string, settings: ReactivationSettings, now: Date) {
  const db = getDatabase();
  const rows = rowsOf<{ id: string; lead_id: string; body: string | null; replied_at: string | Date; lead_name: string | null; corretor_id: string | null; broker_active: boolean }>(await db.execute(sql`
    select t.id, t.lead_id, r.body, r.sent_at as replied_at, l.nome as lead_name, l.corretor_id,
      exists (select 1 from tenant_memberships tm where tm.tenant_id = l.tenant_id and tm.user_id = l.corretor_id and tm.status = 'active') as broker_active
    from lead_recovery_touches t
    join leads l on l.id = t.lead_id and l.tenant_id = t.tenant_id
    join lateral (
      select m.body, m.sent_at from whatsapp_messages m
      where m.tenant_id = t.tenant_id and m.lead_id = t.lead_id and m.direction in ('incoming', 'inbound') and m.sent_at > t.created_at
      order by m.sent_at asc limit 1
    ) r on true
    where t.tenant_id = ${tenantId} and t.segment = 'reactivation' and t.status = 'sent' and t.replied_at is null
      and t.created_at > ${now.toISOString()}::timestamptz - interval '30 days'
    limit 100
  `));
  let handled = 0;
  for (const row of rows) {
    const reply = classifyReactivationReply(row.body);
    const [updated] = await db.update(schema.leadRecoveryTouches).set({ repliedAt: new Date(row.replied_at), reason: reply })
      .where(and(eq(schema.leadRecoveryTouches.id, row.id), eq(schema.leadRecoveryTouches.tenantId, tenantId), isNull(schema.leadRecoveryTouches.repliedAt)))
      .returning({ id: schema.leadRecoveryTouches.id });
    if (!updated) continue;
    handled += 1;
    await audit(tenantId, row.lead_id, `reactivation.reply:${reply}`);
    if (reply !== "wants_help" || !row.corretor_id) continue;
    if (!settings.sameBroker || !row.broker_active) {
      await audit(tenantId, row.lead_id, "reactivation.needs_distribution");
      continue;
    }
    const nome = (row.lead_name ?? "").trim().split(/\s+/)[0] || "o cliente";
    await db.insert(schema.leadTasks).values({
      id: `reactivation-task:${row.id}`,
      tenantId,
      leadId: row.lead_id,
      assignedTo: row.corretor_id,
      createdBy: await resolveSystemUserId(tenantId),
      title: `${nome} quer ver opções de novo`,
      description: `Respondeu à reativação: "${(row.body ?? "").slice(0, 200)}". Chame hoje, a conversa está aberta.`,
      priority: "urgent",
      dueAt: new Date(now.getTime() + 4 * 3_600_000),
    }).onConflictDoNothing();
  }
  return handled;
}

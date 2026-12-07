import "server-only";

import { and, eq, inArray, isNull, or, sql, gte, type SQL } from "drizzle-orm";

import { aiSaleMarkerStatus, readSaleCompleted } from "@/features/conversation-intelligence/sale-detection-core";
import { computeNegotiationLevel, type NegotiationLevel } from "@/features/negotiations/negotiation-model";
import { negotiationTimingSignalSql } from "@/features/negotiations/message-signal";
import { parseAiDetails } from "@/features/negotiations/queries";
import { getMemberProfileWhatsAppStatus } from "@/features/supervisor-workspace/lite-queries";
import type { TenantContext } from "@/shared/auth/types";
import { inContextUnit } from "@/shared/auth/unit-scope";
import { getDatabase, schema } from "@/shared/db";

import {
  asksToPay,
  businessHoursBetween,
  PORTFOLIO_LIMITS,
  portfolioGroup,
  reviewSignal,
  stillChecked,
  type PortfolioGroup,
  type ReviewSignal,
} from "./portfolio-model";
import { listPortfolioChecks } from "./review-store";

export type PortfolioPeriod = "30" | "90" | "all";

export type PortfolioLead = {
  id: string;
  name: string;
  status: string;
  group: PortfolioGroup | null;
  level: NegotiationLevel | null;
  daysAtStage: number | null;
  stageEnteredAt: string | null;
  assignedAt: string | null;
  lastCustomerMessageAt: string | null;
  lastBrokerMessageAt: string | null;
  lastExchangeAt: string | null;
  messageCount: number;
  exchangeStale: boolean;
  ai: ReturnType<typeof parseAiDetails>;
  review: ReviewSignal | null;
  checked: { at: string; byName: string } | null;
};

export type PortfolioWhatsApp =
  | { state: "ok"; lastAt: string | null }
  | { state: "silent"; lastAt: string }
  | { state: "disconnected"; since: string | null }
  | { state: "never" };

export type BrokerPortfolioData = {
  generatedAt: string;
  period: PortfolioPeriod;
  leads: PortfolioLead[];
  whatsapp: PortfolioWhatsApp;
  reviewsReady: boolean;
  counts: Record<PortfolioGroup, number> & { all: number; review: number; cooling: number; closingStale: number };
};

const DAY = 24 * 60 * 60 * 1000;
const ACTIVE = ["new", "distributed", "in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply"] as const;
const PAYMENT_SQL = "(boleto|pix|link de pagamento|dados banc|dados para (o )?pagamento|como (eu )?pago|vou pagar|pagar hoje|posso pagar)";

function iso(value: Date | string | null | undefined) {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function rowsOf<T>(result: unknown) {
  return (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as T[];
}

/** O corretor está no escopo de quem vê: diretor (empresa), gestor (unidades dele), supervisor (equipe dele). */
async function brokerInScope(context: TenantContext, brokerId: string) {
  if (context.role === "director") return true;
  const [member] = await getDatabase().select({ supervisorId: schema.tenantMemberships.supervisorId, branchId: schema.tenantMemberships.branchId })
    .from(schema.tenantMemberships)
    .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.userId, brokerId))).limit(1);
  if (!member) return false;
  if (context.role === "supervisor") return member.supervisorId === context.userId;
  if (context.role === "manager") return true; // os leads abaixo ficam presos às unidades do gestor
  return false;
}

/**
 * Carteira de um corretor (artifact "Carteira do corretor", 07/12/2026): os leads ativos, os convertidos do período,
 * os perdidos recentes que pedem conferência e o estado do WhatsApp dele. Escopo só do contexto autenticado.
 */
export async function getBrokerPortfolio(context: TenantContext, brokerId: string, period: PortfolioPeriod, now = new Date()): Promise<BrokerPortfolioData | null> {
  if (!(context.role === "director" || context.role === "manager" || context.role === "supervisor")) return null;
  if (!(await brokerInScope(context, brokerId))) return null;
  const db = getDatabase();
  const convertedSince = period === "all" ? null : new Date(now.getTime() - Number(period) * DAY);
  const lostSince = new Date(now.getTime() - PORTFOLIO_LIMITS.lostLookbackDays * DAY);

  const statusFilter = or(
    inArray(schema.leads.status, [...ACTIVE]),
    convertedSince ? and(eq(schema.leads.status, "converted"), gte(schema.leads.stageEnteredAt, convertedSince)) : eq(schema.leads.status, "converted"),
    and(eq(schema.leads.status, "lost"), gte(schema.leads.stageEnteredAt, lostSince)),
  ) as SQL;
  const conditions: SQL[] = [
    eq(schema.leads.tenantId, context.tenantId),
    eq(schema.leads.corretorId, brokerId),
    isNull(schema.leads.archivedAt),
    isNull(schema.leads.deletedAt),
    statusFilter,
  ];
  if (context.role === "manager") conditions.push(inContextUnit(schema.leads.branchId, context));

  const leadRows = await db.select({
    id: schema.leads.id,
    name: schema.leads.nome,
    status: schema.leads.status,
    assignedAt: schema.leads.assignedAt,
    stageEnteredAt: schema.leads.stageEnteredAt,
    details: schema.leads.qualificationDetails,
  }).from(schema.leads).where(and(...conditions)).limit(1000);

  const whatsappStatusPromise = getMemberProfileWhatsAppStatus({ tenantId: context.tenantId, memberId: brokerId }).catch(() => null);
  const lastAnyPromise = db.execute(sql`
    select max(m.sent_at) as last_at
    from whatsapp_messages m
    inner join leads l on l.id = m.lead_id
    where m.tenant_id = ${context.tenantId} and l.tenant_id = ${context.tenantId} and l.corretor_id = ${brokerId}
      and m.sent_at >= ${new Date(now.getTime() - 31 * DAY).toISOString()}::timestamptz
      and (m.direction = 'outgoing' or (m.direction = 'outbound' and coalesce(m.sender_role, '') not in ('assistant', 'system')))
      and (m.media_kind is not null or lower(trim(coalesce(m.body, ''))) not in ('', '[text]'))
  `);
  const checksPromise = listPortfolioChecks(context.tenantId, brokerId).catch(() => null);

  const ids = leadRows.map((row) => row.id);
  type MessageStats = { lead_id: string; customer_at: Date | string | null; broker_at: Date | string | null; message_count: number | string; customer_since_broker: number | string; two_way_days: number | string; customer_pdf: boolean | null; customer_image: boolean | null };
  const statsRows = ids.length ? rowsOf<MessageStats>(await db.execute(sql`
    with msgs as (
      select m.lead_id, m.sent_at, m.direction, m.media_kind, m.media_mime_type, m.media_filename,
        (m.direction = 'outgoing' or (m.direction = 'outbound' and coalesce(m.sender_role, '') not in ('assistant', 'system'))) as is_broker,
        to_char(m.sent_at at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as day
      from whatsapp_messages m
      where m.tenant_id = ${context.tenantId}
        and m.lead_id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})
        and ${negotiationTimingSignalSql("m")}
    ), last_broker as (
      select lead_id, max(sent_at) filter (where is_broker) as broker_at from msgs group by lead_id
    ), days as (
      select lead_id, day, bool_or(direction = 'incoming') as has_customer, bool_or(is_broker) as has_broker from msgs
      where sent_at >= ${new Date(now.getTime() - 5 * DAY).toISOString()}::timestamptz group by lead_id, day
    )
    select msgs.lead_id,
      max(msgs.sent_at) filter (where msgs.direction = 'incoming') as customer_at,
      lb.broker_at,
      count(*)::int as message_count,
      count(*) filter (where msgs.direction = 'incoming' and (lb.broker_at is null or msgs.sent_at > lb.broker_at))::int as customer_since_broker,
      (select count(*) from days d where d.lead_id = msgs.lead_id and d.has_customer and d.has_broker)::int as two_way_days,
      bool_or(msgs.direction = 'incoming' and msgs.media_kind = 'document') as customer_pdf,
      bool_or(msgs.direction = 'incoming' and msgs.media_kind = 'image') as customer_image
    from msgs left join last_broker lb on lb.lead_id = msgs.lead_id
    group by msgs.lead_id, lb.broker_at
  `)) : [];
  const stats = new Map(statsRows.map((row) => [row.lead_id, row]));

  // Perdidos recentes: o último pedido de pagamento do cliente nos 2 dias antes de virar perdido.
  const lost = leadRows.filter((row) => row.status === "lost");
  type PaymentRow = { lead_id: string; body: string; sent_at: Date | string };
  const paymentRows = lost.length ? rowsOf<PaymentRow>(await db.execute(sql`
    select distinct on (m.lead_id) m.lead_id, m.body, m.sent_at
    from whatsapp_messages m
    inner join leads l on l.id = m.lead_id
    where m.tenant_id = ${context.tenantId} and l.tenant_id = ${context.tenantId}
      and m.lead_id in (${sql.join(lost.map((row) => sql`${row.id}`), sql`, `)})
      and m.direction = 'incoming'
      and m.sent_at <= l.stage_entered_at
      and m.sent_at >= l.stage_entered_at - interval '${sql.raw(String(PORTFOLIO_LIMITS.lostAfterPaymentDays))} days'
      and lower(coalesce(m.body, '')) ~ ${PAYMENT_SQL}
    order by m.lead_id, m.sent_at desc
  `)) : [];
  const payments = new Map(paymentRows.filter((row) => asksToPay(row.body)).map((row) => [row.lead_id, { text: row.body, at: iso(row.sent_at)! }]));

  const [whatsappStatus, lastAnyResult, checks] = await Promise.all([whatsappStatusPromise, lastAnyPromise, checksPromise]);
  const brokerLastAny = iso(rowsOf<{ last_at: Date | string | null }>(lastAnyResult)[0]?.last_at ?? null);
  const checkerIds = [...new Set((checks ?? []).map((check) => check.checkedBy))];
  const checkerNames = checkerIds.length
    ? new Map((await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, checkerIds))).map((row) => [row.id, row.name ?? "Supervisor"]))
    : new Map<string, string>();

  const leads: PortfolioLead[] = [];
  for (const row of leadRows) {
    const stat = stats.get(row.id);
    const details = (row.details ?? {}) as Record<string, unknown>;
    const rawAi = details.aiIntelligence && typeof details.aiIntelligence === "object" ? details.aiIntelligence as Record<string, unknown> : {};
    const ai = parseAiDetails(rawAi, details.aiLastAnalyzedAt);
    const messageCount = Number(stat?.message_count ?? 0);
    const assessment = computeNegotiationLevel({
      status: row.status,
      stageEnteredAt: row.stageEnteredAt,
      assignedAt: row.assignedAt,
      now,
      lastCustomerMessageAt: stat?.customer_at ?? null,
      lastBrokerMessageAt: stat?.broker_at ?? null,
      twoWayExchangeDaysLast5: Number(stat?.two_way_days ?? 0),
      customerSentPdf: Boolean(stat?.customer_pdf),
      customerSentImage: Boolean(stat?.customer_image),
      hasBrokerMessageEver: stat?.broker_at != null,
      hasAnyMessageEver: messageCount > 0,
      ai,
    });
    const group = portfolioGroup({ status: row.status, level: assessment.level, hasBrokerMessageEver: stat?.broker_at != null, messageCount });
    const sale = readSaleCompleted(rawAi.saleCompleted);
    const signal = reviewSignal({
      status: row.status,
      group,
      stageEnteredAt: row.stageEnteredAt,
      lastCustomerMessageAt: stat?.customer_at ?? null,
      lastBrokerMessageAt: stat?.broker_at ?? null,
      brokerLastAnyMessageAt: brokerLastAny,
      customerMessagesSinceBroker: Number(stat?.customer_since_broker ?? 0),
      aiSale: { status: sale.status, evidence: sale.evidence, marker: aiSaleMarkerStatus(details) ?? null },
      paymentRequestBeforeLost: payments.get(row.id) ?? null,
      now,
    });
    const check = signal ? (checks ?? []).find((item) => item.leadId === row.id && item.reason === signal.reason) ?? null : null;
    const checked = signal && check && stillChecked(check, signal) ? { at: check.checkedAt.toISOString(), byName: checkerNames.get(check.checkedBy) ?? "Supervisor" } : null;
    if (!group && !(signal && !checked)) continue;
    leads.push({
      id: row.id,
      name: row.name,
      status: row.status,
      group,
      level: assessment.level,
      daysAtStage: assessment.daysAtStage,
      stageEnteredAt: iso(row.stageEnteredAt),
      assignedAt: iso(row.assignedAt),
      lastCustomerMessageAt: iso(stat?.customer_at ?? null),
      lastBrokerMessageAt: iso(stat?.broker_at ?? null),
      lastExchangeAt: assessment.lastExchangeAt,
      messageCount,
      exchangeStale: assessment.exchangeStale,
      ai,
      review: signal && !checked ? signal : null,
      checked,
    });
  }

  const counts: BrokerPortfolioData["counts"] = { all: 0, closing: 0, negotiation: 0, converted: 0, nocontact: 0, few: 0, review: 0, cooling: 0, closingStale: 0 };
  for (const lead of leads) {
    if (lead.review) counts.review += 1;
    if (!lead.group || lead.review) continue;
    counts.all += 1;
    counts[lead.group] += 1;
    if (lead.group === "negotiation" && lead.level === "cooling") counts.cooling += 1;
    if (lead.group === "closing" && lead.exchangeStale) counts.closingStale += 1;
  }

  let whatsapp: PortfolioWhatsApp;
  if (whatsappStatus && !whatsappStatus.connected) whatsapp = whatsappStatus.everConnected ? { state: "disconnected", since: whatsappStatus.disconnectedSince } : { state: "never" };
  else if (brokerLastAny && businessHoursBetween(brokerLastAny, now) > PORTFOLIO_LIMITS.whatsappSilentBusinessHours) whatsapp = { state: "silent", lastAt: brokerLastAny };
  else whatsapp = { state: "ok", lastAt: brokerLastAny };

  return { generatedAt: now.toISOString(), period, leads, whatsapp, reviewsReady: checks !== null, counts };
}

/** Para a ação "Marcar como conferido": o lead é deste corretor e está no escopo de quem confere. */
export async function portfolioLeadInScope(context: TenantContext, leadId: string) {
  const conditions: SQL[] = [eq(schema.leads.tenantId, context.tenantId), eq(schema.leads.id, leadId)];
  if (context.role === "manager") conditions.push(inContextUnit(schema.leads.branchId, context));
  const [lead] = await getDatabase().select({ id: schema.leads.id, brokerId: schema.leads.corretorId }).from(schema.leads).where(and(...conditions)).limit(1);
  if (!lead?.brokerId) return null;
  if (!(await brokerInScope(context, lead.brokerId))) return null;
  return { leadId: lead.id, brokerId: lead.brokerId };
}

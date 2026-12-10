import "server-only";

import { and, desc, eq, gte, isNotNull, isNull, ne, or, type SQL } from "drizzle-orm";

import { isPostSaleAlertOpen } from "@/features/post-sale-audit/alert-rules";
import { postSaleRuleLabel } from "@/features/post-sale-audit/auto-rules";
import type { TenantContext } from "@/shared/auth/types";
import { inContextUnit } from "@/shared/auth/unit-scope";
import { getDatabase, schema } from "@/shared/db";

import { loadPostSaleCoverage } from "@/features/post-sale-audit/coverage-queries";
import type { PostSaleCoverage } from "@/features/post-sale-audit/coverage";

import { readPostSaleAnswers, type BrokerPostSaleMessage } from "./post-sale-model";
import type { PortfolioPeriod } from "./queries";

const DAY = 24 * 60 * 60 * 1000;
export const BROKER_POST_SALE_LIMIT = 500;

export type BrokerPostSaleData = {
  generatedAt: string;
  period: PortfolioPeriod;
  messages: BrokerPostSaleMessage[];
  /** true quando bateu no limite e há mensagens mais antigas fora da lista. */
  truncated: boolean;
  /** Faixa Cobertura do corretor (10/12/2026): leads distribuídos a ele no período e a confirmação de cada um. */
  coverage?: (PostSaleCoverage & { truncated: boolean }) | null;
};

function iso(value: Date | string | null | undefined) {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

/** Pós-venda do corretor: diretor, gestor da unidade e, desde 10/12/2026, supervisor da equipe do corretor. */
export function canReadBrokerPostSale(context: TenantContext) {
  return context.role === "director"
    || (context.role === "manager" && Boolean(context.branchId))
    || (context.role === "supervisor" && Boolean(context.supervisorTeamScope));
}

/** Supervisor só lê corretor da própria equipe. */
async function supervisorOwnsBroker(context: TenantContext, brokerId: string) {
  const [member] = await getDatabase().select({ supervisorId: schema.tenantMemberships.supervisorId })
    .from(schema.tenantMemberships)
    .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.userId, brokerId)))
    .limit(1);
  return member?.supervisorId === context.userId;
}

/**
 * Mensagens de pós-contato enviadas aos clientes de um corretor no período (pela data de envio).
 * Fica de fora o R0 (cliente que voltou a escrever): não é pós-contato da empresa e conta à parte no pós-venda.
 */
export async function getBrokerPostSale(context: TenantContext, brokerId: string, period: PortfolioPeriod, now = new Date()): Promise<BrokerPostSaleData | null> {
  if (!canReadBrokerPostSale(context)) return null;
  if (context.role === "supervisor" && !(await supervisorOwnsBroker(context, brokerId))) return null;
  const db = getDatabase();
  const since = period === "all" ? null : new Date(now.getTime() - Number(period) * DAY);
  const conditions: SQL[] = [
    eq(schema.postSaleSurveys.tenantId, context.tenantId),
    eq(schema.postSaleSurveys.brokerId, brokerId),
    isNotNull(schema.postSaleSurveys.sentAt),
    or(isNull(schema.postSaleSurveys.ruleKey), ne(schema.postSaleSurveys.ruleKey, "R0")) as SQL,
    isNull(schema.leads.deletedAt),
  ];
  if (since) conditions.push(gte(schema.postSaleSurveys.sentAt, since));
  if (context.role === "manager") conditions.push(inContextUnit(schema.leads.branchId, context));

  const rows = await db.select({
    id: schema.postSaleSurveys.id,
    leadId: schema.postSaleSurveys.leadId,
    leadName: schema.leads.nome,
    leadStatus: schema.leads.status,
    stageEnteredAt: schema.leads.stageEnteredAt,
    sentAt: schema.postSaleSurveys.sentAt,
    lastReplyAt: schema.postSaleSurveys.lastReplyAt,
    channelType: schema.postSaleSurveys.channelType,
    ruleKey: schema.postSaleSurveys.ruleKey,
    outcome: schema.postSaleSurveys.outcome,
    rating: schema.postSaleSurveys.rating,
    answers: schema.postSaleSurveys.answers,
    alertsHandledAt: schema.postSaleSurveys.alertsHandledAt,
    renderedBody: schema.whatsappOutboundMessages.renderedBody,
    fallbackRenderedBody: schema.whatsappOutboundMessages.fallbackRenderedBody,
    templateName: schema.whatsappOutboundMessages.templateName,
  })
    .from(schema.postSaleSurveys)
    .innerJoin(schema.leads, and(eq(schema.leads.id, schema.postSaleSurveys.leadId), eq(schema.leads.tenantId, schema.postSaleSurveys.tenantId)))
    .leftJoin(schema.whatsappOutboundMessages, and(eq(schema.whatsappOutboundMessages.id, schema.postSaleSurveys.outboundId), eq(schema.whatsappOutboundMessages.tenantId, schema.postSaleSurveys.tenantId)))
    .where(and(...conditions))
    .orderBy(desc(schema.postSaleSurveys.sentAt))
    .limit(BROKER_POST_SALE_LIMIT + 1);

  const messages: BrokerPostSaleMessage[] = rows.slice(0, BROKER_POST_SALE_LIMIT).map((row) => {
    const { contacted, closedAnswer } = readPostSaleAnswers(row.answers);
    const text = row.renderedBody?.trim() || row.fallbackRenderedBody?.trim() || (row.templateName ? `Modelo ${row.templateName}` : null);
    return {
      id: row.id,
      leadId: row.leadId,
      leadName: row.leadName?.trim() || "Cliente sem nome",
      sentAt: iso(row.sentAt)!,
      repliedAt: iso(row.lastReplyAt),
      channel: row.channelType ?? null,
      kindLabel: postSaleRuleLabel(row.ruleKey),
      text,
      contacted,
      closedAnswer,
      rating: row.rating,
      noContact: contacted === false || row.outcome === "no_contact",
      openAlert: isPostSaleAlertOpen({ outcome: row.outcome, rating: row.rating, answers: row.answers, alertsHandledAt: row.alertsHandledAt }),
      leadStatus: row.leadStatus,
      convertedAt: row.leadStatus === "converted" ? iso(row.stageEnteredAt) : null,
    };
  });
  const coverage = await loadPostSaleCoverage(context, { from: since ?? new Date(0), to: now }, { brokerId, now }).catch(() => null);
  return { generatedAt: now.toISOString(), period, messages, truncated: rows.length > BROKER_POST_SALE_LIMIT, coverage };
}

import "server-only";

import { and, asc, eq, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";

import { MOTIVO_PERDA_LABELS, type MotivoPerda } from "@/features/leads/lead-status-constants";
import { getDatabase, schema } from "@/shared/db";

import { isMissingRelation } from "../meta-spend-sync";
import { buildPerformance, type PerfLead, type PerfLookup, type PerfSpend, type PerformanceData } from "./aggregate";
import { endOfDayExclusive, startOfDay, type Period } from "./period";

export type PerformanceFilters = { accountId: string | null; queueId: string | null };
export type PerformancePage = PerformanceData & {
  connected: boolean;
  spendUpdatedAt: string | null;
  accounts: Array<{ id: string; name: string }>;
  queueOptions: Array<{ id: string; name: string }>;
  topLossLabel: string | null;
};

const NUMERIC_CAMPAIGN = /^\d{6,}$/;
const campaignOf = (lead: { metaCampaignId: string | null; sourceCampaign: string | null }) =>
  lead.metaCampaignId ?? (lead.sourceCampaign && NUMERIC_CAMPAIGN.test(lead.sourceCampaign) ? lead.sourceCampaign : null);

/**
 * Fila de entrada de cada lead: a fila de origem da primeira troca registrada (ou a primeira fila recebida, se ele
 * entrou sem fila). Lead sem troca não aparece no mapa (fica a fila atual, que é a de entrada).
 */
async function readQueueHistory(tenantId: string, leadIds: string[]) {
  const result = new Map<string, { entry: string | null }>();
  const db = getDatabase();
  for (let index = 0; index < leadIds.length; index += 5000) {
    const chunk = leadIds.slice(index, index + 5000);
    const rows = await db.select({
      leadId: schema.leadDistributionEvents.leadId,
      fromQueueId: schema.leadDistributionEvents.fromQueueId,
      toQueueId: schema.leadDistributionEvents.toQueueId,
    }).from(schema.leadDistributionEvents)
      .where(and(
        eq(schema.leadDistributionEvents.tenantId, tenantId),
        inArray(schema.leadDistributionEvents.leadId, chunk),
        sql`(${schema.leadDistributionEvents.fromQueueId} is not null or ${schema.leadDistributionEvents.toQueueId} is not null)`,
      ))
      .orderBy(asc(schema.leadDistributionEvents.createdAt));
    for (const row of rows) {
      if (!result.has(row.leadId)) result.set(row.leadId, { entry: row.fromQueueId ?? row.toQueueId });
    }
  }
  return result;
}

/**
 * Marketing › Desempenho (02/12/2026): números por campanha e por fila do período. Leads de campanha do tenant todo
 * (mesma visão da tela de Campanhas, que pede acessar_campanhas_meta); o gasto vem de meta_ad_spend_daily e, sem a
 * tabela (migration 0250), a tela mostra "Sem dado" no investimento.
 */
export async function getMarketingPerformance(tenantId: string, period: Period, filters: PerformanceFilters): Promise<PerformancePage> {
  const db = getDatabase();

  const [connection, campaignRows, accountRows, queueRows] = await Promise.all([
    db.select({ id: schema.metaConnections.id }).from(schema.metaConnections)
      .where(and(eq(schema.metaConnections.tenantId, tenantId), eq(schema.metaConnections.status, "connected"))).limit(1),
    db.select({ id: schema.metaCampaigns.campaignId, name: schema.metaCampaigns.name, accountId: schema.metaCampaigns.adAccountId, status: schema.metaCampaigns.status })
      .from(schema.metaCampaigns).where(eq(schema.metaCampaigns.tenantId, tenantId)),
    db.select({ id: schema.metaAdAccounts.adAccountId, name: schema.metaAdAccounts.name })
      .from(schema.metaAdAccounts).where(eq(schema.metaAdAccounts.tenantId, tenantId)),
    db.select({ id: schema.leadQueues.id, name: schema.leadQueues.name })
      .from(schema.leadQueues).where(eq(schema.leadQueues.tenantId, tenantId)),
  ]);

  const accountNames = new Map(accountRows.map((row) => [row.id, row.name]));
  const campaigns: PerfLookup["campaigns"] = new Map(campaignRows.map((row) => [row.id, {
    name: row.name, accountId: row.accountId, accountName: accountNames.get(row.accountId) ?? null, status: row.status,
  }]));
  const inAccount = (campaignId: string) => !filters.accountId || campaigns.get(campaignId)?.accountId === filters.accountId;

  const leadWhere = (from: Date, to: Date) => and(
    eq(schema.leads.tenantId, tenantId),
    isNull(schema.leads.deletedAt),
    gte(schema.leads.createdAt, from),
    lt(schema.leads.createdAt, to),
    or(sql`${schema.leads.metaCampaignId} is not null`, sql`${schema.leads.sourceCampaign} ~ '^[0-9]{6,}$'`),
  );

  const from = startOfDay(period.from);
  const to = endOfDayExclusive(period.to);
  const [leadRows, previousRows] = await Promise.all([
    db.select({
      id: schema.leads.id,
      createdAt: schema.leads.createdAt,
      metaCampaignId: schema.leads.metaCampaignId,
      sourceCampaign: schema.leads.sourceCampaign,
      metaAdId: schema.leads.metaAdId,
      queueId: schema.leads.queueId,
      corretorId: schema.leads.corretorId,
      status: schema.leads.status,
      qualificationStatus: schema.leads.qualificationStatus,
      qualificationState: schema.leads.qualificationState,
      firstContactAt: schema.leads.firstContactAt,
      firstContactLatencySeconds: schema.leads.firstContactLatencySeconds,
      lossCategory: schema.leads.lossCategory,
      motivoPerda: schema.leads.motivoPerda,
      monthlyValue: schema.leads.monthlyValue,
    }).from(schema.leads).where(leadWhere(from, to)),
    db.select({ id: schema.leads.id, queueId: schema.leads.queueId, metaCampaignId: schema.leads.metaCampaignId, sourceCampaign: schema.leads.sourceCampaign })
      .from(schema.leads).where(leadWhere(startOfDay(period.previousFrom), endOfDayExclusive(period.previousTo))),
  ]);

  // Fila de entrada e motivo da troca, pelo histórico de distribuição (02/12/2026).
  const queueHistory = await readQueueHistory(tenantId, leadRows.map((row) => row.id));
  // Filtro de fila (07/12/2026): sempre pela primeira fila de origem do lead, a mesma da coluna "Fila de entrada";
  // sem histórico, a fila atual. Antes o filtro usava a fila atual e o lead transferido aparecia em outra fila.
  const entryQueue = (row: { id: string; queueId: string | null }, history: Map<string, { entry: string | null }>) => history.get(row.id)?.entry ?? row.queueId;
  const previousHistory = filters.queueId ? await readQueueHistory(tenantId, previousRows.map((row) => row.id)) : null;

  const convertedIds = leadRows.filter((row) => row.status === "converted").map((row) => row.id);
  const saleRows = convertedIds.length
    ? await db.select({ leadId: schema.sales.leadId, value: sql<string>`coalesce(sum(${schema.sales.saleValue}), 0)` })
      .from(schema.sales)
      .where(and(eq(schema.sales.tenantId, tenantId), inArray(schema.sales.leadId, convertedIds), ne(schema.sales.status, "cancelled")))
      .groupBy(schema.sales.leadId)
    : [];
  const saleValue = new Map(saleRows.map((row) => [row.leadId, Number(row.value) || 0]));

  const leads: PerfLead[] = [];
  for (const row of leadRows) {
    const campaignId = campaignOf(row);
    if (!campaignId || !inAccount(campaignId)) continue;
    if (filters.queueId && entryQueue(row, queueHistory) !== filters.queueId) continue;
    const lossReason = row.motivoPerda ? MOTIVO_PERDA_LABELS[row.motivoPerda as MotivoPerda] ?? row.motivoPerda : row.lossCategory;
    leads.push({
      id: row.id,
      createdAt: row.createdAt,
      campaignId,
      adId: row.metaAdId,
      queueId: entryQueue(row, queueHistory),
      corretorId: row.corretorId,
      status: row.status,
      qualificationStatus: row.qualificationStatus,
      qualificationState: row.qualificationState,
      firstContactAt: row.firstContactAt,
      // Sem o campo pronto, a 1ª resposta sai do horário do primeiro contato.
      firstContactLatencySeconds: row.firstContactLatencySeconds
        ?? (row.firstContactAt ? Math.max(0, Math.round((row.firstContactAt.getTime() - row.createdAt.getTime()) / 1000)) : null),
      lossReason: lossReason ?? null,
      revenue: saleValue.get(row.id) ?? (Number(row.monthlyValue) || 0),
      // 02/12/2026: lead em "converted" sem venda registrada conta como venda, pendente de registro.
      saleRegistered: row.status === "converted" ? saleValue.has(row.id) : undefined,
    });
  }
  const previousLeads = previousRows.filter((row) => {
    const campaignId = campaignOf(row);
    if (previousHistory && entryQueue(row, previousHistory) !== filters.queueId) return false;
    return Boolean(campaignId && inAccount(campaignId));
  }).length;

  // Gasto: sem a tabela (migration 0250) fica null e a tela mostra "Sem dado".
  let spend: PerfSpend[] | null = null;
  let previousSpend: number | null = null;
  let spendUpdatedAt: string | null = null;
  try {
    const spendWhere = (a: string, b: string) => and(
      eq(schema.metaAdSpendDaily.tenantId, tenantId),
      gte(schema.metaAdSpendDaily.date, a),
      sql`${schema.metaAdSpendDaily.date} <= ${b}`,
      filters.accountId ? eq(schema.metaAdSpendDaily.adAccountId, filters.accountId) : undefined,
    );
    const [rows, previous, updated] = await Promise.all([
      db.select({ campaignId: schema.metaAdSpendDaily.campaignId, adId: schema.metaAdSpendDaily.adId, date: schema.metaAdSpendDaily.date, spend: schema.metaAdSpendDaily.spend })
        .from(schema.metaAdSpendDaily).where(spendWhere(period.from, period.to)),
      db.select({ total: sql<string>`coalesce(sum(${schema.metaAdSpendDaily.spend}), 0)` })
        .from(schema.metaAdSpendDaily).where(spendWhere(period.previousFrom, period.previousTo)),
      db.select({ at: sql<string | null>`max(${schema.metaAdSpendDaily.updatedAt})` })
        .from(schema.metaAdSpendDaily).where(eq(schema.metaAdSpendDaily.tenantId, tenantId)),
    ]);
    spendUpdatedAt = updated[0]?.at ? new Date(updated[0].at).toISOString() : null;
    if (spendUpdatedAt) {
      // Com fila escolhida, o gasto entra só das campanhas que mandaram leads para ela.
      const queueCampaigns = filters.queueId ? new Set(leads.map((lead) => lead.campaignId)) : null;
      spend = rows
        .filter((row) => !queueCampaigns || queueCampaigns.has(row.campaignId))
        .map((row) => ({ campaignId: row.campaignId, adId: row.adId, date: String(row.date), spend: Number(row.spend) || 0 }));
      previousSpend = filters.queueId ? null : Number(previous[0]?.total ?? 0);
    }
  } catch (error) {
    if (!isMissingRelation(error)) throw error;
  }

  const adIds = [...new Set([...leads.map((lead) => lead.adId), ...(spend ?? []).map((row) => row.adId)].filter((id): id is string => Boolean(id)))];
  const brokerIds = [...new Set(leads.map((lead) => lead.corretorId).filter((id): id is string => Boolean(id)))];
  const [adRows, brokerRows] = await Promise.all([
    adIds.length
      ? db.select({ id: schema.metaAds.adId, name: schema.metaAds.name, status: schema.metaAds.status }).from(schema.metaAds)
        .where(and(eq(schema.metaAds.tenantId, tenantId), inArray(schema.metaAds.adId, adIds)))
      : Promise.resolve([]),
    brokerIds.length
      ? db.select({ id: schema.user.id, name: schema.user.name, branch: schema.branches.name }).from(schema.user)
        .leftJoin(schema.tenantMemberships, and(eq(schema.tenantMemberships.userId, schema.user.id), eq(schema.tenantMemberships.tenantId, tenantId)))
        .leftJoin(schema.branches, eq(schema.branches.id, schema.tenantMemberships.branchId))
        .where(inArray(schema.user.id, brokerIds))
      : Promise.resolve([]),
  ]);

  const lookup: PerfLookup = {
    campaigns,
    ads: new Map(adRows.map((row) => [row.id, { name: row.name, status: row.status }])),
    queues: new Map(queueRows.map((row) => [row.id, row.name])),
    brokers: new Map(brokerRows.map((row) => [row.id, { name: row.name, branch: row.branch ?? null }])),
  };

  const data = buildPerformance({ days: period.days, leads, spend, previous: { leads: previousLeads, spend: previousSpend }, lookup });
  return {
    ...data,
    connected: connection.length > 0,
    spendUpdatedAt,
    accounts: accountRows.map((row) => ({ id: row.id, name: row.name })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    queueOptions: queueRows.map((row) => ({ id: row.id, name: row.name })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    topLossLabel: data.funnel.topLossReason,
  };
}

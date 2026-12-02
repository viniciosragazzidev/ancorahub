/**
 * Marketing › Desempenho (02/12/2026, artifact "Crescimento: Marketing", pranchetas Desempenho). Cálculo puro dos
 * números por campanha e por fila a partir dos leads do período e do gasto diário da Meta. Sem servidor: testável.
 *
 * Regras (as mesmas em todos os números da tela):
 * - Lead de campanha: tem a campanha da Meta (metaCampaignId, ou o ID numérico em sourceCampaign).
 * - Em atendimento: o corretor já fez o primeiro contato ou o lead passou de Novo/Distribuído.
 * - Qualificado: qualificação Qualificado, Quente ou Morno (ou estado QUALIFIED/COMPLETED).
 * - Proposta: chegou a Cotação Enviada ou depois (inclui venda). Venda: Convertido. Perdido: Perdido.
 * - 1ª resposta: mediana do tempo entre a distribuição e o primeiro contato.
 * - Investimento da fila: o gasto de cada campanha dividido pelas filas na proporção dos leads que mandou para cada uma.
 */

export type PerfLead = {
  id: string;
  createdAt: Date;
  campaignId: string;
  adId: string | null;
  /** Fila de entrada: para onde a campanha mandou o lead (antes de qualquer regra ou troca). */
  queueId: string | null;
  corretorId: string | null;
  status: string;
  qualificationStatus: string | null;
  qualificationState: string | null;
  firstContactAt: Date | null;
  firstContactLatencySeconds: number | null;
  lossReason: string | null;
  revenue: number;
  /**
   * 02/12/2026: o lead está como venda (converted) e tem a venda registrada. false = conta como venda, mas a venda
   * ainda não foi registrada (pendente). Ausente conta como registrada.
   */
  saleRegistered?: boolean;
};

export type PerfSpend = { campaignId: string; adId: string; date: string; spend: number };

export type PerfLookup = {
  campaigns: Map<string, { name: string; accountId: string; accountName: string | null; status: string | null }>;
  ads: Map<string, { name: string; status: string | null }>;
  queues: Map<string, string>;
  brokers: Map<string, { name: string; branch: string | null }>;
};

export type PerfTotals = {
  spend: number | null;
  leads: number;
  cpl: number | null;
  qualified: number;
  qualifiedPct: number;
  sales: number;
  /** Vendas sem a venda registrada ainda (lead em converted sem registro): contam, com ressalva na tela. */
  pendingSales: number;
  conversion: number;
  costPerSale: number | null;
  revenue: number;
  firstResponseMin: number | null;
};

export type PerfBroker = { id: string; name: string; branch: string | null; firstResponseMin: number | null; waitingNow: number; leads: number; sales: number };
export type PerfAd = { id: string; name: string; status: string | null; spend: number | null; leads: number; sales: number; cpl: number | null };

export type PerfCampaign = PerfTotals & {
  id: string;
  name: string;
  accountName: string | null;
  status: string | null;
  queueNames: string[];
  /** Por campanha, separado por fila (02/12/2026): o gasto da campanha vai para cada fila pela parte de leads dela. */
  queues: PerfCampaignQueue[];
  daily: number[];
  ads: PerfAd[];
  brokers: PerfBroker[];
};

export type PerfCampaignQueue = PerfTotals & { id: string | null; name: string };

export type PerfQueue = PerfTotals & {
  id: string | null;
  name: string;
  brokerCount: number;
  waitingNow: number;
  lost: number;
  /** Campanhas que mandaram leads para esta fila, com os números só desses leads. */
  campaigns: Array<PerfTotals & { id: string; name: string; accountName: string | null }>;
  brokers: PerfBroker[];
};

export type PerfFunnel = { leads: number; inService: number; qualified: number; proposal: number; sales: number; lost: number; topLossReason: string | null };

export type PerformanceData = {
  days: string[];
  spendAvailable: boolean;
  totals: PerfTotals;
  previous: { leads: number; spend: number | null; cpl: number | null };
  daily: number[];
  funnel: PerfFunnel;
  campaigns: PerfCampaign[];
  queues: PerfQueue[];
};

const QUALIFIED_STATUS = new Set(["qualified", "hot", "warm"]);
const QUALIFIED_STATE = new Set(["QUALIFIED", "COMPLETED"]);
const PROPOSAL = new Set(["quote_sent", "negotiation", "documentation_pending", "under_analysis", "converted"]);
const NOT_STARTED = new Set(["new", "distributed"]);

export const isQualified = (lead: Pick<PerfLead, "qualificationStatus" | "qualificationState">) =>
  QUALIFIED_STATUS.has(lead.qualificationStatus ?? "") || QUALIFIED_STATE.has(lead.qualificationState ?? "");
export const isInService = (lead: Pick<PerfLead, "firstContactAt" | "status">) => Boolean(lead.firstContactAt) || !NOT_STARTED.has(lead.status);
const isWaiting = (lead: PerfLead) => Boolean(lead.corretorId) && lead.status === "distributed" && !lead.firstContactAt;

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Dia de São Paulo (AAAA-MM-DD) de um instante. */
export function saoPauloDay(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : 0);
const per = (money: number | null, count: number) => (money === null || count <= 0 ? null : money / count);
const minutes = (leads: PerfLead[]) => {
  const value = median(leads.map((lead) => lead.firstContactLatencySeconds).filter((s): s is number => typeof s === "number" && s >= 0));
  return value === null ? null : Math.max(1, Math.round(value / 60));
};

function totalsOf(leads: PerfLead[], spend: number | null): PerfTotals {
  const qualified = leads.filter(isQualified).length;
  const sales = leads.filter((lead) => lead.status === "converted").length;
  return {
    spend,
    leads: leads.length,
    cpl: per(spend, leads.length),
    qualified,
    qualifiedPct: ratio(qualified, leads.length),
    sales,
    pendingSales: leads.filter((lead) => lead.status === "converted" && lead.saleRegistered === false).length,
    conversion: ratio(sales, leads.length),
    costPerSale: per(spend, sales),
    revenue: leads.reduce((sum, lead) => sum + (lead.status === "converted" ? lead.revenue : 0), 0),
    firstResponseMin: minutes(leads),
  };
}

function brokersOf(leads: PerfLead[], lookup: PerfLookup): PerfBroker[] {
  const groups = new Map<string, PerfLead[]>();
  for (const lead of leads) {
    if (!lead.corretorId) continue;
    groups.set(lead.corretorId, [...(groups.get(lead.corretorId) ?? []), lead]);
  }
  return [...groups.entries()].map(([id, list]) => ({
    id,
    name: lookup.brokers.get(id)?.name ?? "Corretor",
    branch: lookup.brokers.get(id)?.branch ?? null,
    firstResponseMin: minutes(list),
    waitingNow: list.filter(isWaiting).length,
    leads: list.length,
    sales: list.filter((lead) => lead.status === "converted").length,
  })).sort((a, b) => b.sales - a.sales || b.leads - a.leads || a.name.localeCompare(b.name, "pt-BR"));
}

function group<T>(items: T[], key: (item: T) => string) {
  const map = new Map<string, T[]>();
  for (const item of items) map.set(key(item), [...(map.get(key(item)) ?? []), item]);
  return map;
}

export function buildPerformance(input: {
  days: string[];
  leads: PerfLead[];
  spend: PerfSpend[] | null;
  previous: { leads: number; spend: number | null };
  lookup: PerfLookup;
}): PerformanceData {
  const { days, leads, lookup } = input;
  const spendAvailable = input.spend !== null;
  const spendRows = input.spend ?? [];
  const dayIndex = new Map(days.map((day, index) => [day, index]));

  const spendByCampaign = new Map<string, number>();
  const spendByAd = new Map<string, number>();
  for (const row of spendRows) {
    spendByCampaign.set(row.campaignId, (spendByCampaign.get(row.campaignId) ?? 0) + row.spend);
    spendByAd.set(row.adId, (spendByAd.get(row.adId) ?? 0) + row.spend);
  }
  const totalSpend = spendAvailable ? spendRows.reduce((sum, row) => sum + row.spend, 0) : null;

  const daily = days.map(() => 0);
  for (const lead of leads) {
    const index = dayIndex.get(saoPauloDay(lead.createdAt));
    if (index !== undefined) daily[index] = (daily[index] ?? 0) + 1;
  }

  const lost = leads.filter((lead) => lead.status === "lost");
  const reasons = group(lost.filter((lead) => lead.lossReason), (lead) => lead.lossReason!);
  const topLossReason = [...reasons.entries()].sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? null;

  const byCampaign = group(leads, (lead) => lead.campaignId);
  const campaignIds = new Set([...byCampaign.keys(), ...[...spendByCampaign.entries()].filter(([, value]) => value > 0).map(([id]) => id)]);
  const queueName = (id: string | null) => (id ? lookup.queues.get(id) ?? "Fila" : "Sem fila");

  const campaigns: PerfCampaign[] = [...campaignIds].map((id) => {
    const list = byCampaign.get(id) ?? [];
    const meta = lookup.campaigns.get(id);
    const spend = spendAvailable ? spendByCampaign.get(id) ?? 0 : null;
    const campaignDaily = days.map(() => 0);
    for (const lead of list) {
      const index = dayIndex.get(saoPauloDay(lead.createdAt));
      if (index !== undefined) campaignDaily[index] = (campaignDaily[index] ?? 0) + 1;
    }
    const byAd = group(list.filter((lead) => lead.adId), (lead) => lead.adId!);
    const adIds = new Set([...byAd.keys(), ...spendRows.filter((row) => row.campaignId === id && row.spend > 0).map((row) => row.adId)]);
    const ads: PerfAd[] = [...adIds].map((adId) => {
      const adLeads = byAd.get(adId) ?? [];
      const adSpend = spendAvailable ? spendByAd.get(adId) ?? 0 : null;
      return {
        id: adId,
        name: lookup.ads.get(adId)?.name ?? `Anúncio ${adId}`,
        status: lookup.ads.get(adId)?.status ?? null,
        spend: adSpend,
        leads: adLeads.length,
        sales: adLeads.filter((lead) => lead.status === "converted").length,
        cpl: per(adSpend, adLeads.length),
      };
    }).sort((a, b) => b.leads - a.leads || (b.spend ?? 0) - (a.spend ?? 0));
    const queueNames = [...new Set(list.map((lead) => queueName(lead.queueId)))];
    const campaignQueues: PerfCampaignQueue[] = [...group(list, (lead) => lead.queueId ?? "").entries()].map(([key, queueLeads]) => ({
      ...totalsOf(queueLeads, spend === null ? null : spend * ratio(queueLeads.length, list.length)),
      id: key || null,
      name: queueName(key || null),
    })).sort((a, b) => (a.id === null ? 1 : 0) - (b.id === null ? 1 : 0) || b.leads - a.leads);
    return {
      ...totalsOf(list, spend),
      id,
      name: meta?.name ?? `Campanha ${id}`,
      accountName: meta?.accountName ?? null,
      status: meta?.status ?? null,
      queueNames,
      queues: campaignQueues,
      daily: campaignDaily,
      ads,
      brokers: brokersOf(list, lookup),
    };
  }).sort((a, b) => b.leads - a.leads || (b.spend ?? 0) - (a.spend ?? 0));

  const byQueue = group(leads, (lead) => lead.queueId ?? "");
  const queues: PerfQueue[] = [...byQueue.entries()].map(([key, list]) => {
    const id = key || null;
    const perCampaign = group(list, (lead) => lead.campaignId);
    const campaignsOfQueue = [...perCampaign.entries()].map(([campaignId, campaignLeads]) => {
      const share = ratio(campaignLeads.length, byCampaign.get(campaignId)?.length ?? 0);
      return {
        ...totalsOf(campaignLeads, spendAvailable ? (spendByCampaign.get(campaignId) ?? 0) * share : null),
        id: campaignId,
        name: lookup.campaigns.get(campaignId)?.name ?? `Campanha ${campaignId}`,
        accountName: lookup.campaigns.get(campaignId)?.accountName ?? null,
      };
    }).sort((a, b) => b.leads - a.leads);
    const spend = spendAvailable ? campaignsOfQueue.reduce((sum, campaign) => sum + (campaign.spend ?? 0), 0) : null;
    const brokers = brokersOf(list, lookup);
    return {
      ...totalsOf(list, spend),
      id,
      name: queueName(id),
      brokerCount: brokers.length,
      waitingNow: list.filter(isWaiting).length,
      lost: list.filter((lead) => lead.status === "lost").length,
      campaigns: campaignsOfQueue,
      brokers,
    };
  }).sort((a, b) => (a.id === null ? 1 : 0) - (b.id === null ? 1 : 0) || b.leads - a.leads);

  return {
    days,
    spendAvailable,
    totals: totalsOf(leads, totalSpend),
    previous: { leads: input.previous.leads, spend: input.previous.spend, cpl: per(input.previous.spend, input.previous.leads) },
    daily,
    funnel: {
      leads: leads.length,
      inService: leads.filter(isInService).length,
      qualified: leads.filter(isQualified).length,
      proposal: leads.filter((lead) => PROPOSAL.has(lead.status)).length,
      sales: leads.filter((lead) => lead.status === "converted").length,
      lost: lost.length,
      topLossReason,
    },
    campaigns,
    queues,
  };
}

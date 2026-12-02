/** Leitura pura das linhas do /insights da Meta (gasto por anúncio e por dia). Sem servidor: testável. */

export type SpendRow = { campaignId: string; adSetId: string | null; adId: string; date: string; spend: string; impressions: number; clicks: number };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const META_ID = /^\d{5,30}$/;

function toInt(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

export function parseSpendRows(rows: Array<{ campaign_id?: string; adset_id?: string; ad_id?: string; spend?: string; impressions?: string; clicks?: string; date_start?: string }>): SpendRow[] {
  const out: SpendRow[] = [];
  for (const row of rows) {
    if (!row.ad_id || !META_ID.test(row.ad_id) || !row.campaign_id || !META_ID.test(row.campaign_id)) continue;
    if (!row.date_start || !DAY.test(row.date_start)) continue;
    const spend = Number(row.spend ?? 0);
    out.push({
      campaignId: row.campaign_id,
      adSetId: row.adset_id && META_ID.test(row.adset_id) ? row.adset_id : null,
      adId: row.ad_id,
      date: row.date_start,
      spend: (Number.isFinite(spend) && spend > 0 ? spend : 0).toFixed(2),
      impressions: toInt(row.impressions),
      clicks: toInt(row.clicks),
    });
  }
  return out;
}

/** Janela de dias para pedir à Meta, terminando hoje (data de São Paulo). */
export function spendWindow(now: Date, days: number) {
  const fmt = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  const until = fmt(now);
  const since = fmt(new Date(now.getTime() - (days - 1) * 86_400_000));
  return { since, until };
}

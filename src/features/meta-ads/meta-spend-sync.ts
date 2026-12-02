import "server-only";

import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";

import type { MetaGraphClient } from "./meta-graph-client";
import { parseSpendRows, spendWindow } from "./meta-spend-parse";

export function isMissingRelation(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    if ((current as { code?: unknown }).code === "42P01") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * Grava o gasto diário por anúncio de uma conta (Marketing › Desempenho, 02/12/2026). Roda dentro da sincronização
 * da Meta, que já acontece a cada hora: relê os últimos 35 dias (a Meta ajusta o gasto de dias recentes) e, na
 * primeira vez da conta, 90 dias. Sem a tabela (migration 0250 não aplicada) não grava e avisa uma vez no log.
 */
export async function syncAccountAdSpend(client: MetaGraphClient, tenantId: string, adAccountId: string, now = new Date()) {
  const db = getDatabase();
  let existing: { total: number } | undefined;
  try {
    [existing] = await db.select({ total: sql<number>`count(*)::int` })
      .from(schema.metaAdSpendDaily)
      .where(and(eq(schema.metaAdSpendDaily.tenantId, tenantId), eq(schema.metaAdSpendDaily.adAccountId, adAccountId)));
  } catch (error) {
    if (isMissingRelation(error)) {
      console.warn("[meta-sync] meta_ad_spend_daily ainda não existe (migration 0250); investimento não sincronizado.");
      return 0;
    }
    throw error;
  }
  const { since, until } = spendWindow(now, (existing?.total ?? 0) > 0 ? 35 : 90);
  const rows = parseSpendRows(await client.fetchAdSpendDaily(adAccountId, since, until));
  const at = new Date();
  for (const row of rows) {
    await db.insert(schema.metaAdSpendDaily).values({
      id: randomUUID(), tenantId, adAccountId, campaignId: row.campaignId, adSetId: row.adSetId, adId: row.adId,
      date: row.date, spend: row.spend, impressions: row.impressions, clicks: row.clicks, createdAt: at, updatedAt: at,
    }).onConflictDoUpdate({
      target: [schema.metaAdSpendDaily.tenantId, schema.metaAdSpendDaily.adId, schema.metaAdSpendDaily.date],
      set: { campaignId: row.campaignId, adSetId: row.adSetId, spend: row.spend, impressions: row.impressions, clicks: row.clicks, updatedAt: at },
    });
  }
  return rows.length;
}

import "server-only";

import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { getDatabase } from "@/shared/db";

/**
 * "Marcar como conferido" na Carteira do corretor (07/12/2026, migração 0257). Fora de `schema.ts`, como as tabelas
 * do adiantamento por e-mail: antes da migração a carteira abre igual, só sem o botão.
 */
export const brokerPortfolioReviews = pgTable("broker_portfolio_reviews", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  leadId: text("lead_id").notNull(),
  brokerId: text("broker_id").notNull(),
  reason: text("reason").notNull(),
  checkedBy: text("checked_by").notNull(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

const READY_TTL_MS = 60_000;
let readyCache: { value: boolean; at: number } | null = null;

export async function isPortfolioReviewReady(now = Date.now()): Promise<boolean> {
  if (readyCache && now - readyCache.at < READY_TTL_MS) return readyCache.value;
  const value = await getDatabase()
    .execute(sql`select to_regclass('public.broker_portfolio_reviews') is not null as ready`)
    .then((result) => {
      const rows = (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as { ready?: boolean }[];
      return Boolean(rows[0]?.ready);
    })
    .catch(() => false);
  readyCache = { value, at: now };
  return value;
}

export async function listPortfolioChecks(tenantId: string, brokerId: string) {
  if (!(await isPortfolioReviewReady())) return null;
  return getDatabase()
    .select({ leadId: brokerPortfolioReviews.leadId, reason: brokerPortfolioReviews.reason, checkedAt: brokerPortfolioReviews.checkedAt, checkedBy: brokerPortfolioReviews.checkedBy })
    .from(brokerPortfolioReviews)
    .where(and(eq(brokerPortfolioReviews.tenantId, tenantId), eq(brokerPortfolioReviews.brokerId, brokerId)));
}

/** Uma conferência por lead e motivo: conferir de novo só atualiza quem e quando. */
export async function savePortfolioCheck(input: { tenantId: string; leadId: string; brokerId: string; reason: string; checkedBy: string }, now = new Date()) {
  await getDatabase()
    .insert(brokerPortfolioReviews)
    .values({ id: randomUUID(), ...input, checkedAt: now })
    .onConflictDoUpdate({
      target: [brokerPortfolioReviews.tenantId, brokerPortfolioReviews.leadId, brokerPortfolioReviews.reason],
      set: { checkedBy: input.checkedBy, checkedAt: now, brokerId: input.brokerId },
    });
  return now;
}

import "server-only";

import { and, eq, gte, isNull, sql } from "drizzle-orm";

import { businessTurnStart } from "@/features/dashboard/essential/business-window";
import { PULSE_FIRST_HOUR, PULSE_LAST_HOUR, toHours, type PulseHour } from "@/features/dashboard/essential/pulse-core";
import { channelSql } from "@/features/dashboard/entries/entries-by-turn";
import { managerUnitLeadScope } from "@/features/manager-scope/unit-scope";
import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";

/**
 * Entradas do turno de hoje (desde 19h do dia útil anterior) por hora, das 06h às 19h, WhatsApp x formulário: a mesma
 * conta do "Entradas por hora" do Painel, no recorte de quem vê (gestor de unidade só a unidade dele).
 */
export async function getTurnEntriesByHour(context: TenantContext, now = new Date()): Promise<{ hours: PulseHour[]; total: number }> {
  const localHour = sql<number>`extract(hour from (${schema.leads.createdAt} at time zone 'America/Sao_Paulo'))::int`;
  const rows = await getDatabase()
    .select({ hour: localHour, channel: channelSql, total: sql<number>`count(*)::int` })
    .from(schema.leads)
    .where(and(
      eq(schema.leads.tenantId, context.tenantId),
      isNull(schema.leads.deletedAt),
      gte(schema.leads.createdAt, businessTurnStart(now, 0)),
      managerUnitLeadScope(context),
    ))
    .groupBy(sql`1`, sql`2`);
  const all = rows.reduce((sum, row) => sum + Number(row.total), 0);
  const hours = toHours(rows
    .filter((row) => Number(row.hour) >= PULSE_FIRST_HOUR && Number(row.hour) <= PULSE_LAST_HOUR)
    .map((row) => ({ hour: Number(row.hour), channel: String(row.channel), total: Number(row.total) })));
  return { hours, total: all };
}

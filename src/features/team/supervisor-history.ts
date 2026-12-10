import "server-only";
import { sql } from "drizzle-orm";
import type { TenantContext } from "@/shared/auth/types";
import { getDatabase } from "@/shared/db";
import type { SupervisorPeriod } from "./supervisor-history-core";

type Row = { supervisor_id: string; name: string | null; email: string | null; started_at: string | Date; ended_at: string | Date | null; backfilled: boolean };

const iso = (value: string | Date) => (value instanceof Date ? value : new Date(value)).toISOString();

/**
 * Histórico de supervisores do corretor (10/12/2026), mais recente primeiro. Lê broker_supervisor_history, que o
 * banco grava a cada troca de tenant_memberships.supervisor_id (migração 0260). Sem a migração, devolve null e o
 * perfil mostra só o supervisor atual.
 */
export async function getBrokerSupervisorHistory(context: TenantContext, brokerUserId: string): Promise<SupervisorPeriod[] | null> {
  try {
    const result = await getDatabase().execute(sql`
      select h.supervisor_id, u.name, u.email, h.started_at, h.ended_at, h.backfilled
      from broker_supervisor_history h
      left join "user" u on u.id = h.supervisor_id
      where h.tenant_id = ${context.tenantId} and h.broker_user_id = ${brokerUserId}
      order by h.started_at desc, h.ended_at desc nulls first
      limit 50
    `);
    const rows = (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as Row[];
    return rows.map((row) => ({
      supervisorId: row.supervisor_id,
      name: row.name?.trim() || row.email || "Supervisor removido",
      startedAt: iso(row.started_at),
      endedAt: row.ended_at ? iso(row.ended_at) : null,
      backfilled: Boolean(row.backfilled),
    }));
  } catch {
    return null;
  }
}

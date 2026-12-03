import { sql, type SQL } from "drizzle-orm";

import { managerUnitsSettingKey } from "@/features/team/manager-units";
import { leads } from "@/shared/db/schema";

type LeadsTable = typeof leads;

/**
 * Gestor de unidade (03/12/2026): não vê lead frio. Vê o lead quando:
 * 1. ele está numa fila da unidade dele (fila com unidade definida), com tudo, inclusive frio e sem corretor; ou
 * 2. ele veio de fila geral (sem unidade) ou sem fila, já foi distribuído a um corretor da unidade dele e não é frio.
 * Frio = qualificação "cold" ou fila de leads frios (nome com "frio", mesma regra de isColdLeadsQueueName).
 * O gestor pode ter várias unidades: a do vínculo mais as extras que o diretor deu (manager-units.ts).
 */
export function managerUnitsSql(tenantId: string, userId: string): SQL {
  return sql`(select mm.branch_id from tenant_memberships mm where mm.tenant_id = ${tenantId} and mm.user_id = ${userId} and mm.branch_id is not null union select jsonb_array_elements_text(ss.value::jsonb) from system_settings ss where ss.key = ${managerUnitsSettingKey(tenantId, userId)} and left(ss.value, 1) = '[')`;
}

export function coldLeadSql(table: LeadsTable = leads): SQL {
  return sql`(${table.qualificationStatus} = ${"cold"} or exists (select 1 from lead_queues cq where cq.id = ${table.queueId} and cq.name ~* ${"(^|[^[:alpha:]])frios?([^[:alpha:]]|$)"}))`;
}

export function managerLeadVisibility(units: SQL, table: LeadsTable = leads): SQL {
  const unitQueue = sql`exists (select 1 from lead_queues uq where uq.id = ${table.queueId} and uq.tenant_id = ${table.tenantId} and uq.branch_id in ${units})`;
  const unitBroker = sql`(${table.corretorId} is not null and exists (select 1 from tenant_memberships tm where tm.tenant_id = ${table.tenantId} and tm.user_id = ${table.corretorId} and tm.branch_id in ${units}))`;
  return sql`(${unitQueue} or (${unitBroker} and not ${coldLeadSql(table)}))`;
}

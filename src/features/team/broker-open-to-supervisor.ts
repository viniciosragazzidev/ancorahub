import { sql, type SQL } from "drizzle-orm";

import { schema } from "@/shared/db";

/**
 * Corretor que um supervisor ainda pode puxar para a equipe (02/12/2026).
 * Livre de verdade (sem responsável) ou sob a supervisão do próprio gestor: corretor convidado pelo gestor entra com o
 * gestor como responsável, mas continua disponível para um supervisor requerer ou receber depois.
 * Usa as colunas de `tenant_memberships` da consulta em volta.
 */
export function brokerOpenToSupervisor(): SQL {
  const m = schema.tenantMemberships;
  return sql`(${m.supervisorId} is null or exists (
    select 1 from tenant_memberships owner
    where owner.tenant_id = ${m.tenantId} and owner.user_id = ${m.supervisorId} and owner.role = 'manager'
  ))`;
}

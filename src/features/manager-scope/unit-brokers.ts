import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";

/**
 * Corretores ativos da unidade, pela unidade ATUAL do vínculo (tenant_memberships.branch_id), nunca pela unidade
 * gravada numa escala ou plantão antigo (em 10/11, 47 escalas tinham a unidade diferente da atual do corretor).
 * Sem unidade: lista vazia (fail closed).
 */
export async function getUnitBrokerIds(tenantId: string, branchId: string | readonly string[] | null): Promise<string[]> {
  // Gestor em "Todas as unidades" (03/12/2026): a lista das unidades dele.
  const branchIds = Array.isArray(branchId) ? [...branchId] : branchId ? [branchId as string] : [];
  if (!branchIds.length) return [];
  const rows = await getDatabase()
    .select({ userId: schema.tenantMemberships.userId })
    .from(schema.tenantMemberships)
    .where(and(
      eq(schema.tenantMemberships.tenantId, tenantId),
      inArray(schema.tenantMemberships.branchId, branchIds),
      eq(schema.tenantMemberships.role, "broker"),
      eq(schema.tenantMemberships.status, "active"),
    ));
  return rows.map((row) => row.userId);
}

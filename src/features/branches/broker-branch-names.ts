import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";

/** Unidade do cadastro de cada corretor (tenant_memberships.branch_id), para os relatórios em PDF. */
export async function brokerBranchNames(tenantId: string, brokerIds: readonly string[]) {
  const result = new Map<string, string>();
  const ids = [...new Set(brokerIds.filter(Boolean))];
  if (!ids.length) return result;
  const rows = await getDatabase()
    .select({ brokerId: schema.tenantMemberships.userId, branchName: schema.branches.name })
    .from(schema.tenantMemberships)
    .innerJoin(schema.branches, and(eq(schema.branches.id, schema.tenantMemberships.branchId), eq(schema.branches.tenantId, schema.tenantMemberships.tenantId)))
    .where(and(eq(schema.tenantMemberships.tenantId, tenantId), inArray(schema.tenantMemberships.userId, ids)));
  for (const row of rows) if (row.branchName && !result.has(row.brokerId)) result.set(row.brokerId, row.branchName);
  return result;
}

import "server-only";

import { and, desc, eq } from "drizzle-orm";

import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";

import { canRevokeTeamInvitation } from "./invitation-scope";
import { inContextUnit } from "@/shared/auth/unit-scope";

/**
 * Convites esperando o primeiro acesso (tela Convidar, 28/11/2026). Gestor só vê os da própria unidade; supervisor só
 * os dos corretores dele (a mesma regra de quem pode cancelar). Datas em ISO para o componente do navegador.
 */
export async function getPendingInvites(context: TenantContext, limit = 50) {
  if (context.role === "manager" && !context.branchId) return [];
  const rows = await getDatabase()
    .select({
      id: schema.brokerInvitations.id,
      role: schema.brokerInvitations.role,
      branchId: schema.brokerInvitations.branchId,
      supervisorId: schema.brokerInvitations.supervisorId,
      email: schema.brokerInvitations.email,
      deliveryStatus: schema.brokerInvitations.deliveryStatus,
      createdAt: schema.brokerInvitations.createdAt,
      expiresAt: schema.brokerInvitations.expiresAt,
      name: schema.brokerProfiles.professionalName,
      phone: schema.brokerProfiles.phone,
      invitedEmail: schema.brokerProfiles.invitedEmail,
      branchName: schema.branches.name,
    })
    .from(schema.brokerInvitations)
    .leftJoin(schema.brokerProfiles, eq(schema.brokerProfiles.id, schema.brokerInvitations.brokerProfileId))
    .leftJoin(schema.branches, eq(schema.branches.id, schema.brokerInvitations.branchId))
    .where(and(
      eq(schema.brokerInvitations.tenantId, context.tenantId),
      eq(schema.brokerInvitations.status, "PENDING"),
      context.role === "manager" && context.branchId ? inContextUnit(schema.brokerInvitations.branchId, context) : undefined,
    ))
    .orderBy(desc(schema.brokerInvitations.createdAt))
    .limit(limit);

  return rows
    .filter((row) => canRevokeTeamInvitation(context, { userId: null, role: row.role as TenantContext["role"], branchId: row.branchId, supervisorId: row.supervisorId ?? null }))
    .map((row) => ({
      id: row.id,
      name: row.name ?? row.email ?? row.invitedEmail ?? "Convite sem nome",
      phone: row.phone ?? null,
      email: row.email ?? row.invitedEmail ?? null,
      branchName: row.branchName ?? null,
      deliveryStatus: row.deliveryStatus ?? null,
      createdAt: new Date(row.createdAt).toISOString(),
      expiresAt: row.expiresAt ? new Date(row.expiresAt).toISOString() : null,
    }));
}

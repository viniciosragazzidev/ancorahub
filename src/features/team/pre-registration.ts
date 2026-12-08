import "server-only";

import { randomUUID } from "node:crypto";

import { and, asc, eq } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";

import { PRE_REGISTRATION_DOMAIN, preRegistrationEmail, preRegistrationName } from "./pre-registration-core";

export { isPreRegistrationEmail, PRE_REGISTRATION_DOMAIN } from "./pre-registration-core";

/**
 * Cadastro inicial do corretor (08/12/2026): o e-mail de adiantamento traz um código que ninguém tem. O sistema cria o
 * corretor com esse código, sem login e com o vínculo inativo (não recebe lead nem entra na distribuição), e os
 * pedidos já entram no nome dele. Quando a gestão criar o acesso com o mesmo código, `create-user` completa este
 * cadastro e o primeiro acesso reaproveita o mesmo usuário: os contratos seguem com ele.
 *
 * Devolve o id do usuário (o mesmo se o código já tem cadastro inicial) ou null quando o código é de outra pessoa.
 */
export async function preRegisterBroker(input: { tenantId: string; code: string; name: string | null; supervisorId: string | null; branchId: string | null; actorId: string }): Promise<string | null> {
  const db = getDatabase();
  // "0600" no e-mail vira 600 no cadastro, como o código digitado na criação do acesso (07/12/2026).
  const raw = input.code.trim();
  const code = /^[0-9]+$/.test(raw) ? String(Number(raw)) : raw;
  const [existing] = await db.select({ userId: schema.brokerProfiles.userId, email: schema.user.email })
    .from(schema.brokerProfiles)
    .leftJoin(schema.user, eq(schema.user.id, schema.brokerProfiles.userId))
    .where(and(eq(schema.brokerProfiles.tenantId, input.tenantId), eq(schema.brokerProfiles.internalCode, code)))
    .limit(1);
  if (existing) return existing.userId && existing.email?.endsWith(`@${PRE_REGISTRATION_DOMAIN}`) ? existing.userId : null;

  let branchId = input.branchId;
  if (!branchId) {
    const [branch] = await db.select({ id: schema.branches.id }).from(schema.branches)
      .where(and(eq(schema.branches.tenantId, input.tenantId), eq(schema.branches.status, "active")))
      .orderBy(asc(schema.branches.createdAt)).limit(1);
    branchId = branch?.id ?? null;
  }
  if (!branchId) return null;

  const userId = randomUUID();
  const name = preRegistrationName(input.name, code);
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.insert(schema.user).values({ id: userId, name, email: preRegistrationEmail(input.tenantId, code), emailVerified: false, active: false, status: "pending" });
    await tx.insert(schema.tenantMemberships).values({
      id: randomUUID(), tenantId: input.tenantId, userId, branchId, role: "broker", jobTitle: "broker", status: "inactive", supervisorId: input.supervisorId,
    });
    await tx.insert(schema.brokerProfiles).values({
      id: randomUUID(), tenantId: input.tenantId, branchId, userId, internalCode: code, professionalName: name, phone: "",
      lifecycleStatus: "DRAFT", managerId: input.actorId, createdAt: now, updatedAt: now,
    });
    for (const saved of new Set([raw, code])) {
      await tx.insert(schema.brokerExternalCodes).values({ tenantId: input.tenantId, code: saved, brokerId: userId, updatedBy: input.actorId, updatedAt: now }).onConflictDoNothing();
    }
    await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: input.actorId, entidade: "user", entidadeId: userId, acao: "pre_cadastrou_corretor_por_email", metadata: { code } });
  });
  return userId;
}

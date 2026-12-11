import "server-only";

import { randomUUID } from "node:crypto";

import { and, asc, eq, inArray } from "drizzle-orm";

import { getDatabase, schema, type DatabaseExecutor } from "@/shared/db";

import { isPreRegistrationEmail, preRegistrationEmail, preRegistrationName } from "./pre-registration-core";

export { isPreRegistrationEmail, PRE_REGISTRATION_DOMAIN } from "./pre-registration-core";

/**
 * Cadastro inicial do corretor (08/12/2026): o e-mail de adiantamento traz um código que ninguém tem. O sistema cria o
 * corretor com esse código, sem login e com o vínculo inativo (não recebe lead nem entra na distribuição), e os
 * pedidos já entram no nome dele. Quando a gestão criar o acesso com o mesmo código, `create-user` completa este
 * cadastro e o primeiro acesso reaproveita o mesmo usuário: os contratos seguem com ele.
 *
 * Devolve o id de quem tem o código (cadastro inicial ou corretor inativo) ou do novo cadastro; null sem filial ativa.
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
  // O código já é de alguém (cadastro inicial ou corretor inativo, 08/12/2026): o pedido é dessa pessoa.
  if (existing?.userId) return existing.userId;
  const [saved] = await db.select({ brokerId: schema.brokerExternalCodes.brokerId }).from(schema.brokerExternalCodes)
    .where(and(eq(schema.brokerExternalCodes.tenantId, input.tenantId), inArray(schema.brokerExternalCodes.code, [...new Set([raw, code])])))
    .limit(1);
  if (saved?.brokerId) return saved.brokerId;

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

/** Código como fica no cadastro: "0600" vira "600", como na criação do acesso. */
function normalizedCode(value: string) {
  const raw = value.trim();
  return /^[0-9]+$/.test(raw) ? String(Number(raw)) : raw;
}

/** Cadastro inicial (pré-proposta) com este código, se existir: perfil em rascunho com o e-mail interno. */
export async function findPreRegistration(tx: DatabaseExecutor, tenantId: string, code: string) {
  const [row] = await tx.select({ profileId: schema.brokerProfiles.id, userId: schema.brokerProfiles.userId, email: schema.user.email, code: schema.brokerProfiles.internalCode })
    .from(schema.brokerProfiles)
    .innerJoin(schema.user, eq(schema.user.id, schema.brokerProfiles.userId))
    .where(and(eq(schema.brokerProfiles.tenantId, tenantId), eq(schema.brokerProfiles.internalCode, normalizedCode(code)), eq(schema.brokerProfiles.lifecycleStatus, "DRAFT")))
    .limit(1);
  return row?.userId && isPreRegistrationEmail(row.email) ? { profileId: row.profileId, userId: row.userId, code: row.code } : null;
}

/**
 * Supervisor, gestor ou diretor usou o código de uma pré-proposta (11/12/2026): o cadastro de verdade fica com o
 * código e com os pedidos que chegaram por e-mail. Com usuário, os pedidos e os códigos salvos passam para ele; sem
 * usuário (convite ainda não aceito), o usuário da pré-proposta passa a ser o do convite, e o primeiro acesso o
 * reaproveita. A pré-proposta fica arquivada, sem o código. Devolve false quando o código não é de pré-proposta.
 */
export async function absorbPreRegistration(tx: DatabaseExecutor, input: {
  tenantId: string;
  code: string;
  actorId: string;
  target: { profileId: string | null; userId: string | null; email?: string | null; name?: string | null };
}): Promise<boolean> {
  const pre = await findPreRegistration(tx, input.tenantId, input.code);
  if (!pre || pre.profileId === input.target.profileId || pre.userId === input.target.userId) return false;
  const now = new Date();
  // Primeiro solta o código (índice único por empresa), depois o cadastro de verdade pode ficar com ele.
  await tx.update(schema.brokerProfiles)
    .set({ internalCode: `${pre.code}-pre-${pre.profileId.slice(0, 8)}`, lifecycleStatus: "ARCHIVED", userId: input.target.userId ? pre.userId : null, updatedAt: now })
    .where(and(eq(schema.brokerProfiles.id, pre.profileId), eq(schema.brokerProfiles.tenantId, input.tenantId)));
  if (input.target.userId) {
    await tx.update(schema.commissionRequests).set({ brokerId: input.target.userId })
      .where(and(eq(schema.commissionRequests.tenantId, input.tenantId), eq(schema.commissionRequests.brokerId, pre.userId)));
    await tx.update(schema.brokerExternalCodes).set({ brokerId: input.target.userId, updatedBy: input.actorId, updatedAt: now })
      .where(and(eq(schema.brokerExternalCodes.tenantId, input.tenantId), eq(schema.brokerExternalCodes.brokerId, pre.userId)));
  } else if (input.target.profileId) {
    if (input.target.email) {
      const [taken] = await tx.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.email, input.target.email)).limit(1);
      if (taken && taken.id !== pre.userId) throw new Error("Este e-mail já tem acesso no sistema. Use outro e-mail para este corretor.");
    }
    await tx.update(schema.brokerProfiles).set({ userId: pre.userId, updatedAt: now })
      .where(and(eq(schema.brokerProfiles.id, input.target.profileId), eq(schema.brokerProfiles.tenantId, input.tenantId)));
    await tx.update(schema.user).set({ ...(input.target.email ? { email: input.target.email } : {}), ...(input.target.name ? { name: input.target.name } : {}), updatedAt: now })
      .where(eq(schema.user.id, pre.userId));
  }
  await tx.insert(schema.auditLogs).values({
    id: randomUUID(), userId: input.actorId, entidade: "user", entidadeId: input.target.userId ?? pre.userId, acao: "juntou_pre_proposta_ao_corretor",
    metadata: { code: pre.code, preUserId: pre.userId, targetProfileId: input.target.profileId },
  });
  return true;
}

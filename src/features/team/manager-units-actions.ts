"use server";

import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { setSystemSetting } from "@/features/system-settings/queries";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";

import { managerUnitsSettingKey } from "./manager-units";

const inputSchema = z.object({ userId: z.string().min(1).max(80), branchIds: z.array(z.string().min(1).max(80)).max(50) });

/** Outras unidades de um gestor (ficha em Equipe). Só o diretor muda; a unidade do vínculo continua no cadastro. */
export async function setManagerUnitsAction(raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const input = inputSchema.parse(raw);
    const context = await getRequiredTenantContext();
    if (context.role !== "director") return { ok: false, error: "Só o diretor define as unidades de um gestor." };
    const db = getDatabase();
    const [member] = await db.select({ id: schema.tenantMemberships.id, role: schema.tenantMemberships.role, branchId: schema.tenantMemberships.branchId })
      .from(schema.tenantMemberships)
      .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.userId, input.userId)))
      .limit(1);
    if (!member) return { ok: false, error: "Essa pessoa não é da sua empresa." };
    if (member.role !== "manager") return { ok: false, error: "Só gestor pode ter outras unidades." };
    const wanted = [...new Set(input.branchIds)].filter((id) => id !== member.branchId);
    const valid = wanted.length
      ? (await db.select({ id: schema.branches.id }).from(schema.branches)
        .where(and(eq(schema.branches.tenantId, context.tenantId), inArray(schema.branches.id, wanted)))).map((row) => row.id)
      : [];
    await setSystemSetting(managerUnitsSettingKey(context.tenantId, input.userId), JSON.stringify(valid));
    await db.insert(schema.auditLogs).values({
      id: randomUUID(),
      userId: context.userId,
      entidade: "tenant_membership",
      entidadeId: member.id,
      acao: "unidades_do_gestor_atualizadas",
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Não deu para salvar as unidades agora." };
  }
}

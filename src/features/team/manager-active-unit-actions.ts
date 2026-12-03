"use server";

import { cookies } from "next/headers";
import { z } from "zod";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import { and, eq } from "drizzle-orm";

import { ALL_MANAGER_UNITS, listManagerActiveUnits, MANAGER_UNIT_COOKIE } from "./manager-active-unit";

/** Troca a unidade que o gestor está vendo (menu). Só aceita unidade dele e ativa. */
export async function setManagerActiveUnitAction(raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const branchId = z.string().min(1).max(80).parse(raw);
    const context = await getRequiredTenantContext();
    if (context.role !== "manager") return { ok: false, error: "Só gestor troca de unidade por aqui." };
    const [membership] = await getDatabase().select({ branchId: schema.tenantMemberships.branchId })
      .from(schema.tenantMemberships)
      .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.userId, context.userId)))
      .limit(1);
    const units = await listManagerActiveUnits(context.tenantId, context.userId, membership?.branchId ?? null);
    if (branchId === ALL_MANAGER_UNITS ? units.length < 2 : !units.some((unit) => unit.id === branchId)) return { ok: false, error: "Essa unidade não está com você." };
    (await cookies()).set(MANAGER_UNIT_COOKIE, branchId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Não deu para trocar de unidade agora." };
  }
}

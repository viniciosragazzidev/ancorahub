import "server-only";

import { cookies } from "next/headers";
import { and, eq, inArray } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";

import { getManagerUnitIds } from "./manager-units-queries";

/**
 * Unidade ativa do gestor (03/12/2026): o gestor com mais de uma unidade escolhe no menu qual delas está vendo; todas as
 * telas que filtram por `context.branchId` passam a usar essa. O cookie só guarda a escolha: vale apenas se a unidade
 * for dele (vínculo ou outras unidades) e estiver ativa; senão volta para a do vínculo.
 */
export const MANAGER_UNIT_COOKIE = "ah_manager_unit";

export async function readManagerUnitCookie(): Promise<string | null> {
  try {
    return (await cookies()).get(MANAGER_UNIT_COOKIE)?.value || null;
  } catch {
    return null;
  }
}

/** Unidades ativas do gestor, a do vínculo primeiro, com nome. */
export async function listManagerActiveUnits(tenantId: string, userId: string, homeBranchId: string | null) {
  const ids = await getManagerUnitIds(tenantId, userId, homeBranchId);
  if (ids.length < 2) return ids.map((id) => ({ id, name: "" }));
  const rows = await getDatabase().select({ id: schema.branches.id, name: schema.branches.name })
    .from(schema.branches)
    .where(and(eq(schema.branches.tenantId, tenantId), eq(schema.branches.status, "active"), inArray(schema.branches.id, ids)));
  return ids.flatMap((id) => rows.filter((row) => row.id === id));
}

/** Valor do cookie para "Todas as unidades". */
export const ALL_MANAGER_UNITS = "todas";

export async function resolveManagerActiveUnit(tenantId: string, userId: string, homeBranchId: string | null): Promise<{ branchId: string | null; branchIds?: string[] }> {
  const wanted = await readManagerUnitCookie();
  if (!wanted || wanted === homeBranchId) return { branchId: homeBranchId };
  const units = await listManagerActiveUnits(tenantId, userId, homeBranchId).catch(() => []);
  if (wanted === ALL_MANAGER_UNITS) {
    const ids = units.map((unit) => unit.id);
    if (ids.length < 2) return { branchId: homeBranchId };
    return { branchId: homeBranchId && ids.includes(homeBranchId) ? homeBranchId : ids[0]!, branchIds: ids };
  }
  return { branchId: units.some((unit) => unit.id === wanted) ? wanted : homeBranchId };
}

/** Seletor do menu: só para gestor com mais de uma unidade ativa. */
export async function getManagerUnitSwitch(context: { tenantId: string; userId: string; role: string; branchId: string | null; branchIds?: readonly string[] }) {
  if (context.role !== "manager") return null;
  const [membership] = await getDatabase().select({ branchId: schema.tenantMemberships.branchId })
    .from(schema.tenantMemberships)
    .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.userId, context.userId)))
    .limit(1);
  const units = await listManagerActiveUnits(context.tenantId, context.userId, membership?.branchId ?? null);
  if (units.length < 2) return null;
  return {
    options: [{ value: ALL_MANAGER_UNITS, label: "Todas as unidades" }, ...units.map((unit) => ({ value: unit.id, label: unit.name }))],
    unitOptions: units.map((unit) => ({ value: unit.id, label: unit.name })),
    current: context.branchIds?.length ? ALL_MANAGER_UNITS : context.branchId ?? units[0]!.id,
  };
}

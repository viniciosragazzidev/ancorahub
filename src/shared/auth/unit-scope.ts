import { eq, inArray, type SQL } from "drizzle-orm";
import type { AnyColumn } from "drizzle-orm";

/**
 * Unidade da sessão (03/12/2026): o gestor em "Todas as unidades" traz `branchIds`; os demais só `branchId`.
 * Sem `branchIds` tudo se comporta exatamente como a comparação antiga com `branchId`.
 */
type UnitContext = { branchId?: string | null; branchIds?: readonly string[] };

export function contextUnitIds(context: UnitContext): string[] {
  if (context.branchIds?.length) return [...context.branchIds];
  return context.branchId ? [context.branchId] : [];
}

/** `coluna = unidade da sessão`, ou `coluna in (unidades)` no gestor em "Todas as unidades". */
export function inContextUnit(column: AnyColumn | SQL, context: UnitContext): SQL {
  if (context.branchIds && context.branchIds.length > 1) return inArray(column as AnyColumn, [...context.branchIds]);
  return eq(column as AnyColumn, context.branchId as string);
}

/** A unidade é da sessão (a única, ou uma das do gestor em "Todas as unidades"). */
export function isContextUnit(context: UnitContext, branchId: string | null | undefined): boolean {
  if (context.branchIds && context.branchIds.length > 1) return Boolean(branchId) && context.branchIds.includes(branchId!);
  return branchId === context.branchId;
}

/** Unidade para repassar a consultas que aceitam uma ou várias: a lista no gestor em "Todas as unidades". */
export type UnitFilterValue = string | readonly string[];

export function contextUnitValue(context: UnitContext): UnitFilterValue | null {
  if (context.branchIds && context.branchIds.length > 1) return context.branchIds;
  return context.branchId ?? null;
}

/** `coluna = unidade` ou `coluna in (unidades)`; sem valor, nenhum filtro (undefined), como o `x ? eq(...) : undefined` antigo. */
export function matchUnits(column: AnyColumn | SQL, value: UnitFilterValue | null | undefined): SQL | undefined {
  if (!value) return undefined;
  if (typeof value === "string") return eq(column as AnyColumn, value);
  if (!value.length) return undefined;
  return value.length === 1 ? eq(column as AnyColumn, value[0]!) : inArray(column as AnyColumn, [...value]);
}

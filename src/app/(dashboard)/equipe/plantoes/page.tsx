import { redirect } from "next/navigation";

import { getManagerUnitDuties } from "@/features/manager-scope/unit-duty-queries";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

import { UnitDuties1a1 } from "../_components/unit-duties-1a1";

export const dynamic = "force-dynamic";

/**
 * Plantões da unidade (gestor, 10/11; 1:1 com o artifact "Equipe" em 28/11/2026): só os plantões em que há corretor
 * da unidade dele, e dentro de cada um só esses corretores. Só leitura: criar, editar e escalar continua com o diretor.
 */
export default async function UnitDutiesPage() {
  const context = await getRequiredTenantContext();
  if (context.role !== "manager") redirect(context.role === "director" ? "/distribuicao?view=plantao" : "/access-denied");

  const result = await getManagerUnitDuties(context).catch((error) => {
    console.error("[equipe/plantoes] falha ao carregar os plantões da unidade", error instanceof Error ? error.message : error);
    return null;
  });
  const today = result?.days[0] ?? "";
  const state = result === null ? "error" : !context.branchId ? "no-branch" : "ok";
  const occurrences = result?.occurrences ?? [];
  // Mesma ordem de antes: por dia, e dentro do dia na ordem da consulta.
  const ordered = result ? result.days.flatMap((day) => occurrences.filter((occurrence) => occurrence.date === day)) : [];

  return <UnitDuties1a1 occurrences={ordered} today={today} state={state} />;
}

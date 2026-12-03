import { redirect } from "next/navigation";

import { getUnitBrokerIds } from "@/features/manager-scope/unit-brokers";
import { TeamDutyWeek1a1 } from "@/features/team-duty-week/team-duty-week-1a1";
import { buildTeamDutyWeek, teamDutyWeekDays } from "@/features/team-duty-week/week-domain";
import { getTeamDutyWeek } from "@/features/team-duty-week/week-queries";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { contextUnitIds } from "@/shared/auth/unit-scope";

export const dynamic = "force-dynamic";

/**
 * Plantões da unidade (gestor). 02/12/2026: semana de segunda a sexta, 1:1 com o artifact "Plantões · Supervisor e
 * gestor": só os plantões com corretor da unidade, só esses corretores, com presença, falta, troca e convite pendente
 * da unidade. Só leitura: criar, editar e escalar continua com o diretor.
 */
export default async function UnitDutiesPage({ searchParams }: { searchParams: Promise<{ semana?: string }> }) {
  const context = await getRequiredTenantContext();
  if (context.role !== "manager") redirect(context.role === "director" ? "/distribuicao?view=plantao" : "/access-denied");
  const { semana } = await searchParams;
  const emptyWeek = () => buildTeamDutyWeek({ rows: [], brokerIds: [], week: teamDutyWeekDays(semana, new Date()), presence: [], swaps: [], invites: [] });

  if (!context.branchId) return <TeamDutyWeek1a1 week={emptyWeek()} basePath="/equipe/plantoes" state="no-team" />;
  try {
    const brokerIds = await getUnitBrokerIds(context.tenantId, contextUnitIds(context));
    const week = await getTeamDutyWeek({ tenantId: context.tenantId, brokerIds, requestedWeek: semana, inviteBranchId: context.branchId });
    return <TeamDutyWeek1a1 week={week} basePath="/equipe/plantoes" />;
  } catch (error) {
    console.error("[equipe/plantoes] falha ao carregar os plantões da unidade", error instanceof Error ? error.message : error);
    return <TeamDutyWeek1a1 week={emptyWeek()} basePath="/equipe/plantoes" state="error" />;
  }
}

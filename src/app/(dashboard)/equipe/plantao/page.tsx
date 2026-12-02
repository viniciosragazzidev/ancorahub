import { redirect } from "next/navigation";

import { isSupervisorWorkspace } from "@/features/broker-workspace/lite-audience";
import { TeamDutyWeek1a1 } from "@/features/team-duty-week/team-duty-week-1a1";
import { buildTeamDutyWeek, teamDutyWeekDays } from "@/features/team-duty-week/week-domain";
import { getSupervisorTeamBrokerIds, getTeamDutyWeek } from "@/features/team-duty-week/week-queries";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export const dynamic = "force-dynamic";

/**
 * Plantões da equipe (supervisor). 02/12/2026: semana de segunda a sexta, 1:1 com o artifact "Plantões · Supervisor e
 * gestor": os plantões dos corretores da equipe, com presença confirmada, aguardando, falta, pausa e troca. O clique no
 * plantão abre a sheet com os corretores; hoje, cada um abre o plantão dele ao vivo. Só leitura.
 */
export default async function SupervisorDutyPage({ searchParams }: { searchParams: Promise<{ semana?: string }> }) {
  const context = await getRequiredTenantContext();
  if (context.role !== "supervisor" || !(await isSupervisorWorkspace(context))) redirect("/dashboard");
  const { semana } = await searchParams;
  const emptyWeek = () => buildTeamDutyWeek({ rows: [], brokerIds: [], week: teamDutyWeekDays(semana, new Date()), presence: [], swaps: [], invites: [] });

  try {
    const brokerIds = await getSupervisorTeamBrokerIds(context);
    if (!brokerIds.length) return <TeamDutyWeek1a1 week={emptyWeek()} basePath="/equipe/plantao" state="no-team" />;
    const week = await getTeamDutyWeek({ tenantId: context.tenantId, brokerIds, requestedWeek: semana });
    return <TeamDutyWeek1a1 week={week} basePath="/equipe/plantao" />;
  } catch (error) {
    console.error("[equipe/plantao] falha ao carregar os plantões da equipe", error instanceof Error ? error.message : error);
    return <TeamDutyWeek1a1 week={emptyWeek()} basePath="/equipe/plantao" state="error" />;
  }
}

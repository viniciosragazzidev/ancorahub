import { redirect } from "next/navigation";

import { isSupervisorManagementShell, isSupervisorWorkspace } from "@/features/broker-workspace/lite-audience";
import { TeamListsBoard } from "@/features/supervisor-scope/team-lists-board";
import { countPendingSupervisorLeads, isSupervisorImportEnabled, listSupervisorLeadLists, listSupervisorTeamBrokers } from "@/features/supervisor-workspace/lead-import/service";
import { getSupervisorTeamPageData } from "@/features/supervisor-workspace/my-team-queries";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export const dynamic = "force-dynamic";

/**
 * Listas da equipe (1/12/2026): na versão completa do supervisor, as listas que ele importa e distribui só para a
 * equipe. Na versão simples, as listas seguem dentro de Leads (aba Lista).
 */
export default async function TeamListsRoute() {
  const context = await getRequiredTenantContext();
  if (context.role !== "supervisor" || !(await isSupervisorWorkspace(context))) redirect("/access-denied");
  if (!(await isSupervisorManagementShell(context))) redirect("/leads?vista=lista");

  const [lists, brokers, team, canImport, pendingTotal] = await Promise.all([
    listSupervisorLeadLists(context).catch(() => []),
    listSupervisorTeamBrokers(context).catch(() => []),
    getSupervisorTeamPageData().catch(() => null),
    isSupervisorImportEnabled().catch(() => false),
    countPendingSupervisorLeads(context).catch(() => 0),
  ]);
  const open = new Map((team?.members ?? []).map((member) => [member.id, member.inService]));
  const teamBrokers = brokers.map((broker) => ({ id: broker.id, name: broker.name, availability: broker.availability ?? "available", open: open.get(broker.id) ?? 0 }));
  return <TeamListsBoard teamName={team?.team?.name ?? "sua equipe"} lists={lists} team={teamBrokers} canImport={canImport} pendingTotal={pendingTotal} />;
}

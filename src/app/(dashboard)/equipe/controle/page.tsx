import { redirect } from "next/navigation";

import { isSupervisorManagementShell, isSupervisorWorkspace } from "@/features/broker-workspace/lite-audience";
import { TeamControlView } from "@/features/supervisor-scope/team-control-view";
import { getMySupervisorTeamIdentity } from "@/features/supervisor-workspace/my-team-queries";
import { SupervisorControlPanel } from "@/features/supervisor-workspace/supervisor-control-panel";
import { getSupervisorControlData } from "@/features/supervisor-workspace/control-queries";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export const dynamic = "force-dynamic";

export default async function SupervisorControlRoute() {
  const context = await getRequiredTenantContext();
  if (context.role !== "supervisor" || !(await isSupervisorWorkspace(context))) redirect("/access-denied");
  const data = await getSupervisorControlData(context).catch(() => null);
  if (!data) return <section className="arc-venancor min-h-full bg-(--surface) px-4 py-8 text-(--foreground)" role="status"><div className="mx-auto max-w-3xl rounded-2xl bg-(--surface-muted) p-5"><h1 className="text-lg font-medium">Controle indisponível</h1><p className="mt-2 text-sm text-(--text-muted)">Não foi possível carregar os dados da equipe agora. Tente novamente em instantes.</p></div></section>;
  // Versão completa (1/12/2026): a tela do artifact (Controle); a versão simples segue como antes.
  if (await isSupervisorManagementShell(context)) {
    const team = await getMySupervisorTeamIdentity().catch(() => null);
    return <TeamControlView initialData={data} teamName={team?.name ?? "sua equipe"} />;
  }
  return <SupervisorControlPanel initialData={data} />;
}

import { LightDashboardUnavailable } from "@/features/broker-workspace/components/light-dashboard";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

import { getSupervisorPainel } from "./painel-data";
import { SupervisorPainel } from "./supervisor-painel";

/** Início do supervisor (08/12/2026): o que precisa dele agora primeiro, depois a equipe, a meta e o funil. */
export async function SupervisorPainelContent() {
  const context = await getRequiredTenantContext();
  const data = await getSupervisorPainel(context).catch((error: unknown) => {
    console.error("[supervisor-painel] falhou ao montar o Início", error);
    return null;
  });
  if (!data) return <LightDashboardUnavailable />;
  return <SupervisorPainel data={data} />;
}

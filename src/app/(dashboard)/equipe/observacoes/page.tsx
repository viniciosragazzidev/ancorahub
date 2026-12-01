import { redirect } from "next/navigation";

import { isSupervisorWorkspace } from "@/features/broker-workspace/lite-audience";
import { getSupervisorObservationPage } from "@/features/supervisor-workspace/observation-queries";
import { SupervisorObservationsList } from "@/features/supervisor-workspace/observations-list";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export const dynamic = "force-dynamic";

export default async function SupervisorObservationsPage({ searchParams }: { searchParams: Promise<{ corretor?: string; etapa?: string; beforeAt?: string; beforeId?: string }> }) {
  const context = await getRequiredTenantContext();
  if (context.role !== "supervisor" || !(await isSupervisorWorkspace(context))) redirect("/dashboard");
  const params = await searchParams;
  const data = await getSupervisorObservationPage(context, { brokerId: params.corretor, stage: params.etapa, beforeAt: params.beforeAt, beforeId: params.beforeId });
  if (!data) redirect("/dashboard");
  return <SupervisorObservationsList data={data} brokerId={params.corretor ?? ""} stage={params.etapa ?? ""} />;
}

import { redirect } from "next/navigation";

import { ListHeaderStatic, ProspectingUnavailable } from "@/features/prospecting/components/states";
import { ProspectingListWorkspace } from "@/features/prospecting/components/list-workspace";
import s from "@/features/prospecting/components/prospeccao.module.css";
import { canProspect } from "@/features/prospecting/core";
import { loadProspectingList } from "@/features/prospecting/screen";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export const dynamic = "force-dynamic";

/**
 * Prospecção (10/12/2026), 1:1 com o artifact "Marketing · Prospecção": empresas do Rio para oferecer plano PME.
 * Só diretor e gestor; o corretor recebe a empresa interessada como lead na fila dele.
 */
export default async function ProspeccaoPage({ searchParams }: { searchParams: Promise<{ nova?: string }> }) {
  const context = await getRequiredTenantContext();
  if (!canProspect(context.role, context.jobTitle)) redirect("/access-denied");
  const [data, params] = await Promise.all([loadProspectingList(context), searchParams]);
  if (!data.available) {
    return (
      <div className={s.page}>
        <ListHeaderStatic />
        <ProspectingUnavailable />
      </div>
    );
  }
  return <ProspectingListWorkspace data={data} openNew={params.nova === "1"} />;
}

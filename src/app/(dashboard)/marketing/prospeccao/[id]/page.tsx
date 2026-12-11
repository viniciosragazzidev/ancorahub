import { notFound, redirect } from "next/navigation";

import { CampaignWorkspace } from "@/features/prospecting/components/campaign-workspace";
import { ListHeaderStatic, ProspectingUnavailable } from "@/features/prospecting/components/states";
import s from "@/features/prospecting/components/prospeccao.module.css";
import { canProspect } from "@/features/prospecting/core";
import { loadCampaign } from "@/features/prospecting/screen";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export const dynamic = "force-dynamic";

/** Tela de uma prospecção (artifact "Marketing · Prospecção", quadros Prospeccao e Empresa). */
export default async function ProspeccaoCampanhaPage({ params }: { params: Promise<{ id: string }> }) {
  const context = await getRequiredTenantContext();
  if (!canProspect(context.role, context.jobTitle)) redirect("/access-denied");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await loadCampaign(context, id);
  if (!data.available) {
    return (
      <div className={s.page}>
        <ListHeaderStatic />
        <ProspectingUnavailable />
      </div>
    );
  }
  if (!data.found) notFound();
  return <CampaignWorkspace data={data} myId={context.userId} />;
}

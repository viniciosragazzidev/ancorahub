import { notFound, redirect } from "next/navigation";

import { isFinance, isSupervisor, authorizerRolesOf } from "@/features/erp/requests/access";
import { getRequestDetail, isMissingTable, RequestError } from "@/features/erp/requests/service";
import { BrokerRequestDetail } from "@/features/erp/requests/ui/broker-request-detail";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

/** Uma solicitação do corretor: revisão do rascunho (tela 04) ou a situação depois de enviada (tela 06). */
export default async function RequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ leitura?: string }> }) {
  const [{ id }, { leitura }] = await Promise.all([params, searchParams]);
  const context = await getRequiredTenantContext();
  const viewer = { tenantId: context.tenantId, userId: context.userId, role: context.role, jobTitle: context.jobTitle, branchId: context.branchId, branchIds: context.branchIds };
  let detail;
  try {
    detail = await getRequestDetail(viewer, id);
  } catch (error) {
    if (error instanceof RequestError || isMissingTable(error)) notFound();
    throw error;
  }
  // Quem analisa abre a solicitação na própria fila, com o painel de decisão.
  const query = `?id=${encodeURIComponent(id)}`;
  if (context.userId !== detail.brokerId) {
    if (isSupervisor(viewer)) redirect(`/equipe/solicitacoes${query}`);
    if (isFinance(viewer)) redirect(`/financeiro/solicitacoes${query}`);
    if (authorizerRolesOf(viewer).length) redirect(`/autorizacoes${query}`);
  }
  return (
    <div className="arc-venancor">
      <BrokerRequestDetail detail={detail} readFailed={leitura === "falhou"} />
    </div>
  );
}

import { redirect } from "next/navigation";

import { canCreateRequests } from "@/features/erp/requests/access";
import { isMissingTable, listRequests, type RequestListItem } from "@/features/erp/requests/service";
import { MISSING_TABLE_MESSAGE } from "@/features/erp/requests/errors";
import { BrokerRequestList } from "@/features/erp/requests/ui/broker-request-list";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

/** Minhas solicitações de comissão e adiantamento (tela 05). */
export default async function MyRequestsPage() {
  const context = await getRequiredTenantContext();
  if (!canCreateRequests(context)) redirect("/dashboard");
  let items: RequestListItem[] = [];
  let error: string | null = null;
  try {
    items = await listRequests({ tenantId: context.tenantId, userId: context.userId, role: context.role, jobTitle: context.jobTitle, branchId: context.branchId, branchIds: context.branchIds }, "broker");
  } catch (cause) {
    error = isMissingTable(cause) ? MISSING_TABLE_MESSAGE : "A conexão com o servidor caiu. Nada foi perdido.";
    if (!isMissingTable(cause)) console.error("[erp-requests] lista do corretor", cause);
  }
  const month = new Date().toISOString().slice(0, 7);
  const monthCount = items.filter((item) => item.submittedAt?.startsWith(month)).length;
  return (
    <div className="arc-venancor">
      <BrokerRequestList items={items} monthCount={monthCount} error={error} />
    </div>
  );
}

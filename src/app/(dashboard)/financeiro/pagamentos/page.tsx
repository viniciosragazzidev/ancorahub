import { redirect } from "next/navigation";

import { isFinance } from "@/features/erp/requests/access";
import { kindFromParam } from "@/features/erp/requests/contracts";
import { MISSING_TABLE_MESSAGE } from "@/features/erp/requests/errors";
import { todayIso } from "@/features/erp/requests/format";
import { isMissingTable, listRequests, type RequestListItem } from "@/features/erp/requests/service";
import { PaymentsBoard } from "@/features/erp/requests/ui/payments-board";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

/** Pagamentos de comissões e adiantamentos aprovados (tela 12). ?mes=yyyy-mm&visao=dia|mes. */
export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ mes?: string; visao?: string; tipo?: string }> }) {
  const context = await getRequiredTenantContext();
  const viewer = { tenantId: context.tenantId, userId: context.userId, role: context.role, jobTitle: context.jobTitle, branchId: context.branchId, branchIds: context.branchIds };
  if (!isFinance(viewer)) redirect("/dashboard");
  const raw = await searchParams;
  const month = raw.mes && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw.mes) ? raw.mes : todayIso().slice(0, 7);
  const view = raw.visao === "mes" ? "mes" : "dia";
  let items: RequestListItem[] = [];
  let error: string | null = null;
  try {
    items = await listRequests(viewer, "payments", { statuses: ["approved", "paid"], kind: kindFromParam(raw.tipo) });
  } catch (cause) {
    error = isMissingTable(cause) ? MISSING_TABLE_MESSAGE : "A conexão com o servidor caiu. Nada foi perdido.";
    if (!isMissingTable(cause)) console.error("[erp-requests] pagamentos", cause);
  }
  return (
    <div className="arc-venancor">
      <PaymentsBoard items={items} month={month} view={view} error={error} />
    </div>
  );
}

import { redirect } from "next/navigation";

import { pendingAuthorizations, requestKindOf } from "@/features/erp/requests/service";
import { AUTHORIZATION_TAB } from "@/features/erp/requests/ui/authorization-tab";
import { QueuePage } from "@/features/erp/requests/ui/queue-page";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

/**
 * Autorizações pedidas pelo financeiro (tela 11). Desde 04/12/2026, o diretor e o Gerente Financeiro autorizam na
 * própria área: comissão em Comissões, adiantamento em Adiantamentos (aba Autorização). Avisos e links antigos chegam
 * aqui e seguem para lá. A Adm e o gestor continuam com esta fila no menu deles.
 */
export default async function AuthorizationsPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  const context = await getRequiredTenantContext();
  if (context.role === "director" && context.jobTitle !== "plantao") {
    const pending = id ? null : await pendingAuthorizations({ tenantId: context.tenantId, userId: context.userId, role: context.role, jobTitle: context.jobTitle, branchId: context.branchId, branchIds: context.branchIds }).catch(() => null);
    const kind = id ? await requestKindOf(context.tenantId, id).catch(() => null) : pending && pending.advance > 0 && pending.commission === 0 ? "advance" : null;
    const base = kind === "advance" ? "/financeiro/adiantamentos" : "/financeiro/comissoes";
    redirect(`${base}?secao=${AUTHORIZATION_TAB}${id ? `&id=${encodeURIComponent(id)}` : ""}`);
  }
  return <QueuePage scope="manager" selectedId={id ?? null} />;
}

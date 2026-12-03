import "server-only";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

import { isMissingTable } from "../service";
import { MISSING_TABLE_MESSAGE } from "../errors";
import { todayIso } from "../format";
import { getAdmHome, getFinanceHome } from "../home-data";
import { AdmHomeView, FinanceHomeView, greeting, RoleHomeError } from "./role-home";

async function viewerAndName() {
  const context = await getRequiredTenantContext();
  const { getDirectorLiteViewerFirstName } = await import("@/features/dashboard/director-lite-viewer");
  const firstName = await getDirectorLiteViewerFirstName(context.userId).catch(() => null);
  const viewer = { tenantId: context.tenantId, userId: context.userId, role: context.role, jobTitle: context.jobTitle, branchId: context.branchId, branchIds: context.branchIds };
  return { viewer, firstName: firstName ?? "" };
}

function failure(cause: unknown) {
  if (isMissingTable(cause)) return MISSING_TABLE_MESSAGE;
  console.error("[erp-requests] início", cause instanceof Error ? cause.message : cause);
  return "Não carregou o início. Os pedidos continuam salvos e ninguém perdeu nada.";
}

/** Início do Financeiro: fila para aprovar, atrasados e os números do dia e do mês. */
export async function FinanceHomeContent() {
  const { viewer, firstName } = await viewerAndName();
  const date = todayIso();
  try {
    const { home, erpFailed, firstTime } = await getFinanceHome(viewer);
    return <FinanceHomeView firstName={firstName} date={date} home={home} erpFailed={erpFailed} firstTime={firstTime} />;
  } catch (cause) {
    return <RoleHomeError title={greeting(firstName)} date={date} message={failure(cause)} />;
  }
}

/** Início da Adm: o que espera a autorização dela e o que conferir no ERP. */
export async function AdmHomeContent() {
  const { viewer, firstName } = await viewerAndName();
  const date = todayIso();
  try {
    const { home, review } = await getAdmHome(viewer);
    return <AdmHomeView firstName={firstName} date={date} home={home} review={review} reviewHref="/financeiro?status=submitted" />;
  } catch (cause) {
    return <RoleHomeError title={greeting(firstName)} date={date} message={failure(cause)} />;
  }
}

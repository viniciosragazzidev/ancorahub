import { redirect } from "next/navigation";

import { DashboardHeader } from "@/components/dashboard-header";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getCustomRolesWorkspace } from "@/features/custom-roles/service";
import { CustomRolesWorkspace } from "./workspace";
import { isDirectorLitePageOnServer } from "@/features/director-lite/style-flag";
import { CargosLite } from "./_components/cargos-lite";

export default async function CustomRolesPage() {
  const context = await getRequiredTenantContext();
  if (context.role !== "director" || context.customRoleId) redirect("/access-denied");
  const workspace = await getCustomRolesWorkspace();
  const roleCount = workspace.roles.length;
  const summary = `${roleCount.toLocaleString("pt-BR")} ${roleCount === 1 ? "cargo" : "cargos"}`;
  if (await isDirectorLitePageOnServer(context, "/equipe/cargos")) {
    // Cargos 1:1 (28/11/2026): título, números, tabela e gaveta vêm do componente.
    return <CargosLite {...workspace} />;
  }
  return <>
    <DashboardHeader breadcrumb="Equipe / Cargos e permissões" title="Cargos e permissões" summary={summary} />
    <CustomRolesWorkspace {...workspace} />
  </>;
}

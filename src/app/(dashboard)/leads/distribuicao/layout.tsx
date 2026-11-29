import { redirect } from "next/navigation";

import { redirectManagerOutsideAllowedRoutes } from "@/features/manager-scope/deny-manager";
import { isOutsideManagerScope } from "@/features/manager-scope/manager-routes";

/**
 * Distribuição: do diretor. Desde 28/11 o gestor de unidade abre só o Resumo da unidade em /distribuicao (só leitura);
 * os outros endereços da área voltam para a equipe. Marketing e financeiro (papel manager) seguem fora.
 */
export default async function LeadDistributionLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const context = await redirectManagerOutsideAllowedRoutes();
  if (context.role === "manager" && !isOutsideManagerScope(context.role, context.jobTitle)) redirect("/access-denied");
  return children;
}

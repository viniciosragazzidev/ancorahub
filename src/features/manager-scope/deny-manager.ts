import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

import { isManagerRouteAllowed, isOutsideManagerScope, MANAGER_HOME_PATH } from "./manager-routes";

/**
 * Barra o gestor numa área inteira fora da gestão da unidade (10/11). Vai no layout da área: o layout do painel só
 * roda na carga completa, e o layout da área roda também quando se chega a ela por um link dentro do app.
 */
export async function redirectManagerAway() {
  const context = await getRequiredTenantContext();
  if (isOutsideManagerScope(context.role, context.jobTitle)) redirect(MANAGER_HOME_PATH);
  return context;
}

/**
 * Área aberta ao gestor de unidade (28/11): ele entra só nos endereços da lista (manager-routes.ts); o resto da área
 * volta para a equipe. Vai no layout da área, como o de cima. Sem o cabeçalho do endereço, a página decide.
 */
export async function redirectManagerOutsideAllowedRoutes() {
  const context = await getRequiredTenantContext();
  if (!isOutsideManagerScope(context.role, context.jobTitle)) return context;
  const pathname = (await headers()).get("x-pathname") || "";
  if (pathname !== "" && !isManagerRouteAllowed(pathname)) redirect(MANAGER_HOME_PATH);
  return context;
}

import { redirectManagerOutsideAllowedRoutes } from "@/features/manager-scope/deny-manager";

/** Aberta ao gestor de unidade só nos endereços da lista (28/11); cada página filtra pela unidade da sessão. */
export default async function ManagerScopedLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await redirectManagerOutsideAllowedRoutes();
  return children;
}

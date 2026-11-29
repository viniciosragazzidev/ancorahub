import { redirectManagerAway } from "@/features/manager-scope/deny-manager";

/** Venda Automatizada é piloto do diretor: o gestor de unidade não abre (28/11). */
export default async function ManagerBlockedLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await redirectManagerAway();
  return children;
}

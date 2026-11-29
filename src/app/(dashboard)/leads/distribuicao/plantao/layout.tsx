import { redirectManagerAway } from "@/features/manager-scope/deny-manager";

/**
 * Plantões do diretor (escala inteira e todos os leads da ocorrência): o gestor de unidade não abre. Ele acompanha os
 * plantões da unidade em /equipe/plantoes.
 */
export default async function ManagerBlockedLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await redirectManagerAway();
  return children;
}

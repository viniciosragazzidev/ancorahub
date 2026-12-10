import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { canProspect } from "@/features/prospecting/core";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export default async function MarketingLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const context = await getRequiredTenantContext();
  // Papel manager com a função marketing é o time de marketing e abre a área; gestor de unidade e financeiro não (P3, 20/11).
  // Exceção de 10/12/2026: a Prospecção é do diretor e do gestor (a página confere de novo).
  if (context.role === "manager" && context.jobTitle !== "marketing") {
    const pathname = (await headers()).get("x-pathname") || "";
    const prospecting = pathname === "/marketing/prospeccao" || pathname.startsWith("/marketing/prospeccao/");
    if (!prospecting || !canProspect(context.role, context.jobTitle)) redirect("/access-denied");
  }
  return children;
}

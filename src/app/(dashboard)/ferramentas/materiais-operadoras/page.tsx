import { redirect } from "next/navigation";

import { DashboardHeader } from "@/components/dashboard-header";
import litePage from "@/components/lite/page/lite-page.module.css";
import { MaterialsWorkspaceLite } from "@/features/operator-catalog/components/materials-workspace-lite";
import { getCatalogOverview, getReviewQueue, listCarriersForSelect, listOperatorMaterials } from "@/features/operator-catalog/queries";
import { requireCapability } from "@/shared/auth/authorization";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

const count = (value: number, one: string, many: string) => `${value.toLocaleString("pt-BR")} ${value === 1 ? one : many}`;

export const dynamic = "force-dynamic";

/** Operator material catalog: director only (it changes what the quote assistant answers). */
export default async function MateriaisOperadorasPage({ searchParams }: { searchParams: Promise<{ importar?: string }> }) {
  const context = await getRequiredTenantContext();
  await requireCapability(context, "acessar_ferramentas");
  if (context.role !== "director") redirect("/ferramentas");

  const openImport = (await searchParams).importar === "1";
  const [materials, queue, overview, carrierOptions] = await Promise.all([
    listOperatorMaterials(context.tenantId),
    getReviewQueue(context.tenantId),
    getCatalogOverview(context.tenantId),
    listCarriersForSelect(context.tenantId),
  ]);
  // Resumo do topo (anatomia de página), só com o que a página já carrega.
  const toReview = queue.pendingFacts.length;
  const summary = [
    count(overview.carriers.length, "operadora", "operadoras"),
    count(materials.length, "material", "materiais"),
    toReview > 0 ? `${toReview.toLocaleString("pt-BR")} para revisar` : null,
  ].filter(Boolean).join(" · ");

  return (
    <>
      <DashboardHeader breadcrumb="Ferramentas" title="Materiais das operadoras" summary={summary} />
      {/* Crescimento, ensinar a IA (29/11/2026): moldura 1:1 com o artifact, listas de cada visão dentro do cartão. */}
      <main className={litePage.stack}>
        <MaterialsWorkspaceLite
          materials={materials}
          queue={queue}
          carriers={overview.carriers}
          areas={overview.areas}
          carrierOptions={carrierOptions}
          semanticSearch={overview.semanticSearch}
          openImport={openImport}
        />
      </main>
    </>
  );
}

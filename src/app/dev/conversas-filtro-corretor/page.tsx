import "@/components/arc/venancor-scope.css";

import { notFound } from "next/navigation";

import { CorretorFiltroPreview } from "./preview";

/**
 * Prévia do filtro "Corretor" da central de conversas. Só em desenvolvimento, com dados falsos
 * (nenhum banco, nenhuma sessão). Estados: ?estado=fechado | aplicado | vazio
 */
export default async function CorretorFiltroPreviewPage({ searchParams }: { searchParams: Promise<{ estado?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const params = await searchParams;
  return <CorretorFiltroPreview estado={params.estado ?? "fechado"} />;
}

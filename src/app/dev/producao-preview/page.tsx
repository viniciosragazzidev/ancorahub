import "@/components/arc/venancor-scope.css";
import "@/components/arc/director-skin.css";

import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ProductionPreview } from "./preview";

/** Dev-only: Financeiro › Produção com dados de exemplo (sem banco). /dev/producao-preview */
export default function ProductionPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <Suspense fallback={null}><ProductionPreview /></Suspense>;
}

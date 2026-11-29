import "@/components/arc/venancor-scope.css";

import { notFound } from "next/navigation";

import { ConversasLayoutPreview } from "./preview";

/**
 * Prévia da TELA REAL de /conversas (moldura, cabeçalho, abas, lista e painel) com dados falsos.
 * Só em desenvolvimento. Estados: ?estado=fechado | aplicado
 */
export default async function ConversasLayoutPreviewPage({ searchParams }: { searchParams: Promise<{ estado?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const params = await searchParams;
  return <ConversasLayoutPreview estado={params.estado ?? "fechado"} />;
}

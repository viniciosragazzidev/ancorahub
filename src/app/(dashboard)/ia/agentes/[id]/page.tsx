import { notFound } from "next/navigation";

import cm from "@/features/comercial-lite/comercial-1a1.module.css";
import { loadAgentEditor } from "@/features/ai-agents/queries";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { cn } from "@/lib/utils";

import { AgentEditor } from "../_components/agent-editor";
import s from "../_components/agentes.module.css";

export const dynamic = "force-dynamic";

/** Editor de um agente (30/11/2026; 1:1 com o artifact "Agentes da IA"). `system:<função>` abre o pronto, só leitura. */
export default async function AiAgentEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await getRequiredTenantContext();
  const data = await loadAgentEditor(context, decodeURIComponent(id));
  if (!data) notFound();
  return (
    <main className={cn("arc-venancor", cm.gx, cm.main, s.root)} data-skin="diretor">
      <AgentEditor key={`${data.id}:${data.draftVersion ?? "p"}:${data.publishedVersion ?? "n"}`} data={data} />
    </main>
  );
}

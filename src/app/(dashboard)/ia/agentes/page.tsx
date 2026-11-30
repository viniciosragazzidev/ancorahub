import { ComercialPage } from "@/features/comercial-lite/comercial-kit";
import { loadAgentsPage } from "@/features/ai-agents/queries";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

import { AgentsView, NewAgentButton } from "./_components/agents-view";
import s from "./_components/agentes.module.css";

export const dynamic = "force-dynamic";

/**
 * IA › Agentes (30/11/2026; 1:1 com o artifact "Agentes da IA"): os agentes de cada função, prontos (o comportamento
 * de hoje) e personalizados por regra de entrada, com versões, testes e a chave da área. Acesso: o layout de /ia.
 * Plano e riscos: docs/implementations/active/2026-11-30-agentes-ia.md.
 */
export default async function AiAgentsPage() {
  const context = await getRequiredTenantContext();
  const data = await loadAgentsPage(context);
  const customs = data.functions.filter((fn) => fn.assignments.length).length;
  return (
    <div className={s.root} style={{ display: "contents" }}>
      <ComercialPage
        title="Agentes"
        summary={`${data.functions.length} funções com agente${customs ? ` · ${customs} com agente personalizado` : ""}${data.stats.drafts ? ` · ${data.stats.drafts} ${data.stats.drafts === 1 ? "rascunho esperando teste" : "rascunhos esperando teste"}` : ""}`}
        actions={<NewAgentButton canEdit={data.canEdit && data.ready} />}
      >
        <AgentsView data={data} />
      </ComercialPage>
    </div>
  );
}

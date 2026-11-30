/**
 * Prévia de IA › Agentes na moldura real (?tela=agentes e ?tela=agente). Dados de exemplo, sem banco: os botões
 * chamam as ações de verdade, que recusam sem sessão. A tela é a mesma de /ia/agentes. Só desenvolvimento.
 */
import { AgentEditor } from "@/app/(dashboard)/ia/agentes/_components/agent-editor";
import { AgentsView, NewAgentButton } from "@/app/(dashboard)/ia/agentes/_components/agents-view";
import s from "@/app/(dashboard)/ia/agentes/_components/agentes.module.css";
import { ComercialPage } from "@/features/comercial-lite/comercial-kit";
import cm from "@/features/comercial-lite/comercial-1a1.module.css";
import { AGENT_FUNCTIONS, AGENT_FUNCTION_KEYS } from "@/features/ai-agents/functions";
import type { AgentEditorData, AgentsPageData } from "@/features/ai-agents/queries";
import { cn } from "@/lib/utils";

const options: AgentsPageData["options"] = {
  queues: [{ id: "q1", label: "PME Niterói" }, { id: "q2", label: "Geral" }],
  campaigns: [{ id: "c1", label: "MEI 2 vidas" }],
  leadTypes: [{ id: "PF", label: "Pessoa física" }, { id: "PJ", label: "Empresa (PJ)" }],
  people: [{ id: "u1", label: "Rafael Moura" }],
};
const READY_NAMES: Record<string, string> = { attendance: "Ana", auto_sale: "Vendedora", post_sale: "Qualidade", cold_reactivation: "Reativação", follow_up: "Follow-up", after_hours: "Fora do horário", broker_assistant: "Sasá", director_agent: "Agente da direção" };

const DATA: AgentsPageData = {
  ready: true,
  enabled: false,
  lastToggle: null,
  canEdit: true,
  functions: AGENT_FUNCTION_KEYS.map((key) => ({
    key, label: AGENT_FUNCTIONS[key].label, description: AGENT_FUNCTIONS[key].description, color: AGENT_FUNCTIONS[key].color, icon: AGENT_FUNCTIONS[key].icon, readyName: READY_NAMES[key]!,
    assignments: key === "attendance" ? [{ id: "as1", modelId: "anapme", modelName: "Ana PME", rules: { queueIds: ["q1"], campaignIds: ["c1"], leadTypes: [], userIds: [] }, rulesLabel: "Filas: PME Niterói · Campanhas: MEI 2 vidas", updatedAt: "2026-11-30T15:00:00Z", updatedBy: "Vinicios" }] : [],
    conversations7d: key === "attendance" ? 1284 : null, handoffs7d: key === "attendance" ? 228 : null,
  })),
  agents: [
    ...AGENT_FUNCTION_KEYS.map((key) => ({ id: `system:${key}`, fn: key, name: READY_NAMES[key]!, description: AGENT_FUNCTIONS[key].description, color: AGENT_FUNCTIONS[key].color, kind: "ready" as const, state: "published" as const, inUse: `${AGENT_FUNCTIONS[key].label}, padrão`, inUseCount: 1, updatedAt: null, publishedVersion: null, draftVersion: null, versions: [], uses7d: 0, fallbacks7d: 0 })),
    { id: "anapme", fn: "attendance", name: "Ana PME", description: "Atende quem chega pelos anúncios de empresa e confirma CNPJ", color: "blue", kind: "custom", state: "draft", inUse: "Filas: PME Niterói · Campanhas: MEI 2 vidas", inUseCount: 1, updatedAt: "2026-11-30T15:00:00Z", publishedVersion: 3, draftVersion: 4, versions: [{ id: "v4", number: 4, status: "DRAFT", at: "2026-11-30T15:00:00Z", by: "Vinicios", changes: 2 }, { id: "v3", number: 3, status: "PUBLISHED", at: "2026-11-27T19:40:00Z", by: "Vinicios", changes: 0 }, { id: "v2", number: 2, status: "SUPERSEDED", at: "2026-11-21T14:05:00Z", by: "Vinicios", changes: 0 }], uses7d: 312, fallbacks7d: 0 },
  ],
  stats: { customFunctions: 1, conversations7d: 1284, handoffs7d: 228, drafts: 1, draftHint: "Ana PME, teste pendente" },
  options,
};

export function AgentesShellScreen() {
  return (
    <div className={s.root} style={{ display: "contents" }}>
      <ComercialPage title="Agentes" summary="8 funções com agente · 1 com agente personalizado · 1 rascunho esperando teste" actions={<NewAgentButton canEdit />}>
        <AgentsView data={DATA} />
      </ComercialPage>
    </div>
  );
}

const EDITOR: AgentEditorData = {
  ready: true, enabled: false, canEdit: true, id: "anapme", fn: "attendance", kind: "custom", name: "Ana PME", description: "Atende quem chega pelos anúncios de empresa e confirma CNPJ", color: "blue", archived: false,
  baseline: { displayName: "Ana", tone: "friendly", formOfAddress: "voce", maxQuestions: 6 },
  draft: { displayName: "Ana", tone: "friendly", formOfAddress: "voce", length: "short", openingMessage: "Oi, {cliente}! Aqui é a {assistente}, da {empresa}. Vi que você quer um plano para a sua empresa. Ele seria no CNPJ ou no MEI?", objective: "Confirmar CNPJ ou MEI ativo e há quanto tempo, quantas vidas e a cidade, e passar para o corretor de empresa.", guidelines: "Se o cliente disser que não tem CNPJ, explique que o anúncio usa a tabela de empresa e ofereça a cotação no CPF.", neverDo: ["Falar de outra corretora", "Pedir CPF antes da cotação"], maxQuestions: 6, handoffMessage: "Perfeito, {cliente}! Já passei tudo para um corretor de empresa, ele vai te chamar em breve pelo WhatsApp." },
  draftVersion: 4, publishedVersion: 3, publishedAt: "2026-11-27T19:40:00Z", publishedBy: "Vinicios", testReport: null,
  versions: DATA.agents.find((agent) => agent.id === "anapme")!.versions,
  inUse: DATA.functions[0]!.assignments,
  context: { requiredFields: ["Nome", "CNPJ ou MEI", "Tempo de CNPJ", "Vidas", "Idades", "Cidade"], currentMaxQuestions: 6, businessHours: "08:00 às 19:00", businessDays: "1,2,3,4,5,6", companyName: "Âncora Saúde" },
};

export function AgenteShellScreen() {
  return (
    <main className={cn("arc-venancor", cm.gx, cm.main, s.root)} data-skin="diretor">
      <AgentEditor data={EDITOR} />
    </main>
  );
}

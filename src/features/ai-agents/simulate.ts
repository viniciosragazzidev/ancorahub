import "server-only";

/**
 * "Testar o rascunho" do Atendimento (30/11/2026): o simulador de sempre (/api/qualificacao/simulador) com a config do
 * rascunho por cima, sem enviar nada a ninguém. Vale com a chave desligada também: testar não muda produção.
 */
import type { TenantAiAgentConfig } from "@/features/ai-agent/tenant-config";

import { applyAttendanceAgent } from "./adapters";
import { normalizeAgentConfig } from "./config";
import { agentsRepoSafe, getModel, listVersions } from "./repo";

export async function loadAttendanceDraftForTest(tenantId: string, modelId: string) {
  if (modelId.startsWith("system:")) return null;
  const loaded = await agentsRepoSafe(async () => {
    const model = await getModel(tenantId, modelId);
    if (!model || model.functionKey !== "attendance") return null;
    const versions = await listVersions(tenantId, modelId);
    return versions.find((version) => version.status === "DRAFT") ?? versions.find((version) => version.status === "PUBLISHED") ?? null;
  });
  if (!loaded.ready || !loaded.value) return null;
  const config = normalizeAgentConfig("attendance", loaded.value.config);
  return { apply: (base: TenantAiAgentConfig) => applyAttendanceAgent(base, config) };
}

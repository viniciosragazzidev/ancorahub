"use server";

/**
 * Ações da tela IA › Agentes (30/11/2026). Toda ação confere de novo, no servidor, que é o diretor da empresa (nunca
 * "ver como"), grava no histórico (audit_logs, entidade ai_agents) e invalida o cache do resolveAgent na hora.
 */
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";

import { loadTenantAiAgentConfig } from "@/features/ai-agent/tenant-config";
import { invalidateSystemSettingsCache, setSystemSetting } from "@/features/system-settings/queries";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";

import { normalizeAgentConfig, stableConfigString, validateAgentConfig, type AgentConfig } from "./config";
import { AGENT_COLORS, AGENT_FUNCTIONS, isAgentFunctionKey, parseReadyAgentId, type AgentFunctionKey } from "./functions";
import { aiAgentsEnabledKey } from "./hot";
import { canEditAiAgents } from "./permissions";
import { readyAgents, readyStartingConfig } from "./ready";
import * as repo from "./repo";
import { hasEntryRule, parseAgentRules, sameRules } from "./resolve-rules";
import { invalidateAgentsCache } from "./resolve";
import { allScenariosPassed, runAgentScenarios } from "./scenarios";

export type AgentActionResult<T = object> = ({ ok: true } & T) | { ok: false; message: string; issues?: { field: string; message: string }[] };

const MISSING_DB = "Falta rodar a atualização do banco (migration 0249). Até lá, a IA segue o padrão atual.";

async function director(): Promise<{ ok: true; context: TenantContext } | { ok: false; message: string }> {
  const context = await getRequiredTenantContext();
  if (!canEditAiAgents(context)) return { ok: false, message: "Só o diretor muda os agentes." };
  return { ok: true, context };
}

async function audit(context: TenantContext, entidadeId: string, acao: string, metadata: Record<string, unknown> = {}) {
  await getDatabase().insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "ai_agents", entidadeId, acao, metadata, createdAt: new Date() }).catch((error) => {
    console.error("[ai-agents] audit_failed", { acao, error: error instanceof Error ? error.message.slice(0, 160) : "unknown" });
  });
}

function done(tenantId: string) {
  invalidateAgentsCache(tenantId);
  revalidatePath("/ia/agentes");
}

async function guarded<R>(run: () => Promise<R>): Promise<R | { ok: false; message: string }> {
  try {
    return await run();
  } catch (error) {
    if (repo.isAgentsSchemaMissing(error)) return { ok: false, message: MISSING_DB };
    console.error("[ai-agents] action_failed", { error: error instanceof Error ? error.message.slice(0, 200) : "unknown" });
    return { ok: false, message: "Não deu para salvar agora. Nada mudou. Tente de novo." };
  }
}

/** Liga ou desliga os Agentes da empresa. Desligado, toda função volta ao padrão atual na próxima mensagem. */
export async function setAiAgentsEnabledAction(enabled: boolean): Promise<AgentActionResult> {
  return guarded(async () => {
    const who = await director();
    if (!who.ok) return who;
    await setSystemSetting(aiAgentsEnabledKey(who.context.tenantId), enabled ? "true" : "false");
    invalidateSystemSettingsCache();
    await audit(who.context, who.context.tenantId, enabled ? "ai_agents.enabled" : "ai_agents.disabled");
    done(who.context.tenantId);
    return { ok: true };
  });
}

/** Novo agente: começa de um pronto (com os textos de hoje) ou duplica um personalizado. Nasce em rascunho. */
export async function createAgentAction(input: { fn?: string; fromId?: string; name?: string }): Promise<AgentActionResult<{ id: string }>> {
  return guarded(async () => {
    const who = await director();
    if (!who.ok) return who;
    const tenantId = who.context.tenantId;
    let fn: AgentFunctionKey | null = isAgentFunctionKey(input.fn) ? input.fn : null;
    let config: AgentConfig = {};
    let baseName = "";
    let color: string = "blue";
    let basedOn: string | null = null;
    const readyFn = input.fromId ? parseReadyAgentId(input.fromId) : null;
    if (readyFn || (!input.fromId && fn)) {
      fn = readyFn ?? fn!;
      const current = fn === "attendance" ? await loadTenantAiAgentConfig(tenantId).catch(() => null) : null;
      config = readyStartingConfig(fn, { attendance: current });
      baseName = readyAgents(current?.assistantName).find((item) => item.fn === fn)!.name;
      color = AGENT_FUNCTIONS[fn].color;
      basedOn = `system:${fn}`;
    } else if (input.fromId) {
      const model = await repo.getModel(tenantId, input.fromId);
      if (!model) return { ok: false, message: "Esse agente não existe mais." };
      fn = model.functionKey;
      const versions = await repo.listVersions(tenantId, model.id);
      config = normalizeAgentConfig(fn, (versions.find((version) => version.status === "DRAFT") ?? versions.find((version) => version.status === "PUBLISHED"))?.config ?? {});
      baseName = model.name;
      color = model.color;
      basedOn = model.id;
    }
    if (!fn) return { ok: false, message: "Escolha a função do agente." };
    const existing = await repo.listModels(tenantId);
    let name = (input.name?.trim() || `${baseName} (cópia)`).slice(0, 60);
    for (let n = 2; existing.some((model) => model.name.toLowerCase() === name.toLowerCase()); n += 1) name = `${baseName} (cópia ${n})`.slice(0, 60);
    const created = await repo.createModel({ tenantId, fn, name, color, description: null, basedOn, userId: who.context.userId, config: normalizeAgentConfig(fn, config) });
    await audit(who.context, created.modelId, "ai_agents.created", { functionKey: fn, basedOn });
    done(tenantId);
    return { ok: true, id: created.modelId };
  });
}

/** Salva o rascunho (nome, cor e descrição junto). Zera os testes: qualquer edição pede testar de novo. */
export async function saveAgentDraftAction(input: { id: string; name: string; color: string; description: string; config: unknown }): Promise<AgentActionResult<{ changes: number }>> {
  return guarded(async () => {
    const who = await director();
    if (!who.ok) return who;
    const tenantId = who.context.tenantId;
    const model = await repo.getModel(tenantId, input.id);
    if (!model || model.status === "archived") return { ok: false, message: "Esse agente não está mais disponível." };
    const name = input.name.trim();
    if (name.length < 2 || name.length > 60) return { ok: false, message: "O nome interno precisa ter de 2 a 60 letras." };
    const others = await repo.listModels(tenantId);
    if (others.some((item) => item.id !== model.id && item.name.toLowerCase() === name.toLowerCase())) return { ok: false, message: "Já existe um agente com esse nome." };
    const config = normalizeAgentConfig(model.functionKey, input.config);
    const issues = validateAgentConfig(model.functionKey, config);
    if (issues.length) return { ok: false, message: issues[0]!.message, issues };
    await repo.updateModelMeta(tenantId, model.id, { name, color: (AGENT_COLORS as readonly string[]).includes(input.color) ? input.color : model.color, description: input.description.trim().slice(0, 200) || null });
    await repo.saveDraft(tenantId, model.id, config, who.context.userId);
    done(tenantId);
    return { ok: true, changes: 0 };
  });
}

export async function discardAgentDraftAction(id: string): Promise<AgentActionResult> {
  return guarded(async () => {
    const who = await director();
    if (!who.ok) return who;
    await repo.discardDraft(who.context.tenantId, id);
    await audit(who.context, id, "ai_agents.draft_discarded");
    done(who.context.tenantId);
    return { ok: true };
  });
}

/** Roda os 7 testes no rascunho salvo e guarda o resultado com o hash da config testada. */
export async function runAgentTestsAction(id: string): Promise<AgentActionResult<{ results: ReturnType<typeof runAgentScenarios> }>> {
  return guarded(async () => {
    const who = await director();
    if (!who.ok) return who;
    const tenantId = who.context.tenantId;
    const model = await repo.getModel(tenantId, id);
    if (!model) return { ok: false, message: "Esse agente não existe mais." };
    const draft = (await repo.listVersions(tenantId, id)).find((version) => version.status === "DRAFT");
    if (!draft) return { ok: false, message: "Não há rascunho para testar." };
    const current = await loadTenantAiAgentConfig(tenantId).catch(() => null);
    const config = normalizeAgentConfig(model.functionKey, draft.config);
    const results = runAgentScenarios(model.functionKey, config, { requiredFieldsCount: current?.requiredFields?.length ?? 0, currentMaxQuestions: current?.maxQuestions ?? 6 });
    await repo.saveTestReport(tenantId, draft.id, { results, configHash: stableConfigString(config), ranAt: new Date().toISOString() });
    revalidatePath(`/ia/agentes/${id}`);
    return { ok: true, results };
  });
}

/** Publica o rascunho: só com os 7 testes aprovados na config exata que vai ao ar. */
export async function publishAgentAction(id: string): Promise<AgentActionResult<{ version: number }>> {
  return guarded(async () => {
    const who = await director();
    if (!who.ok) return who;
    const tenantId = who.context.tenantId;
    const model = await repo.getModel(tenantId, id);
    if (!model || model.status === "archived") return { ok: false, message: "Esse agente não está mais disponível." };
    const draft = (await repo.listVersions(tenantId, id)).find((version) => version.status === "DRAFT");
    if (!draft) return { ok: false, message: "Não há rascunho para publicar." };
    const config = normalizeAgentConfig(model.functionKey, draft.config);
    if (validateAgentConfig(model.functionKey, config).length) return { ok: false, message: "O rascunho tem campos para corrigir antes de publicar." };
    if (!allScenariosPassed(draft.testReport?.results) || draft.testReport?.configHash !== stableConfigString(config)) {
      return { ok: false, message: "Rode os 7 testes de novo: o rascunho mudou depois do último teste." };
    }
    await repo.publishVersion(tenantId, id, draft.id, who.context.userId);
    await audit(who.context, id, "ai_agents.published", { versionId: draft.id, version: draft.versionNumber, functionKey: model.functionKey });
    done(tenantId);
    revalidatePath(`/ia/agentes/${id}`);
    return { ok: true, version: draft.versionNumber };
  });
}

/** Volta para uma versão publicada antes, em um clique. */
export async function restoreAgentVersionAction(id: string, versionId: string): Promise<AgentActionResult<{ version: number }>> {
  return guarded(async () => {
    const who = await director();
    if (!who.ok) return who;
    const tenantId = who.context.tenantId;
    const version = (await repo.listVersions(tenantId, id)).find((item) => item.id === versionId);
    if (!version || version.status !== "SUPERSEDED") return { ok: false, message: "Só dá para voltar para uma versão publicada antes." };
    await repo.publishVersion(tenantId, id, versionId, who.context.userId);
    await audit(who.context, id, "ai_agents.version_restored", { versionId, version: version.versionNumber });
    done(tenantId);
    revalidatePath(`/ia/agentes/${id}`);
    return { ok: true, version: version.versionNumber };
  });
}

/** Arquiva: bloqueado enquanto o agente estiver em uso numa função. */
export async function archiveAgentAction(id: string): Promise<AgentActionResult> {
  return guarded(async () => {
    const who = await director();
    if (!who.ok) return who;
    const tenantId = who.context.tenantId;
    const inUse = (await repo.listAssignments(tenantId)).filter((item) => item.modelId === id);
    if (inUse.length) return { ok: false, message: "Tire o agente das regras da função antes de arquivar." };
    await repo.setModelStatus(tenantId, id, "archived");
    await audit(who.context, id, "ai_agents.archived");
    done(tenantId);
    return { ok: true };
  });
}

export async function unarchiveAgentAction(id: string): Promise<AgentActionResult> {
  return guarded(async () => {
    const who = await director();
    if (!who.ok) return who;
    await repo.setModelStatus(who.context.tenantId, id, "active");
    await audit(who.context, id, "ai_agents.unarchived");
    done(who.context.tenantId);
    return { ok: true };
  });
}

/** Põe um agente publicado numa função para os leads de uma regra (fila, campanha, tipo ou pessoas). Nunca para todos. */
export async function assignAgentAction(input: { fn: string; modelId: string; rules: unknown }): Promise<AgentActionResult> {
  return guarded(async () => {
    const who = await director();
    if (!who.ok) return who;
    const tenantId = who.context.tenantId;
    if (!isAgentFunctionKey(input.fn)) return { ok: false, message: "Função desconhecida." };
    const rules = parseAgentRules(input.rules);
    if (!hasEntryRule(rules)) return { ok: false, message: "Comece por uma fila, campanha ou tipo de lead. Os demais leads seguem com o pronto." };
    const model = await repo.getModel(tenantId, input.modelId);
    if (!model || model.status === "archived" || model.functionKey !== input.fn) return { ok: false, message: "Esse agente não é desta função." };
    const published = (await repo.listVersions(tenantId, model.id)).find((version) => version.status === "PUBLISHED");
    if (!published) return { ok: false, message: `${model.name} ainda não foi publicado. Rode os testes e publique antes.` };
    const current = (await repo.listAssignments(tenantId)).filter((item) => item.functionKey === input.fn);
    if (current.some((item) => sameRules(item.rules, rules))) return { ok: false, message: "Já existe um agente com essa mesma regra nesta função." };
    await repo.insertAssignment({ tenantId, fn: input.fn, modelId: model.id, rules, priority: 10, userId: who.context.userId });
    await audit(who.context, model.id, "ai_agents.assigned", { functionKey: input.fn, rules });
    done(tenantId);
    return { ok: true };
  });
}

/** Tira uma regra: aqueles leads voltam para o pronto na próxima mensagem. */
export async function removeAssignmentAction(assignmentId: string): Promise<AgentActionResult> {
  return guarded(async () => {
    const who = await director();
    if (!who.ok) return who;
    const removed = await repo.deactivateAssignments(who.context.tenantId, { assignmentId }, who.context.userId);
    if (!removed) return { ok: false, message: "Essa regra já tinha saído." };
    await audit(who.context, assignmentId, "ai_agents.unassigned");
    done(who.context.tenantId);
    return { ok: true };
  });
}

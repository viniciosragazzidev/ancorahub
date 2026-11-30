import "server-only";

/**
 * Dados da tela IA › Agentes (30/11/2026). Tudo no escopo da empresa. Sem as tabelas da 0249, a tela mostra os
 * prontos e o aviso "Falta atualizar o banco"; a IA segue o padrão.
 */
import { sql } from "drizzle-orm";

import { loadTenantAiAgentConfig, type TenantAiAgentConfig } from "@/features/ai-agent/tenant-config";
import { getDatabase } from "@/shared/db";
import type { TenantContext } from "@/shared/auth/types";

import { normalizeAgentConfig, type AgentConfig } from "./config";
import { AGENT_FUNCTIONS, AGENT_FUNCTION_KEYS, parseReadyAgentId, type AgentColor, type AgentFunctionKey, type AgentIcon } from "./functions";
import { isAiAgentsEnabled } from "./hot";
import { canEditAiAgents } from "./permissions";
import { readyAgents, readyStartingConfig } from "./ready";
import { agentsRepoSafe, getModel, listAssignments, listModels, listVersions, usageByVersion, type AgentVersionRow } from "./repo";
import type { AgentRules } from "./resolve-rules";
import type { AgentScenarioResult } from "./scenarios";

type Row = Record<string, unknown>;
const rowsOf = (result: unknown) => (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as Row[];
const safeRows = async (run: () => Promise<unknown>) => { try { return rowsOf(await run()); } catch { return []; } };

export type AgentOption = { id: string; label: string };
export type AgentRuleOptions = { queues: AgentOption[]; campaigns: AgentOption[]; leadTypes: AgentOption[]; people: AgentOption[] };

export type AgentVersionView = { id: string; number: number; status: AgentVersionRow["status"]; at: string; by: string | null; changes: number };
export type AgentAssignmentView = { id: string; modelId: string; modelName: string; rules: AgentRules; rulesLabel: string; updatedAt: string; updatedBy: string | null };

export type AgentListItem = {
  id: string; fn: AgentFunctionKey; name: string; description: string; color: AgentColor; kind: "ready" | "custom";
  state: "published" | "draft" | "draft_only" | "archived"; inUse: string; inUseCount: number; updatedAt: string | null;
  publishedVersion: number | null; draftVersion: number | null; versions: AgentVersionView[]; uses7d: number; fallbacks7d: number;
};

export type AgentFunctionView = {
  key: AgentFunctionKey; label: string; description: string; color: AgentColor; icon: AgentIcon; readyName: string;
  assignments: AgentAssignmentView[]; conversations7d: number | null; handoffs7d: number | null;
};

export type AgentsPageData = {
  ready: boolean;
  enabled: boolean;
  lastToggle: { enabled: boolean; at: string; by: string | null } | null;
  canEdit: boolean;
  functions: AgentFunctionView[];
  agents: AgentListItem[];
  stats: { customFunctions: number; conversations7d: number | null; handoffs7d: number | null; drafts: number; draftHint: string | null };
  options: AgentRuleOptions;
};

export function rulesLabel(rules: AgentRules, options: AgentRuleOptions) {
  const name = (list: AgentOption[], id: string) => list.find((item) => item.id === id)?.label ?? id;
  const parts: string[] = [];
  if (rules.queueIds.length) parts.push(`Filas: ${rules.queueIds.map((id) => name(options.queues, id)).join(", ")}`);
  if (rules.campaignIds.length) parts.push(`Campanhas: ${rules.campaignIds.map((id) => name(options.campaigns, id)).join(", ")}`);
  if (rules.leadTypes.length) parts.push(`Tipo: ${rules.leadTypes.map((id) => name(options.leadTypes, id)).join(", ")}`);
  if (rules.userIds.length) parts.push(`Pessoas: ${rules.userIds.map((id) => name(options.people, id)).join(", ")}`);
  return parts.join(" · ");
}

export async function loadRuleOptions(tenantId: string): Promise<AgentRuleOptions> {
  const db = getDatabase();
  const [queues, campaigns, people] = await Promise.all([
    safeRows(() => db.execute(sql`select id, name from lead_queues where tenant_id = ${tenantId} and status = 'active' and deleted_at is null order by name limit 200`)),
    safeRows(() => db.execute(sql`select campaign_id, name from meta_campaigns where tenant_id = ${tenantId} order by updated_at desc limit 150`)),
    safeRows(() => db.execute(sql`
      select tm.user_id, u.name, tm.role from tenant_memberships tm inner join "user" u on u.id = tm.user_id
      where tm.tenant_id = ${tenantId} and tm.status = 'active' and tm.role in ('broker', 'director', 'manager') order by u.name limit 500`)),
  ]);
  return {
    queues: queues.map((row) => ({ id: String(row.id), label: String(row.name ?? "") })),
    campaigns: campaigns.map((row) => ({ id: String(row.campaign_id), label: String(row.name ?? row.campaign_id) })),
    leadTypes: [{ id: "PF", label: "Pessoa física" }, { id: "PJ", label: "Empresa (PJ)" }, { id: "PME", label: "PME" }, { id: "MEI", label: "MEI" }],
    people: people.map((row) => ({ id: String(row.user_id), label: `${String(row.name ?? "")}${row.role === "director" ? " (diretor)" : row.role === "manager" ? " (gestor)" : ""}` })),
  };
}

async function lastToggle(tenantId: string) {
  const [row] = await safeRows(() => getDatabase().execute(sql`
    select a.acao, a.created_at, u.name from audit_logs a left join "user" u on u.id = a.user_id
    where a.entidade = 'ai_agents' and a.entidade_id = ${tenantId} and a.acao in ('ai_agents.enabled', 'ai_agents.disabled')
    order by a.created_at desc limit 1`));
  return row ? { enabled: row.acao === "ai_agents.enabled", at: new Date(row.created_at as string).toISOString(), by: row.name ? String(row.name) : null } : null;
}

async function attendanceNumbers(tenantId: string) {
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [row] = await safeRows(() => getDatabase().execute(sql`
    select count(*)::int as total, count(*) filter (where transferred_at is not null)::int as handoffs
    from ai_conversations where tenant_id = ${tenantId} and started_at >= ${since}::timestamptz`));
  return row ? { total: Number(row.total ?? 0), handoffs: Number(row.handoffs ?? 0) } : null;
}

function versionViews(versions: AgentVersionRow[]): AgentVersionView[] {
  return versions.map((version) => ({
    id: version.id, number: version.versionNumber, status: version.status, at: version.publishedAt ?? version.updatedAt,
    by: version.publishedByName ?? version.createdByName, changes: 0,
  }));
}

export async function loadAgentsPage(context: TenantContext): Promise<AgentsPageData> {
  const tenantId = context.tenantId;
  const [enabled, toggle, options, attendance, current] = await Promise.all([
    isAiAgentsEnabled(tenantId),
    lastToggle(tenantId),
    loadRuleOptions(tenantId),
    attendanceNumbers(tenantId),
    loadTenantAiAgentConfig(tenantId).catch(() => null),
  ]);
  const since = new Date(Date.now() - 7 * 86_400_000);
  const loaded = await agentsRepoSafe(async () => {
    const [models, versions, assignments, usage] = await Promise.all([listModels(tenantId), listVersions(tenantId), listAssignments(tenantId), usageByVersion(tenantId, since)]);
    return { models, versions, assignments, usage };
  });
  const repo = loaded.ready ? loaded.value : { models: [], versions: [], assignments: [], usage: [] };
  const ready = readyAgents(current?.assistantName);
  const modelName = new Map(repo.models.map((model) => [model.id, model.name]));
  const versionNumber = (modelId: string, status: string) => repo.versions.find((version) => version.modelId === modelId && version.status === status)?.versionNumber ?? null;

  const functions: AgentFunctionView[] = AGENT_FUNCTION_KEYS.map((key) => {
    const def = AGENT_FUNCTIONS[key];
    return {
      key, label: def.label, description: def.description, color: def.color, icon: def.icon,
      readyName: ready.find((item) => item.fn === key)!.name,
      assignments: repo.assignments.filter((item) => item.functionKey === key).map((item) => ({
        id: item.id, modelId: item.modelId, modelName: modelName.get(item.modelId) ?? "Agente", rules: item.rules, rulesLabel: rulesLabel(item.rules, options),
        updatedAt: item.updatedAt, updatedBy: item.updatedByName,
      })),
      conversations7d: key === "attendance" ? attendance?.total ?? null : null,
      handoffs7d: key === "attendance" ? attendance?.handoffs ?? null : null,
    };
  });

  const agents: AgentListItem[] = [
    ...ready.map((item): AgentListItem => {
      const covered = functions.find((fn) => fn.key === item.fn)!;
      return {
        id: `system:${item.fn}`, fn: item.fn, name: item.name, description: item.description, color: AGENT_FUNCTIONS[item.fn].color, kind: "ready", state: "published",
        inUse: covered.assignments.length ? `${AGENT_FUNCTIONS[item.fn].label}, demais leads` : `${AGENT_FUNCTIONS[item.fn].label}, padrão`, inUseCount: 1,
        updatedAt: null, publishedVersion: null, draftVersion: null, versions: [], uses7d: 0, fallbacks7d: 0,
      };
    }),
    ...repo.models.map((model): AgentListItem => {
      const versions = repo.versions.filter((version) => version.modelId === model.id);
      const published = versionNumber(model.id, "PUBLISHED");
      const draft = versionNumber(model.id, "DRAFT");
      const using = repo.assignments.filter((item) => item.modelId === model.id);
      const usage = repo.usage.filter((item) => versions.some((version) => version.id === item.versionId));
      return {
        id: model.id, fn: model.functionKey, name: model.name, description: model.description ?? "", color: (model.color as AgentColor) ?? "blue", kind: "custom",
        state: model.status === "archived" ? "archived" : published ? (draft ? "draft" : "published") : "draft_only",
        inUse: using.length ? using.map((item) => rulesLabel(item.rules, options)).join("; ") : "Nenhuma", inUseCount: using.length,
        updatedAt: model.updatedAt, publishedVersion: published, draftVersion: draft, versions: versionViews(versions),
        uses7d: usage.reduce((sum, item) => sum + item.uses, 0), fallbacks7d: usage.reduce((sum, item) => sum + item.fallbacks, 0),
      };
    }),
  ];
  const drafts = agents.filter((agent) => agent.kind === "custom" && (agent.state === "draft" || agent.state === "draft_only"));
  return {
    ready: loaded.ready,
    enabled,
    lastToggle: toggle,
    canEdit: canEditAiAgents(context),
    functions,
    agents,
    stats: {
      customFunctions: functions.filter((fn) => fn.assignments.length > 0).length,
      conversations7d: attendance?.total ?? null,
      handoffs7d: attendance?.handoffs ?? null,
      drafts: drafts.length,
      draftHint: drafts[0] ? `${drafts[0].name}, teste pendente` : null,
    },
    options,
  };
}

export type AgentEditorData = {
  ready: boolean;
  enabled: boolean;
  canEdit: boolean;
  id: string;
  fn: AgentFunctionKey;
  kind: "ready" | "custom";
  name: string;
  description: string;
  color: AgentColor;
  archived: boolean;
  /** O que vale hoje (pronto) ou a versão publicada. */
  baseline: AgentConfig;
  /** O rascunho em edição (personalizado) ou o ponto de partida de quem duplica (pronto). */
  draft: AgentConfig;
  draftVersion: number | null;
  publishedVersion: number | null;
  publishedAt: string | null;
  publishedBy: string | null;
  testReport: { results: AgentScenarioResult[]; configHash: string; ranAt: string } | null;
  versions: AgentVersionView[];
  inUse: AgentAssignmentView[];
  context: { requiredFields: string[]; currentMaxQuestions: number; businessHours: string | null; businessDays: string | null; companyName: string | null };
};

export async function loadAgentEditor(context: TenantContext, id: string): Promise<AgentEditorData | null> {
  const tenantId = context.tenantId;
  const [enabled, current, options, tenantRow] = await Promise.all([
    isAiAgentsEnabled(tenantId),
    loadTenantAiAgentConfig(tenantId).catch((): TenantAiAgentConfig | null => null),
    loadRuleOptions(tenantId),
    safeRows(() => getDatabase().execute(sql`select name from tenants where id = ${tenantId} limit 1`)),
  ]);
  const editorContext = {
    requiredFields: current?.requiredFields ?? [],
    currentMaxQuestions: current?.maxQuestions ?? 6,
    businessHours: current?.businessHoursStart && current?.businessHoursEnd ? `${current.businessHoursStart} às ${current.businessHoursEnd}` : null,
    businessDays: current?.businessDays ?? null,
    companyName: tenantRow[0]?.name ? String(tenantRow[0].name) : null,
  };
  const readyFn = parseReadyAgentId(id);
  if (readyFn) {
    const loaded = await agentsRepoSafe(() => listAssignments(tenantId));
    const item = readyAgents(current?.assistantName).find((agent) => agent.fn === readyFn)!;
    const starting = readyStartingConfig(readyFn, { attendance: current });
    return {
      ready: loaded.ready, enabled, canEdit: canEditAiAgents(context), id, fn: readyFn, kind: "ready", name: item.name, description: item.description,
      color: AGENT_FUNCTIONS[readyFn].color, archived: false, baseline: starting, draft: starting, draftVersion: null, publishedVersion: null,
      publishedAt: null, publishedBy: null, testReport: null, versions: [], inUse: [], context: editorContext,
    };
  }
  const loaded = await agentsRepoSafe(async () => {
    const model = await getModel(tenantId, id);
    if (!model) return null;
    const [versions, assignments] = await Promise.all([listVersions(tenantId, id), listAssignments(tenantId)]);
    return { model, versions, assignments: assignments.filter((item) => item.modelId === id) };
  });
  if (!loaded.ready || !loaded.value) return null;
  const { model, versions, assignments } = loaded.value;
  const published = versions.find((version) => version.status === "PUBLISHED") ?? null;
  const draft = versions.find((version) => version.status === "DRAFT") ?? null;
  const modelNames = new Map([[model.id, model.name]]);
  return {
    ready: true, enabled, canEdit: canEditAiAgents(context), id: model.id, fn: model.functionKey, kind: "custom", name: model.name,
    description: model.description ?? "", color: model.color as AgentColor, archived: model.status === "archived",
    baseline: normalizeAgentConfig(model.functionKey, published?.config ?? {}),
    draft: normalizeAgentConfig(model.functionKey, (draft ?? published)?.config ?? {}),
    draftVersion: draft?.versionNumber ?? null, publishedVersion: published?.versionNumber ?? null,
    publishedAt: published?.publishedAt ?? null, publishedBy: published?.publishedByName ?? null,
    testReport: draft?.testReport ?? null, versions: versionViews(versions),
    inUse: assignments.map((item) => ({ id: item.id, modelId: item.modelId, modelName: modelNames.get(item.modelId) ?? model.name, rules: item.rules, rulesLabel: rulesLabel(item.rules, options), updatedAt: item.updatedAt, updatedBy: item.updatedByName })),
    context: editorContext,
  };
}

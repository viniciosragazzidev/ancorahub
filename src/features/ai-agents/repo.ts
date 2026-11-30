import "server-only";

/**
 * Acesso às tabelas dos Agentes da IA (migration 0249). SQL próprio, fora do schema.ts, de propósito: assim nada do
 * resto do sistema lê essas tabelas e o código sobe antes da migration sem quebrar. Toda leitura passa por
 * `agentsRepoSafe`: tabela ausente vira `{ ready: false }` (a tela avisa e a IA segue o padrão). Toda consulta tem
 * tenant_id.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";

import { getDatabase } from "@/shared/db";
import { postgresErrorCode } from "@/shared/db/postgres-errors";

import type { AgentConfig } from "./config";
import type { AgentFunctionKey } from "./functions";
import type { AgentEventKind } from "./health-rules";
import { parseAgentRules, type AgentRules } from "./resolve-rules";
import type { AgentScenarioResult } from "./scenarios";

export type AgentModelRow = {
  id: string; functionKey: AgentFunctionKey; name: string; color: string; description: string | null; basedOn: string | null;
  status: "active" | "archived"; createdByName: string | null; createdAt: string; updatedAt: string;
};
export type AgentVersionStatus = "DRAFT" | "PUBLISHED" | "SUPERSEDED" | "DISCARDED";
export type AgentVersionRow = {
  id: string; modelId: string; versionNumber: number; status: AgentVersionStatus; config: AgentConfig;
  testReport: { results: AgentScenarioResult[]; configHash: string; ranAt: string } | null;
  createdByName: string | null; publishedByName: string | null; publishedAt: string | null; createdAt: string; updatedAt: string;
};
export type AgentAssignmentRow = { id: string; functionKey: AgentFunctionKey; modelId: string; rules: AgentRules; priority: number; active: boolean; updatedByName: string | null; updatedAt: string };

type Row = Record<string, unknown>;
function rowsOf(result: unknown) {
  return (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as Row[];
}
const iso = (value: unknown) => (value === null || value === undefined ? null : new Date(value as string).toISOString());
const str = (value: unknown) => (value === null || value === undefined ? null : String(value));
const json = <T>(value: unknown, fallback: T): T => {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") { try { return JSON.parse(value) as T; } catch { return fallback; } }
  return value as T;
};

/** Tabela ou coluna que ainda não existe: a migration 0249 não rodou. */
export function isAgentsSchemaMissing(error: unknown) {
  const code = postgresErrorCode(error);
  return code === "42P01" || code === "42703";
}

export type RepoResult<T> = { ready: true; value: T } | { ready: false };

export async function agentsRepoSafe<T>(run: () => Promise<T>): Promise<RepoResult<T>> {
  try {
    return { ready: true, value: await run() };
  } catch (error) {
    if (isAgentsSchemaMissing(error)) return { ready: false };
    throw error;
  }
}

const db = () => getDatabase();

function toModel(row: Row): AgentModelRow {
  return {
    id: String(row.id), functionKey: String(row.function_key) as AgentFunctionKey, name: String(row.name ?? ""), color: String(row.color ?? "blue"),
    description: str(row.description), basedOn: str(row.based_on), status: row.status === "archived" ? "archived" : "active",
    createdByName: str(row.created_by_name), createdAt: iso(row.created_at)!, updatedAt: iso(row.updated_at)!,
  };
}
function toVersion(row: Row): AgentVersionRow {
  return {
    id: String(row.id), modelId: String(row.model_id), versionNumber: Number(row.version_number ?? 0), status: String(row.status) as AgentVersionStatus,
    config: json<AgentConfig>(row.config, {}), testReport: json(row.test_report, null),
    createdByName: str(row.created_by_name), publishedByName: str(row.published_by_name), publishedAt: iso(row.published_at), createdAt: iso(row.created_at)!, updatedAt: iso(row.updated_at)!,
  };
}
function toAssignment(row: Row): AgentAssignmentRow {
  return {
    id: String(row.id), functionKey: String(row.function_key) as AgentFunctionKey, modelId: String(row.model_id), rules: parseAgentRules(json(row.rules, {})),
    priority: Number(row.priority ?? 10), active: row.active === true || row.active === "t", updatedByName: str(row.updated_by_name), updatedAt: iso(row.updated_at)!,
  };
}

export async function listModels(tenantId: string) {
  return rowsOf(await db().execute(sql`
    select m.*, u.name as created_by_name from ai_agent_models m left join "user" u on u.id = m.created_by
    where m.tenant_id = ${tenantId} order by m.updated_at desc`)).map(toModel);
}

export async function getModel(tenantId: string, modelId: string) {
  const [row] = rowsOf(await db().execute(sql`
    select m.*, u.name as created_by_name from ai_agent_models m left join "user" u on u.id = m.created_by
    where m.tenant_id = ${tenantId} and m.id = ${modelId} limit 1`));
  return row ? toModel(row) : null;
}

export async function listVersions(tenantId: string, modelId?: string) {
  return rowsOf(await db().execute(sql`
    select v.*, cu.name as created_by_name, pu.name as published_by_name
    from ai_agent_model_versions v
    left join "user" cu on cu.id = v.created_by
    left join "user" pu on pu.id = v.published_by
    where v.tenant_id = ${tenantId} ${modelId ? sql`and v.model_id = ${modelId}` : sql``} and v.status <> 'DISCARDED'
    order by v.model_id, v.version_number desc`)).map(toVersion);
}

export async function listAssignments(tenantId: string) {
  return rowsOf(await db().execute(sql`
    select a.*, u.name as updated_by_name from ai_agent_assignments a left join "user" u on u.id = a.updated_by
    where a.tenant_id = ${tenantId} and a.active = true order by a.function_key, a.priority, a.updated_at desc`)).map(toAssignment);
}

/** O caminho quente: atribuições ativas da função com a versão publicada do agente (uma consulta, índice por tenant+função). */
export async function loadActiveAssignments(tenantId: string, fn: AgentFunctionKey) {
  return rowsOf(await db().execute(sql`
    select a.id as assignment_id, a.model_id, a.rules, a.priority, a.updated_at, v.id as version_id, v.config
    from ai_agent_assignments a
    inner join ai_agent_models m on m.id = a.model_id and m.tenant_id = a.tenant_id and m.status = 'active'
    inner join ai_agent_model_versions v on v.model_id = a.model_id and v.tenant_id = a.tenant_id and v.status = 'PUBLISHED'
    where a.tenant_id = ${tenantId} and a.function_key = ${fn} and a.active = true`)).map((row) => ({
    assignmentId: String(row.assignment_id), modelId: String(row.model_id), rules: parseAgentRules(json(row.rules, {})), priority: Number(row.priority ?? 10),
    updatedAt: iso(row.updated_at)!, versionId: String(row.version_id), config: json<unknown>(row.config, {}),
  }));
}

export async function getPin(tenantId: string, fn: AgentFunctionKey, conversationKey: string) {
  const [row] = rowsOf(await db().execute(sql`
    select p.version_id, v.model_id, v.config from ai_agent_conversation_pins p
    inner join ai_agent_model_versions v on v.id = p.version_id and v.tenant_id = p.tenant_id
    where p.tenant_id = ${tenantId} and p.function_key = ${fn} and p.conversation_key = ${conversationKey} limit 1`));
  return row ? { versionId: String(row.version_id), modelId: String(row.model_id), config: json<unknown>(row.config, {}) } : null;
}

export async function savePin(tenantId: string, fn: AgentFunctionKey, conversationKey: string, versionId: string) {
  await db().execute(sql`
    insert into ai_agent_conversation_pins (tenant_id, function_key, conversation_key, version_id)
    values (${tenantId}, ${fn}, ${conversationKey}, ${versionId}) on conflict do nothing`);
}

export async function insertEvent(input: { tenantId: string; fn: AgentFunctionKey; modelId?: string | null; versionId?: string | null; kind: AgentEventKind; detail?: string | null }) {
  await db().execute(sql`
    insert into ai_agent_events (id, tenant_id, function_key, model_id, version_id, kind, detail)
    values (${randomUUID()}, ${input.tenantId}, ${input.fn}, ${input.modelId ?? null}, ${input.versionId ?? null}, ${input.kind}, ${input.detail?.slice(0, 300) ?? null})`);
}

/** Usos e falhas de uma versão na janela; falhas da IA nas conversas fixadas nela vêm de ai_attendance_logs. */
export async function versionHealth(tenantId: string, versionId: string, since: Date) {
  const [row] = rowsOf(await db().execute(sql`
    select
      (select count(*)::int from ai_agent_events e where e.tenant_id = ${tenantId} and e.version_id = ${versionId} and e.kind = 'applied' and e.created_at >= ${since.toISOString()}::timestamptz) as uses,
      (select count(*)::int from ai_agent_events e where e.tenant_id = ${tenantId} and e.version_id = ${versionId} and e.kind = 'fallback' and e.created_at >= ${since.toISOString()}::timestamptz) as fallbacks,
      (select count(*)::int from ai_attendance_logs l
        inner join ai_agent_conversation_pins p on p.tenant_id = l.tenant_id and p.conversation_key = l.conversation_id and p.version_id = ${versionId}
        where l.tenant_id = ${tenantId} and l.status <> 'success' and l.created_at >= ${since.toISOString()}::timestamptz) as ai_failures`));
  return { uses: Number(row?.uses ?? 0), failures: Number(row?.fallbacks ?? 0) + Number(row?.ai_failures ?? 0) };
}

/** Uso de cada versão em 7 dias (números da gaveta). */
export async function usageByVersion(tenantId: string, since: Date) {
  return rowsOf(await db().execute(sql`
    select version_id, count(*) filter (where kind = 'applied')::int as uses, count(*) filter (where kind = 'fallback')::int as fallbacks
    from ai_agent_events where tenant_id = ${tenantId} and created_at >= ${since.toISOString()}::timestamptz and version_id is not null
    group by version_id`)).map((row) => ({ versionId: String(row.version_id), uses: Number(row.uses ?? 0), fallbacks: Number(row.fallbacks ?? 0) }));
}

export async function lastEvent(tenantId: string, kind: AgentEventKind, since: Date) {
  const [row] = rowsOf(await db().execute(sql`
    select created_at from ai_agent_events where tenant_id = ${tenantId} and kind = ${kind} and created_at >= ${since.toISOString()}::timestamptz
    order by created_at desc limit 1`));
  return row ? iso(row.created_at) : null;
}

/* ------------------------------------------------------------------ escrita (server actions) */

export async function createModel(input: { tenantId: string; fn: AgentFunctionKey; name: string; color: string; description: string | null; basedOn: string | null; userId: string; config: AgentConfig }) {
  const modelId = randomUUID();
  const versionId = randomUUID();
  await db().transaction(async (tx) => {
    await tx.execute(sql`
      insert into ai_agent_models (id, tenant_id, function_key, name, color, description, based_on, status, created_by)
      values (${modelId}, ${input.tenantId}, ${input.fn}, ${input.name}, ${input.color}, ${input.description}, ${input.basedOn}, 'active', ${input.userId})`);
    await tx.execute(sql`
      insert into ai_agent_model_versions (id, tenant_id, model_id, version_number, status, config, created_by)
      values (${versionId}, ${input.tenantId}, ${modelId}, 1, 'DRAFT', ${JSON.stringify(input.config)}::jsonb, ${input.userId})`);
  });
  return { modelId, versionId };
}

export async function updateModelMeta(tenantId: string, modelId: string, meta: { name: string; color: string; description: string | null }) {
  await db().execute(sql`
    update ai_agent_models set name = ${meta.name}, color = ${meta.color}, description = ${meta.description}, updated_at = now()
    where tenant_id = ${tenantId} and id = ${modelId}`);
}

/** Grava o rascunho: atualiza o que existe ou cria a próxima versão. Zera o teste. */
export async function saveDraft(tenantId: string, modelId: string, config: AgentConfig, userId: string) {
  const versions = await listVersions(tenantId, modelId);
  const draft = versions.find((version) => version.status === "DRAFT");
  if (draft) {
    await db().execute(sql`
      update ai_agent_model_versions set config = ${JSON.stringify(config)}::jsonb, test_report = null, updated_at = now()
      where tenant_id = ${tenantId} and id = ${draft.id}`);
    return draft.id;
  }
  const id = randomUUID();
  const next = Math.max(0, ...versions.map((version) => version.versionNumber)) + 1;
  await db().execute(sql`
    insert into ai_agent_model_versions (id, tenant_id, model_id, version_number, status, config, created_by)
    values (${id}, ${tenantId}, ${modelId}, ${next}, 'DRAFT', ${JSON.stringify(config)}::jsonb, ${userId})`);
  return id;
}

export async function discardDraft(tenantId: string, modelId: string) {
  await db().execute(sql`
    update ai_agent_model_versions set status = 'DISCARDED', updated_at = now()
    where tenant_id = ${tenantId} and model_id = ${modelId} and status = 'DRAFT'`);
}

export async function saveTestReport(tenantId: string, versionId: string, report: { results: AgentScenarioResult[]; configHash: string; ranAt: string }) {
  await db().execute(sql`
    update ai_agent_model_versions set test_report = ${JSON.stringify(report)}::jsonb, updated_at = now()
    where tenant_id = ${tenantId} and id = ${versionId} and status = 'DRAFT'`);
}

/** Publica a versão (rascunho ou anterior): a publicada de antes vira SUPERSEDED. */
export async function publishVersion(tenantId: string, modelId: string, versionId: string, userId: string) {
  await db().transaction(async (tx) => {
    await tx.execute(sql`
      update ai_agent_model_versions set status = 'SUPERSEDED', updated_at = now()
      where tenant_id = ${tenantId} and model_id = ${modelId} and status = 'PUBLISHED' and id <> ${versionId}`);
    await tx.execute(sql`
      update ai_agent_model_versions set status = 'PUBLISHED', published_by = ${userId}, published_at = now(), updated_at = now()
      where tenant_id = ${tenantId} and model_id = ${modelId} and id = ${versionId}`);
    await tx.execute(sql`update ai_agent_models set updated_at = now() where tenant_id = ${tenantId} and id = ${modelId}`);
  });
}

export async function setModelStatus(tenantId: string, modelId: string, status: "active" | "archived") {
  await db().execute(sql`update ai_agent_models set status = ${status}, updated_at = now() where tenant_id = ${tenantId} and id = ${modelId}`);
}

export async function insertAssignment(input: { tenantId: string; fn: AgentFunctionKey; modelId: string; rules: AgentRules; priority: number; userId: string }) {
  const id = randomUUID();
  await db().execute(sql`
    insert into ai_agent_assignments (id, tenant_id, function_key, model_id, rules, priority, active, updated_by)
    values (${id}, ${input.tenantId}, ${input.fn}, ${input.modelId}, ${JSON.stringify(input.rules)}::jsonb, ${input.priority}, true, ${input.userId})`);
  return id;
}

export async function deactivateAssignments(tenantId: string, where: { assignmentId?: string; modelId?: string }, userId: string | null) {
  if (!where.assignmentId && !where.modelId) return 0;
  const result = await db().execute(sql`
    update ai_agent_assignments set active = false, updated_by = ${userId}, updated_at = now()
    where tenant_id = ${tenantId} and active = true
      ${where.assignmentId ? sql`and id = ${where.assignmentId}` : sql``}
      ${where.modelId ? sql`and model_id = ${where.modelId}` : sql``}
    returning id`);
  return rowsOf(result).length;
}

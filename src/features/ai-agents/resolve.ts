import "server-only";

/**
 * Qual agente vale agora para um lead numa função (30/11/2026). Só roda com a chave ligada (ver hot.ts).
 * Uma consulta indexada por empresa+função, em cache de 20 s e invalidada na hora em toda ação da tela. Sem
 * atribuição personalizada, tabela ausente, config inválida, erro ou mais de 300 ms: devolve o pronto ("system").
 */
import { sql } from "drizzle-orm";

import { TtlCache } from "@/shared/cache/ttl-cache";
import { getDatabase } from "@/shared/db";

import { normalizeAgentConfig, validateAgentConfig, type AgentConfig } from "./config";
import type { AgentFunctionKey } from "./functions";
import { agentsRepoSafe, getPin, insertEvent, loadActiveAssignments, savePin } from "./repo";
import { pickAssignment, pinnedVersionStillValid, type AgentLeadContext } from "./resolve-rules";

export type ResolvedAgent =
  | { source: "system"; reason?: string }
  | { source: "custom"; modelId: string; versionId: string; config: AgentConfig };

export const RESOLVE_TIMEOUT_MS = 300;
const ASSIGNMENTS_TTL_MS = 20_000;

type Loaded = Awaited<ReturnType<typeof loadActiveAssignments>>;
const assignmentsCache = new TtlCache<Loaded | null>(ASSIGNMENTS_TTL_MS, 500);

/** Toda ação da tela (publicar, trocar, voltar, arquivar, ligar/desligar) chama: o próximo pedido já lê o novo. */
export function invalidateAgentsCache(tenantId?: string) {
  if (!tenantId) return assignmentsCache.clear();
  for (const fn of ["attendance", "auto_sale", "post_sale", "cold_reactivation", "follow_up", "after_hours", "broker_assistant", "director_agent"]) assignmentsCache.delete(`${tenantId}:${fn}`);
}

async function loadAssignments(tenantId: string, fn: AgentFunctionKey) {
  return assignmentsCache.getOrLoad(`${tenantId}:${fn}`, async () => {
    const result = await agentsRepoSafe(() => loadActiveAssignments(tenantId, fn));
    return result.ready ? result.value : null;
  });
}

async function leadContext(tenantId: string, leadId: string): Promise<AgentLeadContext> {
  const result = await getDatabase().execute(sql`
    select queue_id, source_campaign, meta_campaign_id, tipo from leads where tenant_id = ${tenantId} and id = ${leadId} limit 1`);
  const rows = (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as Record<string, unknown>[];
  const row = rows[0];
  if (!row) return {};
  return { queueId: row.queue_id ? String(row.queue_id) : null, campaignIds: [row.source_campaign, row.meta_campaign_id].map((value) => (value ? String(value) : null)), leadType: row.tipo ? String(row.tipo) : null };
}

function recordEvent(input: Parameters<typeof insertEvent>[0]) {
  void insertEvent(input).catch(() => undefined);
}

function custom(tenantId: string, fn: AgentFunctionKey, modelId: string, versionId: string, raw: unknown): ResolvedAgent {
  const config = normalizeAgentConfig(fn, raw);
  if (validateAgentConfig(fn, config).length) {
    recordEvent({ tenantId, fn, modelId, versionId, kind: "fallback", detail: "invalid_config" });
    return { source: "system", reason: "invalid_config" };
  }
  recordEvent({ tenantId, fn, modelId, versionId, kind: "applied" });
  return { source: "custom", modelId, versionId, config };
}

async function resolveNow(tenantId: string, fn: AgentFunctionKey, ctx: { leadId?: string | null; conversationKey?: string | null; lead?: AgentLeadContext }): Promise<ResolvedAgent> {
  const assignments = await loadAssignments(tenantId, fn);
  if (!assignments?.length) return { source: "system" };
  const activeModels = new Set(assignments.map((item) => item.modelId));
  if (ctx.conversationKey) {
    const pin = await agentsRepoSafe(() => getPin(tenantId, fn, ctx.conversationKey!));
    if (pin.ready && pin.value && pinnedVersionStillValid(pin.value, activeModels)) return custom(tenantId, fn, pin.value.modelId, pin.value.versionId, pin.value.config);
  }
  const lead = ctx.lead ?? (ctx.leadId ? await leadContext(tenantId, ctx.leadId) : {});
  const picked = pickAssignment(assignments.map((item) => ({ ...item, payload: item })), lead);
  if (!picked) return { source: "system" };
  if (ctx.conversationKey) void agentsRepoSafe(() => savePin(tenantId, fn, ctx.conversationKey!, picked.payload.versionId)).catch(() => undefined);
  return custom(tenantId, fn, picked.modelId, picked.payload.versionId, picked.payload.config);
}

/** Nunca lança: qualquer problema vira o pronto, com evento de falha para a volta automática. */
export async function resolveAgent(tenantId: string, fn: AgentFunctionKey, ctx: { leadId?: string | null; conversationKey?: string | null; lead?: AgentLeadContext } = {}): Promise<ResolvedAgent> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<ResolvedAgent>((resolve) => { timer = setTimeout(() => resolve({ source: "system", reason: "timeout" }), RESOLVE_TIMEOUT_MS); });
    const resolved = await Promise.race([resolveNow(tenantId, fn, ctx), timeout]);
    if (resolved.source === "system" && resolved.reason === "timeout") {
      console.warn("[ai-agents] resolve_timeout", { tenantId, fn });
      recordEvent({ tenantId, fn, kind: "fallback", detail: "timeout" });
    }
    return resolved;
  } catch (error) {
    console.error("[ai-agents] resolve_failed", { tenantId, fn, error: error instanceof Error ? error.message.slice(0, 160) : "unknown" });
    recordEvent({ tenantId, fn, kind: "fallback", detail: "error" });
    return { source: "system", reason: "error" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

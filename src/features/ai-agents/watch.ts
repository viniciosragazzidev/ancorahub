import "server-only";

/**
 * Vigia dos Agentes da IA (30/11/2026), na tarefa de lembretes (a cada 5 min). Só empresas com a chave ligada.
 * - Volta automática: agente personalizado com falha anormal na janela de 30 min sai da função (o pronto volta a
 *   cobrir), fica no histórico e o diretor é avisado com link para /ia/agentes.
 * - Vigia de silêncio: clientes escrevendo para a IA do Atendimento e nenhuma resposta dela em 15 min → avisa o
 *   diretor, uma vez por hora. Não muda nada sozinho.
 * Nunca lança: cada empresa e cada parte falham sozinhas.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";

import { publishNotification } from "@/features/notifications/send-push-helper";
import { getDatabase, schema } from "@/shared/db";
import { resolveSystemUserId } from "@/shared/tenant/system-user";

import { AGENT_FUNCTIONS } from "./functions";
import { ROLLBACK_WINDOW_MINUTES, SILENCE_WINDOW_MINUTES, isAiSilent, shouldRollback } from "./health-rules";
import { agentsRepoSafe, deactivateAssignments, insertEvent, lastEvent, listAssignments, listModels, listVersions, versionHealth } from "./repo";
import { invalidateAgentsCache } from "./resolve";

export type AiAgentsWatchResult = { tenants: number; rolledBack: number; silenceAlerts: number; failed: number };

type Row = Record<string, unknown>;
const rowsOf = (result: unknown) => (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as Row[];

async function enabledTenants() {
  const result = await getDatabase().execute(sql`select key from system_settings where key like 'ai_agents_enabled_%' and lower(value) = 'true'`);
  return rowsOf(result).map((row) => String(row.key).slice("ai_agents_enabled_".length)).filter(Boolean);
}

async function directors(tenantId: string) {
  const result = await getDatabase().execute(sql`select user_id from tenant_memberships where tenant_id = ${tenantId} and role = 'director' and status = 'active'`);
  return rowsOf(result).map((row) => String(row.user_id));
}

async function notifyDirectors(tenantId: string, input: { title: string; message: string; key: string }) {
  for (const userId of await directors(tenantId)) {
    await publishNotification({
      capability: "ai_agents", tenantId, recipientUserId: userId, type: "ai_agents", title: input.title, message: input.message,
      url: "/ia/agentes", tag: `ai-agents-${input.key}`, idempotencyKey: `ai-agents:${input.key}:${userId}`,
    }).catch(() => false);
  }
}

async function rollbackSick(tenantId: string, now: Date) {
  const loaded = await agentsRepoSafe(async () => ({ assignments: await listAssignments(tenantId), versions: await listVersions(tenantId), models: await listModels(tenantId) }));
  if (!loaded.ready) return 0;
  const since = new Date(now.getTime() - ROLLBACK_WINDOW_MINUTES * 60_000);
  let rolled = 0;
  for (const modelId of new Set(loaded.value.assignments.map((item) => item.modelId))) {
    const published = loaded.value.versions.find((version) => version.modelId === modelId && version.status === "PUBLISHED");
    if (!published) continue;
    const health = await versionHealth(tenantId, published.id, since);
    if (!shouldRollback(health)) continue;
    const model = loaded.value.models.find((item) => item.id === modelId);
    const fn = model?.functionKey ?? loaded.value.assignments.find((item) => item.modelId === modelId)!.functionKey;
    const removed = await deactivateAssignments(tenantId, { modelId }, null);
    if (!removed) continue;
    rolled += 1;
    invalidateAgentsCache(tenantId);
    await insertEvent({ tenantId, fn, modelId, versionId: published.id, kind: "rolled_back", detail: `${health.failures} falhas em ${Math.max(health.uses, health.failures)} usos` }).catch(() => undefined);
    await getDatabase().insert(schema.auditLogs).values({
      id: randomUUID(), userId: await resolveSystemUserId(tenantId), entidade: "ai_agents", entidadeId: modelId, acao: "ai_agents.auto_rollback",
      metadata: { functionKey: fn, versionId: published.id, uses: health.uses, failures: health.failures }, createdAt: now,
    }).catch(() => undefined);
    await notifyDirectors(tenantId, {
      title: `${model?.name ?? "Agente"} saiu de ${AGENT_FUNCTIONS[fn].label}`,
      message: `Teve ${health.failures} falhas em 30 min. O agente pronto voltou a atender esses leads. Veja em IA › Agentes.`,
      key: `rollback:${published.id}`,
    });
  }
  return rolled;
}

async function watchSilence(tenantId: string, now: Date) {
  const since = new Date(now.getTime() - SILENCE_WINDOW_MINUTES * 60_000).toISOString();
  const [row] = rowsOf(await getDatabase().execute(sql`
    select
      (select count(*)::int from whatsapp_messages m
        inner join ai_conversations c on c.tenant_id = m.tenant_id and c.lead_id = m.lead_id and c.automation_state = 'AI_ACTIVE' and c.status not in ('WAITING_HUMAN', 'HUMAN_ACTIVE', 'CLOSED') and c.opt_out_at is null and c.wrong_number_at is null
        where m.tenant_id = ${tenantId} and m.direction = 'incoming' and m.sent_at >= ${since}::timestamptz
          and m.sent_at < ${new Date(now.getTime() - 2 * 60_000).toISOString()}::timestamptz) as inbound,
      (select count(*)::int from whatsapp_messages m
        where m.tenant_id = ${tenantId} and m.direction = 'outbound' and m.sender_role = 'assistant' and m.sent_at >= ${since}::timestamptz) as ai_replies`));
  const counts = { inbound: Number(row?.inbound ?? 0), aiReplies: Number(row?.ai_replies ?? 0) };
  if (!isAiSilent(counts)) return 0;
  const hour = new Date(now.getTime() - 60 * 60_000);
  const recent = await agentsRepoSafe(() => lastEvent(tenantId, "silence_alert", hour));
  if (recent.ready && recent.value) return 0;
  if (recent.ready) await insertEvent({ tenantId, fn: "attendance", kind: "silence_alert", detail: `${counts.inbound} mensagens sem resposta da IA` }).catch(() => undefined);
  await notifyDirectors(tenantId, {
    title: "A IA do Atendimento parou de responder",
    message: `${counts.inbound} mensagens de clientes em 15 min e nenhuma resposta da IA. Confira a conexão do WhatsApp e os Alertas da IA.`,
    key: `silence:${now.toISOString().slice(0, 13)}`,
  });
  return 1;
}

export async function runAiAgentsWatch(now = new Date()): Promise<AiAgentsWatchResult> {
  const result: AiAgentsWatchResult = { tenants: 0, rolledBack: 0, silenceAlerts: 0, failed: 0 };
  let tenants: string[] = [];
  try {
    tenants = await enabledTenants();
  } catch {
    return result;
  }
  for (const tenantId of tenants) {
    result.tenants += 1;
    try {
      result.rolledBack += await rollbackSick(tenantId, now);
    } catch (error) {
      result.failed += 1;
      console.error("[ai-agents] watch_rollback_failed", { tenantId, error: error instanceof Error ? error.message.slice(0, 160) : "unknown" });
    }
    try {
      result.silenceAlerts += await watchSilence(tenantId, now);
    } catch (error) {
      result.failed += 1;
      console.error("[ai-agents] watch_silence_failed", { tenantId, error: error instanceof Error ? error.message.slice(0, 160) : "unknown" });
    }
  }
  return result;
}

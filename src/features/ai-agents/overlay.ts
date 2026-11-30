import "server-only";

/**
 * Encaixes de cada função (30/11/2026), importados dinamicamente pelo caminho quente só com a chave ligada (ver
 * hot.ts `overlayIfEnabled`). Cada um devolve o valor de hoje quando o agente que vale é o pronto.
 */
import { sql } from "drizzle-orm";

import type { TenantAiAgentConfig } from "@/features/ai-agent/tenant-config";
import type { AgentDefinition } from "@/features/ai-gateway/agents";
import { getDatabase } from "@/shared/db";

import {
  afterHoursAgentText,
  applyAttendanceAgent,
  applyBrokerAssistantAgent,
  coldReactivationAgentText,
  followUpAgentText,
  postSaleAgentOpening,
  promptSuffixFor,
} from "./adapters";
import { resolveAgent } from "./resolve";

async function companyName(tenantId: string) {
  const result = await getDatabase().execute(sql`select name from tenants where id = ${tenantId} limit 1`);
  const rows = (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as Record<string, unknown>[];
  return rows[0]?.name ? String(rows[0].name) : null;
}

/** Atendimento: a config da IA de qualificação com os ajustes do agente. A conversa fica com a versão em que começou. */
export async function overlayAttendance(tenantId: string, base: TenantAiAgentConfig, ctx: { leadId?: string | null; conversationId?: string | null }) {
  const agent = await resolveAgent(tenantId, "attendance", { leadId: ctx.leadId, conversationKey: ctx.conversationId });
  if (agent.source === "system") return base;
  return applyAttendanceAgent(base, agent.config, { companyName: await companyName(tenantId) });
}

/** Fora do horário: o texto da noite. */
export async function overlayAfterHoursText(tenantId: string, fallback: string, ctx: { leadId: string; leadName: string | null }) {
  const agent = await resolveAgent(tenantId, "after_hours", { leadId: ctx.leadId });
  if (agent.source === "system") return fallback;
  return afterHoursAgentText(agent.config, { leadName: ctx.leadName, companyName: await companyName(tenantId) }, fallback);
}

/** Pós-venda: a pergunta se o corretor falou. */
export async function overlayPostSaleOpening(tenantId: string, fallback: string, ctx: { leadId: string; mode: "scheduled" | "inbound"; names: { lead: string; broker: string; assistant: string; company: string } }) {
  const agent = await resolveAgent(tenantId, "post_sale", { leadId: ctx.leadId });
  if (agent.source === "system") return fallback;
  return postSaleAgentOpening(agent.config, ctx.mode, ctx.names, fallback);
}

/** Reativação de frios: o agradecimento a quem voltou. */
export async function overlayColdReactivationText(tenantId: string, fallback: string, ctx: { leadId: string; leadName: string | null }) {
  const agent = await resolveAgent(tenantId, "cold_reactivation", { leadId: ctx.leadId });
  if (agent.source === "system") return fallback;
  return coldReactivationAgentText(agent.config, { leadName: ctx.leadName, companyName: await companyName(tenantId) }, fallback);
}

/** Follow-up: a lembrança a quem parou de responder. */
export async function overlayFollowUpText(tenantId: string, fallback: string, ctx: { leadId: string; leadName: string | null }) {
  const agent = await resolveAgent(tenantId, "follow_up", { leadId: ctx.leadId });
  if (agent.source === "system") return fallback;
  return followUpAgentText(agent.config, { leadName: ctx.leadName }, fallback);
}

/** Venda automatizada: o bloco do diretor depois do prompt de hoje ("" com o pronto). */
export async function overlayAutoSaleSuffix(tenantId: string, ctx: { leadId: string }) {
  const agent = await resolveAgent(tenantId, "auto_sale", { leadId: ctx.leadId });
  return agent.source === "system" ? "" : promptSuffixFor(agent.config);
}

/** Sasá: o assistente com os ajustes do agente para este corretor. */
export async function overlayBrokerAssistant(tenantId: string, base: AgentDefinition, ctx: { userId: string }) {
  const agent = await resolveAgent(tenantId, "broker_assistant", { lead: { userId: ctx.userId } });
  if (agent.source === "system") return base;
  return applyBrokerAssistantAgent(base, agent.config);
}

/** Agente da direção: o bloco do diretor depois das instruções de hoje ("" com o pronto). */
export async function overlayDirectorSuffix(tenantId: string, ctx: { userId: string }) {
  const agent = await resolveAgent(tenantId, "director_agent", { lead: { userId: ctx.userId } });
  return agent.source === "system" ? "" : promptSuffixFor(agent.config);
}

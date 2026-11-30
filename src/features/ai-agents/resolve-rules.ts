/**
 * Qual agente vale para um lead (30/11/2026). Regras puras.
 * - "Todos os leads" fica sempre com o pronto: um agente personalizado só entra com regra de entrada (fila, campanha
 *   ou tipo de lead; no Sasá e no Agente da direção, as pessoas). Ligar aos poucos, nunca tudo de uma vez.
 * - Várias regras batendo: vale a de maior prioridade (número menor), depois a mais nova.
 * - Conversa do Atendimento fica com a versão em que começou, enquanto o agente dela continuar ativo na função.
 */
import { z } from "zod";

export const agentRulesSchema = z.object({
  queueIds: z.array(z.string().min(1).max(80)).max(30).default([]),
  campaignIds: z.array(z.string().min(1).max(120)).max(30).default([]),
  leadTypes: z.array(z.string().min(1).max(20)).max(10).default([]),
  /** Assistente do corretor e Agente da direção: as pessoas que usam o agente (não há lead). */
  userIds: z.array(z.string().min(1).max(80)).max(50).default([]),
});
export type AgentRules = z.infer<typeof agentRulesSchema>;

export function parseAgentRules(raw: unknown): AgentRules {
  const parsed = agentRulesSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : { queueIds: [], campaignIds: [], leadTypes: [], userIds: [] };
}

export function hasEntryRule(rules: AgentRules) {
  return rules.queueIds.length > 0 || rules.campaignIds.length > 0 || rules.leadTypes.length > 0 || rules.userIds.length > 0;
}

export type AgentLeadContext = { queueId?: string | null; campaignIds?: readonly (string | null | undefined)[]; leadType?: string | null; userId?: string | null };

/** A regra bate quando cada lista preenchida contém o valor do lead (E entre listas, OU dentro da lista). */
export function rulesMatch(rules: AgentRules, ctx: AgentLeadContext) {
  if (!hasEntryRule(rules)) return false;
  if (rules.queueIds.length && !(ctx.queueId && rules.queueIds.includes(ctx.queueId))) return false;
  if (rules.campaignIds.length) {
    const campaigns = (ctx.campaignIds ?? []).filter((value): value is string => Boolean(value));
    if (!campaigns.some((campaign) => rules.campaignIds.includes(campaign))) return false;
  }
  if (rules.leadTypes.length && !(ctx.leadType && rules.leadTypes.includes(ctx.leadType))) return false;
  if (rules.userIds.length && !(ctx.userId && rules.userIds.includes(ctx.userId))) return false;
  return true;
}

export type AssignmentCandidate<T> = { assignmentId: string; modelId: string; rules: AgentRules; priority: number; updatedAt: string; payload: T };

export function pickAssignment<T>(candidates: readonly AssignmentCandidate<T>[], ctx: AgentLeadContext): AssignmentCandidate<T> | null {
  const matching = candidates.filter((candidate) => rulesMatch(candidate.rules, ctx));
  matching.sort((a, b) => a.priority - b.priority || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return matching[0] ?? null;
}

/** Duas regras iguais na mesma função: a segunda não dá para salvar. */
export function sameRules(a: AgentRules, b: AgentRules) {
  const key = (rules: AgentRules) => JSON.stringify([[...rules.queueIds].sort(), [...rules.campaignIds].sort(), [...rules.leadTypes].sort(), [...rules.userIds].sort()]);
  return key(a) === key(b);
}

/** A versão fixada da conversa vale enquanto o agente dela continua ativo na função. */
export function pinnedVersionStillValid(pin: { modelId: string } | null, activeModelIds: ReadonlySet<string>) {
  return Boolean(pin && activeModelIds.has(pin.modelId));
}

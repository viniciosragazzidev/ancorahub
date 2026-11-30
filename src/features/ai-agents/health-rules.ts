/**
 * Saúde dos agentes personalizados (30/11/2026). Regras puras.
 * - Volta automática: na janela de 30 min, 3 falhas ou 20% de falha (com pelo menos 5 usos) tira o agente da função;
 *   o pronto volta a cobrir aqueles leads. Falha = encaixe caiu no padrão (erro, demora, config inválida) ou a IA
 *   falhou numa conversa do agente (resposta fora do formato, provedor, guardrail).
 * - Vigia de silêncio: no Atendimento, 3 ou mais mensagens de cliente em conversa com a IA ativa e nenhuma resposta
 *   da IA em 15 min. Só avisa.
 */
export const ROLLBACK_WINDOW_MINUTES = 30;
export const ROLLBACK_MIN_FAILURES = 3;
export const ROLLBACK_RATE = 0.2;
export const ROLLBACK_MIN_SAMPLE = 5;

export const SILENCE_WINDOW_MINUTES = 15;
export const SILENCE_MIN_INBOUND = 3;

export function shouldRollback(input: { uses: number; failures: number }) {
  const failures = Math.max(0, input.failures);
  const total = Math.max(input.uses, failures);
  if (failures >= ROLLBACK_MIN_FAILURES) return true;
  return total >= ROLLBACK_MIN_SAMPLE && failures / total >= ROLLBACK_RATE;
}

export function isAiSilent(input: { inbound: number; aiReplies: number }) {
  return input.inbound >= SILENCE_MIN_INBOUND && input.aiReplies === 0;
}

/** Tipos de evento gravados pelo encaixe. */
export const AGENT_EVENT_KINDS = ["applied", "fallback", "rolled_back", "silence_alert"] as const;
export type AgentEventKind = (typeof AGENT_EVENT_KINDS)[number];

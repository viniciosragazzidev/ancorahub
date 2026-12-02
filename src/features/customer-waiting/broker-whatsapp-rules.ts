/**
 * Corretor avisado no WhatsApp (30/11/2026): o vigia "Ninguém fica sem resposta" manda ao corretor, pelo número da
 * empresa (WAHA), um aviso curto com link para a conversa. Regras puras, sem I/O; quem lê e grava é guard.ts.
 *
 * Anti-spam (o disparo em massa de 30/11 não pode se repetir):
 * - só esperas que começaram depois da marca `customer_waiting_broker_whatsapp_since_<tenantId>` (nada acumulado);
 * - um WhatsApp por ciclo de espera, com chave fixa (`guard-wpp:<ciclo>`), que serve também à volta do cliente;
 * - no máximo 6 por corretor por hora e 20 por empresa por rodada;
 * - só em horário comercial: fora dele não sai, e no começo do expediente sai só se o cliente ainda espera.
 * Atrás de `customer_waiting_broker_whatsapp_<tenantId>` (ausente = ligada, "false" desliga).
 */
import { conversationWasIdle } from "@/features/leads/client-returned-core";

import type { CustomerWaitingStage } from "./domain";

export const BROKER_WHATSAPP_ACTION = "lead.customer_waiting.broker_whatsapp";

export const BROKER_WHATSAPP_LIMITS = {
  perBrokerPerHour: 6,
  perTenantPerRun: 20,
} as const;

/** O cliente escreveu 24 h ou mais depois de o lead chegar ao corretor: "voltou a chamar", avisa na hora. */
export const BROKER_WHATSAPP_RETURNED_AFTER_HOURS = 24;

export function brokerWhatsappSettingKey(tenantId: string) {
  return `customer_waiting_broker_whatsapp_${tenantId}`;
}

export function brokerWhatsappSinceKey(tenantId: string) {
  return `customer_waiting_broker_whatsapp_since_${tenantId}`;
}

export function isBrokerWhatsappEnabled(raw: string | null | undefined) {
  return (raw ?? "").trim().toLowerCase() !== "false";
}

/** Uma chave por ciclo de espera: a volta do cliente e o aviso de 15 min dividem a mesma. */
export function brokerWhatsappKey(cycleKey: string) {
  return `guard-wpp:${cycleKey}`;
}

export type BrokerWhatsappKind = "returned" | "waiting";

const time = (value: Date | string) => (value instanceof Date ? value : new Date(value)).getTime();

/**
 * Que aviso a espera pede agora: "returned" na hora quando a espera começou 24 h ou mais depois da atribuição;
 * "waiting" a partir do 1º degrau do vigia (15 min úteis); null antes disso.
 * 02/12/2026: o cliente respondendo uma pessoa da equipe (mesmo dias depois) não "voltou a chamar"; segue o aviso
 * normal de espera. (As mensagens no WhatsApp do corretor já ficam fora da vigia.)
 */
export function brokerWhatsappKind(input: { cycleStartedAt: string; assignedAt: Date | string | null; stage: CustomerWaitingStage; repliesToPerson?: boolean; previousMessageAt?: string | null }): BrokerWhatsappKind | null {
  const assigned = input.assignedAt ? time(input.assignedAt) : NaN;
  const started = time(input.cycleStartedAt);
  // 02/12/2026: também só é "voltou" se a conversa estava parada há 24 h; no meio de uma conversa vale só o aviso de 15 min.
  const idle = conversationWasIdle(input.previousMessageAt, input.cycleStartedAt, BROKER_WHATSAPP_RETURNED_AFTER_HOURS);
  if (!input.repliesToPerson && idle && Number.isFinite(assigned) && Number.isFinite(started) && started - assigned >= BROKER_WHATSAPP_RETURNED_AFTER_HOURS * 3_600_000) return "returned";
  return input.stage === "watching" ? null : "waiting";
}

export type BrokerWhatsappCandidate = {
  leadId: string;
  brokerId: string;
  cycleKey: string;
  cycleStartedAt: string;
  kind: BrokerWhatsappKind;
};

export type BrokerWhatsappSkip = "disabled" | "outside_hours" | "before_since" | "already_sent" | "broker_hour_cap" | "tenant_run_cap";

/**
 * Quem recebe nesta rodada. A ordem de entrada é a da prioridade (quem espera há mais tempo primeiro); os limites
 * contam o que já saiu na última hora (`sentLastHourByBroker`) e o que esta rodada separou.
 */
export function planBrokerWhatsapp(input: {
  candidates: readonly BrokerWhatsappCandidate[];
  enabled: boolean;
  withinBusinessHours: boolean;
  since: Date;
  alreadySent: ReadonlySet<string>;
  sentLastHourByBroker: ReadonlyMap<string, number>;
  limits?: { perBrokerPerHour: number; perTenantPerRun: number };
}): { send: BrokerWhatsappCandidate[]; skipped: Partial<Record<BrokerWhatsappSkip, number>> } {
  const limits = input.limits ?? BROKER_WHATSAPP_LIMITS;
  const skipped: Partial<Record<BrokerWhatsappSkip, number>> = {};
  const skip = (reason: BrokerWhatsappSkip, count = 1) => { skipped[reason] = (skipped[reason] ?? 0) + count; };
  if (!input.enabled) { if (input.candidates.length) skip("disabled", input.candidates.length); return { send: [], skipped }; }
  if (!input.withinBusinessHours) { if (input.candidates.length) skip("outside_hours", input.candidates.length); return { send: [], skipped }; }

  const send: BrokerWhatsappCandidate[] = [];
  const perBroker = new Map(input.sentLastHourByBroker);
  const seen = new Set<string>();
  for (const candidate of input.candidates) {
    const key = brokerWhatsappKey(candidate.cycleKey);
    if (seen.has(key) || input.alreadySent.has(key)) { skip("already_sent"); continue; }
    if (time(candidate.cycleStartedAt) < input.since.getTime()) { skip("before_since"); continue; }
    if (send.length >= limits.perTenantPerRun) { skip("tenant_run_cap"); continue; }
    const used = perBroker.get(candidate.brokerId) ?? 0;
    if (used >= limits.perBrokerPerHour) { skip("broker_hour_cap"); continue; }
    perBroker.set(candidate.brokerId, used + 1);
    seen.add(key);
    send.push(candidate);
  }
  return { send, skipped };
}

import { createHash } from "node:crypto";

import { businessMillisecondsBetween } from "@/shared/time/business-hours";

import { STAGE_ORDER, type CustomerWaitingAssessment, type CustomerWaitingPolicy, type CustomerWaitingStage } from "./domain";
import type { ResponseGuardSettings } from "./response-guard-settings";

/**
 * "Ninguém fica sem resposta" (27/11/2026): regras puras do vigia ativo. Quem busca e grava é guard.ts.
 * Degraus em minutos úteis, a cada ciclo de mensagens do cliente sem resposta de uma pessoa da equipe:
 * corretor, equipe (corretor, supervisor e gestor), direção e redistribuição. Um aviso por degrau e por ciclo.
 */

export const RESPONSE_GUARD_STAGE_ACTION = "lead.customer_waiting.stage";
export const RESPONSE_GUARD_REDISTRIBUTED_ACTION = "lead.customer_waiting.redistributed";
export const RESPONSE_GUARD_AFTER_HOURS_ACTION = "lead.customer_waiting.after_hours_reply";
/** A pergunta "o corretor já falou com você?" que a IA fez ao cliente durante a espera (30/11). */
export const RESPONSE_GUARD_CLIENT_ASKED_ACTION = "lead.customer_waiting.client_asked";

/** Alcance do vigia: o mesmo número na tela "Sem resposta" (guard-reach.ts, sem I/O). */
export { GUARD_LOOKBACK_DAYS, outsideGuardReach } from "./guard-reach";

/**
 * Chamar o cliente que ficou sem resposta (30/11): no degrau da equipe (45 min úteis) ou no da direção, em horário
 * comercial, a IA pergunta ao cliente se o corretor já falou com ele. Atrás de customer_waiting_ask_client_<tenantId>
 * (ausente = ligada, "false" desliga). 02/12/2026: também no degrau de redistribuição, se ainda não perguntou, porque
 * sem a resposta do cliente o lead não sai do corretor.
 * As proteções do cliente (pediu para não receber, pesquisa aberta, número da empresa, janela de 23 h do Meta,
 * uma por ciclo e uma a cada 7 dias) ficam na R0 (post-sale-audit/r0-rules.ts, decideGuardR0Ask).
 */
export const ASK_CLIENT_STAGES: readonly GuardStage[] = ["second_charge", "director", "reassign"];

/**
 * Proteção do corretor (02/12/2026): o lead nunca sai do corretor só pelo tempo. No degrau de redistribuição ele sai
 * apenas quando, juntos: o cliente disse à IA que ninguém o atendeu, o corretor não mexeu no lead desde o começo da
 * espera (etapa, nota, tarefa), ele recebeu um último aviso e passaram 30 minutos úteis sem resposta. Sem a
 * confirmação do cliente, fica com o corretor e a direção decide.
 */
export const RESPONSE_GUARD_FINAL_NOTICE_ACTION = "lead.customer_waiting.final_notice";
export const FINAL_NOTICE_MINUTES = 30;

export type ConfirmedRedistributionStep =
  | { action: "wait"; reason: "not_due" | "client_not_confirmed" | "broker_activity" | "final_notice_pending" | "outside_business_hours" }
  | { action: "final_notice" }
  | { action: "redistribute" };

export function decideConfirmedRedistribution(input: {
  stage: CustomerWaitingStage;
  /** Quando o cliente respondeu à IA que ninguém o atendeu, neste ciclo. */
  clientSaidNotAttendedAt: Date | null;
  /** Última ação do corretor no lead desde o começo da espera (etapa, nota, tarefa). */
  brokerActivityAt: Date | null;
  finalNoticeAt: Date | null;
  now: Date;
  withinBusinessHours: boolean;
}): ConfirmedRedistributionStep {
  if (input.stage !== "reassign") return { action: "wait", reason: "not_due" };
  if (!input.clientSaidNotAttendedAt) return { action: "wait", reason: "client_not_confirmed" };
  if (input.brokerActivityAt) return { action: "wait", reason: "broker_activity" };
  if (!input.withinBusinessHours) return { action: "wait", reason: "outside_business_hours" };
  if (!input.finalNoticeAt) return { action: "final_notice" };
  const sinceNotice = input.finalNoticeAt.getTime() < input.now.getTime() ? businessMillisecondsBetween(input.finalNoticeAt, input.now) : 0;
  if (sinceNotice < FINAL_NOTICE_MINUTES * 60_000) return { action: "wait", reason: "final_notice_pending" };
  return { action: "redistribute" };
}

/** Último aviso ao corretor: o cliente confirmou que ninguém falou com ele. */
export function finalNotice(leadName: string) {
  const lead = leadName.trim() || "Cliente";
  return {
    title: `${lead} disse que ninguém falou com ele`,
    message: `Responda ${lead} em até ${FINAL_NOTICE_MINUTES} minutos. Sem resposta, o lead vai para outro corretor.`,
    pushTitle: `${lead} disse que ninguém falou com ele`,
    pushBody: `Responda em até ${FINAL_NOTICE_MINUTES} minutos para não perder o lead.`,
  };
}

export function customerWaitingAskClientKey(tenantId: string) {
  return `customer_waiting_ask_client_${tenantId}`;
}

export function isAskClientEnabled(raw: string | null | undefined) {
  return (raw ?? "").trim().toLowerCase() !== "false";
}

export function shouldAskClientOnStage(input: { stage: GuardStage; enabled: boolean; withinBusinessHours: boolean }) {
  return input.enabled && input.withinBusinessHours && ASK_CLIENT_STAGES.includes(input.stage);
}

/** Origem do evento de distribuição: a distribuição deixa o corretor antigo fora das ofertas deste lead. */
export const RESPONSE_GUARD_DISTRIBUTION_SOURCE = "customer_waiting";

export type GuardStage = Exclude<CustomerWaitingStage, "watching">;
export type GuardAudience = "broker" | "supervisor" | "manager" | "director";

/** Quem recebe cada degrau. */
export const STAGE_AUDIENCE: Record<GuardStage, readonly GuardAudience[]> = {
  acknowledge: ["broker"],
  second_charge: ["broker", "supervisor", "manager"],
  director: ["director"],
  reassign: ["broker", "manager", "director"],
};

function thresholdOf(stage: GuardStage, policy: CustomerWaitingPolicy) {
  if (stage === "acknowledge") return policy.acknowledgeMinutes;
  if (stage === "second_charge") return policy.secondChargeMinutes;
  return stage === "director" ? policy.directorMinutes : policy.reassignMinutes;
}

export function stageForMinutes(minutes: number, policy: CustomerWaitingPolicy): CustomerWaitingStage {
  let reached: CustomerWaitingStage = "watching";
  for (const stage of STAGE_ORDER) if (minutes >= thresholdOf(stage, policy)) reached = stage;
  return reached;
}

export function stageMinutes(stage: GuardStage, settings: ResponseGuardSettings) {
  if (stage === "acknowledge") return settings.brokerMinutes;
  if (stage === "second_charge") return settings.teamMinutes;
  return stage === "director" ? settings.directorMinutes : settings.redistributeMinutes;
}

/**
 * O relógio do ciclo. Depois da resposta da IA fora do horário, a escada conta do zero a partir dela (na prática,
 * das 8h): o relógio nunca começa antes dessa resposta.
 */
export function effectiveWaiting(input: {
  assessment: Pick<CustomerWaitingAssessment, "clockStartedAt">;
  afterHoursReplyAt: Date | string | null;
  now: Date;
  policy: CustomerWaitingPolicy;
}) {
  const clock = new Date(input.assessment.clockStartedAt).getTime();
  const reply = input.afterHoursReplyAt ? new Date(input.afterHoursReplyAt).getTime() : NaN;
  const start = Number.isFinite(reply) ? Math.max(clock, reply) : clock;
  const waitingMs = start < input.now.getTime() ? businessMillisecondsBetween(new Date(start), input.now) : 0;
  const minutes = Math.floor(waitingMs / 60_000);
  return { clockStartedAt: new Date(start).toISOString(), waitingMinutes: minutes, stage: stageForMinutes(minutes, input.policy) };
}

/**
 * O degrau que dispara agora, ou null. Só o mais alto alcançado e ainda não disparado neste ciclo: se o job ficou
 * parado e o ciclo pulou degraus, ninguém recebe três avisos de uma vez.
 */
export function stageToFire(stage: CustomerWaitingStage, fired: ReadonlySet<string>): GuardStage | null {
  if (stage === "watching") return null;
  const index = STAGE_ORDER.indexOf(stage);
  const higherOrSame = STAGE_ORDER.slice(index);
  if (higherOrSame.some((candidate) => fired.has(candidate))) return null;
  return stage;
}

/** Ciclo = lead + início do relógio (muda com a resposta humana, com a troca de corretor e com a resposta da noite). */
export function guardCycleKey(leadId: string, clockStartedAt: string) {
  return createHash("sha256").update(`${leadId}|${clockStartedAt}`).digest("hex").slice(0, 24);
}

export function guardNotificationKey(leadId: string, cycleKey: string, stage: GuardStage, recipientId: string) {
  return `response-guard:${leadId}:${cycleKey}:${stage}:${recipientId}`;
}

/** "15 min", "2 h", "1 h 30 min". */
export function formatWaitMinutes(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

export function firstNameOf(name: string | null | undefined) {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

/** awaiting_client (02/12/2026): o tempo passou, mas o lead só sai com a confirmação do cliente. */
export type RedistributionSkip = "disabled" | "director_owner" | "auto_sale" | "status" | "awaiting_client";

/** Etapas em que o lead pode trocar de corretor (sem Documentação, Em análise, vendido ou perdido). */
export const GUARD_REDISTRIBUTE_STATUSES = ["distributed", "in_contact", "contacted", "quote_sent", "negotiation", "awaiting_reply"] as const;

export function decideGuardRedistribution(input: {
  settings: Pick<ResponseGuardSettings, "autoRedistribute">;
  status: string;
  ownerRole: string | null;
  inAutoSale: boolean;
}): { redistribute: true } | { redistribute: false; skip: RedistributionSkip } {
  if (!input.settings.autoRedistribute) return { redistribute: false, skip: "disabled" };
  if (input.ownerRole === "director") return { redistribute: false, skip: "director_owner" };
  if (input.inAutoSale) return { redistribute: false, skip: "auto_sale" };
  if (!(GUARD_REDISTRIBUTE_STATUSES as readonly string[]).includes(input.status)) return { redistribute: false, skip: "status" };
  return { redistribute: true };
}

const SKIP_TEXT: Record<RedistributionSkip, string> = {
  awaiting_client: "O lead continua com o corretor: só vai para outro se o cliente confirmar que ninguém o atendeu.",
  disabled: "A redistribuição automática está desligada.",
  director_owner: "Não foi redistribuído porque é lead de diretor.",
  auto_sale: "Não foi redistribuído porque está em venda automatizada.",
  status: "Não foi redistribuído por causa da etapa do lead.",
};

export type GuardNotice = { title: string; message: string; pushTitle: string; pushBody: string };

/** Texto do aviso de cada degrau, para cada público. */
export function guardNotice(input: {
  stage: GuardStage;
  audience: GuardAudience;
  leadName: string;
  brokerName: string | null;
  minutes: number;
  redistributed?: boolean;
  skip?: RedistributionSkip | null;
}): GuardNotice {
  const lead = input.leadName.trim() || "Cliente";
  const wait = formatWaitMinutes(input.minutes);
  const broker = firstNameOf(input.brokerName) || "o corretor";
  const isBroker = input.audience === "broker";
  if (input.stage === "reassign") {
    if (input.redistributed) {
      return isBroker
        ? { title: `${lead} foi redistribuído`, message: `${lead} ficou ${wait} sem resposta e voltou para a fila.`, pushTitle: "Lead redistribuído", pushBody: `${lead} ficou ${wait} sem resposta e voltou para a fila.` }
        : { title: `${lead} foi redistribuído`, message: `${lead} ficou ${wait} sem resposta com ${broker} e voltou para a fila.`, pushTitle: "Lead redistribuído", pushBody: `${lead} ficou ${wait} sem resposta e voltou para a fila.` };
    }
    const why = input.skip ? ` ${SKIP_TEXT[input.skip]}` : "";
    return isBroker
      ? { title: `${lead} está esperando resposta há ${wait}`, message: `Responda agora.${why}`, pushTitle: `${lead} espera há ${wait}`, pushBody: "Responda agora." }
      : { title: `${lead} está esperando resposta há ${wait}`, message: `Está com ${broker}.${why}`, pushTitle: `${lead} espera há ${wait}`, pushBody: `Está com ${broker}.` };
  }
  if (isBroker) {
    return { title: `${lead} está esperando resposta há ${wait}`, message: "Responda o cliente agora.", pushTitle: `${lead} está esperando resposta há ${wait}`, pushBody: "Responda o cliente agora." };
  }
  const message = input.stage === "director" ? `Está com ${broker} e ninguém respondeu. Abra o lead para assumir ou redistribuir.` : `Está com ${broker} e ninguém respondeu.`;
  return { title: `${lead} está esperando resposta há ${wait}`, message, pushTitle: `${lead} espera há ${wait}`, pushBody: message };
}

/** Nota da linha do tempo depois da redistribuição. */
export function guardTimelineNote(input: { leadName: string; minutes: number }) {
  return `${input.leadName.trim() || "Cliente"} ficou ${formatWaitMinutes(input.minutes)} úteis sem resposta da equipe. O lead voltou para a fila, sem o corretor anterior.`;
}

export type AfterHoursChannel = { type: "meta" | "waha"; ref: string } | null;
export type AfterHoursSkip = "disabled" | "business_hours" | "ai_replied" | "already_sent" | "no_channel" | "meta_window_closed";

/**
 * Fora do horário, a IA responde uma vez por ciclo pelo mesmo canal da conversa. Na Meta, só dentro da janela
 * de 24 h (fora dela, não manda). Se a IA já escreveu depois da última mensagem do cliente, não repete.
 */
export function decideAfterHoursReply(input: {
  settings: Pick<ResponseGuardSettings, "afterHoursReply">;
  withinBusinessHours: boolean;
  assessment: Pick<CustomerWaitingAssessment, "aiRepliedLast" | "metaWindowOpen">;
  alreadySent: boolean;
  channel: AfterHoursChannel;
}): { send: true } | { send: false; skip: AfterHoursSkip } {
  if (!input.settings.afterHoursReply) return { send: false, skip: "disabled" };
  if (input.withinBusinessHours) return { send: false, skip: "business_hours" };
  if (input.alreadySent) return { send: false, skip: "already_sent" };
  if (input.assessment.aiRepliedLast) return { send: false, skip: "ai_replied" };
  if (!input.channel) return { send: false, skip: "no_channel" };
  if (input.channel.type === "meta" && !input.assessment.metaWindowOpen) return { send: false, skip: "meta_window_closed" };
  return { send: true };
}

export function afterHoursReplyText(leadName: string | null | undefined) {
  const name = firstNameOf(leadName);
  return `Oi${name ? `, ${name}` : ""}! Recebemos sua mensagem e seu corretor vai te chamar em breve pelo WhatsApp.`;
}

/** Id fixo da mensagem da noite: gravada antes do envio, duas rodadas nunca mandam duas vezes no mesmo ciclo. */
export function afterHoursMessageId(leadId: string, cycleStartedAt: string) {
  return `cw-after-hours-${createHash("sha256").update(`${leadId}|${cycleStartedAt}`).digest("hex").slice(0, 32)}`;
}

/** "2026-11-27" no fuso de São Paulo. */
export function saoPauloDay(now: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Lead sem corretor: um aviso por lead, por pessoa e por dia. */
export function queueNoBrokerKey(leadId: string, recipientId: string, now: Date) {
  return `queue-no-broker:${leadId}:${saoPauloDay(now)}:${recipientId}`;
}

export function queueNoBrokerNotice(input: { leadName: string; minutes: number; audience: "manager" | "director" }): GuardNotice {
  const lead = input.leadName.trim() || "Lead";
  const wait = formatWaitMinutes(input.minutes);
  const where = input.audience === "manager" ? "na fila da unidade" : "na fila";
  return {
    title: `${lead} espera corretor há ${wait}`,
    message: `Está ${where} sem corretor. Confira quem está no plantão e as regras da fila.`,
    pushTitle: "Lead sem corretor",
    pushBody: `${lead} espera corretor há ${wait}.`,
  };
}

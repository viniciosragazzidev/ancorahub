import { hasQuoteReadyData, type ConversationMemory, type MemoryField } from "./memory";
import { isRefusalIntent } from "./qualification-fallback";
import { normalizeQuickReplyText, parseClearDecline, parseExplicitStop, parseOptOut, parseWrongPlace } from "./quick-reply";

export type QualificationTimeoutMessage = {
  id: string;
  messageId: string | null;
  direction: string;
  senderRole: string | null;
  body: string;
  sentAt: Date;
};

export type QualificationTimeoutOutcome = {
  qualificationStatus: "hot" | "warm" | "cold";
  qualificationState: "PARTIAL";
};

const invalidAnswers = new Set([
  "",
  "0",
  "nenhuma",
  "nenhum",
  "nenhuma das opcoes",
  "nenhum dos dois",
  "nao",
  "nao sei",
  "prefiro nao informar",
  "nao informado",
  "n/a",
]);

const qualificationFields = [
  "customerName",
  "city",
  "state",
  "age",
  "birthDate",
  "planType",
  "numberOfLives",
  "companyHasCnpj",
  "averageAge",
  "intent",
  "email",
] as const;

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function isInbound(message: QualificationTimeoutMessage) {
  return ["incoming", "inbound"].includes(message.direction.toLowerCase())
    || (message.senderRole === "user" && !["outbound", "outgoing"].includes(message.direction.toLowerCase()));
}

function isOutboundQuestion(message: QualificationTimeoutMessage) {
  return (["outbound", "outgoing"].includes(message.direction.toLowerCase()) || message.senderRole === "assistant")
    && message.body.includes("?");
}

function hasValidFieldValue(key: (typeof qualificationFields)[number], field: MemoryField | undefined) {
  if (!field || field.confidence !== 1 || typeof field.value !== "string") return false;
  const value = field.value.trim();
  const normalized = normalize(value);
  if (invalidAnswers.has(normalized)) return false;

  switch (key) {
    case "numberOfLives": {
      const count = Number(normalized);
      return Number.isInteger(count) && count > 0 && count < 100;
    }
    case "age":
    case "averageAge": {
      const age = Number(normalized.replace(",", "."));
      return Number.isFinite(age) && age >= 0 && age <= 120;
    }
    case "planType":
      return ["individual", "familiar", "empresarial"].includes(normalized);
    case "email":
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    case "customerName":
      return value.length >= 4 && /\p{L}/u.test(value) && !/^(sim|nao|nenhuma|nenhum)$/i.test(normalized);
    case "city":
      return value.length >= 3 && /\p{L}/u.test(value) && !/^(sim|nao|nenhuma|nenhum|ok)$/i.test(normalized);
    case "state":
      return /^[\p{L} .'-]{2,40}$/u.test(value) && !/^(sim|nao|nenhuma|nenhum)$/i.test(normalized);
    case "birthDate": {
      const parsed = new Date(value);
      return !Number.isNaN(parsed.getTime());
    }
    case "companyHasCnpj":
      return ["true", "false", "sim", "nao", "possui", "nao possui"].includes(normalized);
    case "intent":
      // 02/12/2026: "decline" anotado pela IA é recusa, não resposta (o lead não pode virar morno e ir para corretor).
      return value.length >= 5 && !/^(sim|nao|nenhuma|nenhum|ok)$/i.test(normalized) && !isRefusalIntent(value);
  }
}

function hasQuestionBeforeSource(
  sourceMessageId: string | undefined,
  messages: QualificationTimeoutMessage[],
) {
  if (!sourceMessageId) return false;
  const source = messages.find((message) =>
    isInbound(message) && (message.id === sourceMessageId || message.messageId === sourceMessageId),
  );
  if (!source) return false;

  return messages.some((message) =>
    isOutboundQuestion(message) && message.sentAt.getTime() < source.sentAt.getTime(),
  );
}

/** A lead is warm only when a qualification field came from a valid reply to a question. */
export function qualificationTimeoutOutcome(
  memory: ConversationMemory | null | undefined,
  messages: QualificationTimeoutMessage[],
): QualificationTimeoutOutcome {
  const hasValidReply = Boolean(memory) && qualificationFields.some((key) => {
    const field = memory?.[key] as MemoryField | undefined;
    return hasValidFieldValue(key, field) && hasQuestionBeforeSource(field?.sourceMessageId, messages);
  });

  // Stopped answering after giving plan type, lives, ages and city: still hot, never held (23/10; city 28/10).
  // Without the city it falls to warm below (a valid reply exists), which still goes to the queue.
  if (hasQuoteReadyData(memory)) return { qualificationStatus: "hot", qualificationState: "PARTIAL" };
  return {
    qualificationStatus: hasValidReply ? "warm" : "cold",
    qualificationState: "PARTIAL",
  };
}

/**
 * Frio só fica segurado (manual_hold) quando a fila de destino tem "Segurar frios" ligado (06/11). Antes segurava
 * todo frio, e filas com a opção desligada (ex.: Venâncio Leads, 7º andar) não distribuíam os frios.
 */
export function qualificationTimeoutDistributionStatus(qualificationStatus: "hot" | "warm" | "cold", holdColdLeads = false) {
  return qualificationStatus === "cold" && holdColdLeads ? "manual_hold" as const : "queued" as const;
}

/** Manual re-open resets the SLA clock while a newer message still takes precedence. */
export function qualificationTimeoutAnchor(lastActivityAt: Date, reopenedAt?: Date | null) {
  return reopenedAt && reopenedAt.getTime() > lastActivityAt.getTime() ? reopenedAt : lastActivityAt;
}

export function hasQualificationTimedOut(input: {
  lastActivityAt: Date;
  reopenedAt?: Date | null;
  now: Date;
  timeoutMinutes: number;
}) {
  const anchor = qualificationTimeoutAnchor(input.lastActivityAt, input.reopenedAt);
  const timeoutMs = Math.max(1, input.timeoutMinutes) * 60_000;
  return input.now.getTime() - anchor.getTime() >= timeoutMs;
}

/**
 * 08/12/2026 (caso Cleonice): a última mensagem do cliente foi "Não quero mas não", e o tempo esgotado mandou o lead
 * para corretor. Quando a última fala do cliente é uma recusa (clara, ou qualquer recusa depois de a IA já ter
 * perguntado o porquê), o lead é encerrado como sem interesse e não entra na distribuição.
 */
export function qualificationTimeoutDeclined(
  memory: ConversationMemory | null | undefined,
  messages: QualificationTimeoutMessage[],
) {
  const lastInbound = [...messages].reverse().find((message) => isInbound(message) && message.body.trim());
  if (!lastInbound) return false;
  if (parseClearDecline(lastInbound.body) || parseExplicitStop(lastInbound.body)) return true;
  // 09/12/2026 (caso Welliingn): a IA já explicou que não é hospital nem SUS. Sem resposta depois disso, ou com a
  // última fala ainda sobre SUS ou exame ou só "???", não vai para corretor.
  if ((memory?.wrongPlaceAttempts ?? 0) > 0) {
    const offer = memory?.lastQuestionAsked?.trim();
    const offerAt = offer ? [...messages].reverse().find((message) => !isInbound(message) && message.body.trim() === offer)?.sentAt : undefined;
    if (!offerAt || lastInbound.sentAt.getTime() <= offerAt.getTime()) return true;
    if (parseWrongPlace(lastInbound.body) || parseOptOut(lastInbound.body) || !normalizeQuickReplyText(lastInbound.body)) return true;
  }
  return (memory?.objectionAttempts ?? 0) > 0 && parseOptOut(lastInbound.body);
}

/**
 * "Cliente voltou a chamar" (29/10): a lead that has been with the broker for a while writes again.
 * Pure rules, no I/O.
 */

/** How long after the distribution a new message counts as the client coming back. */
/** 03/12, pedido do Vinicios: aviso "Cliente voltou a chamar" travado no WhatsApp do corretor por enquanto. O aviso no app continua. */
export const CLIENT_RETURNED_WHATSAPP_PAUSED = true;

export const CLIENT_RETURNED_AFTER_HOURS = 24;
/** Messages looked at on each run (the reminders job runs every 5 min; the margin covers a failed run). */
export const CLIENT_RETURNED_LOOKBACK_MINUTES = 30;

export const INBOUND_DIRECTIONS = ["incoming", "inbound"] as const;

export type ClientReturnedCandidate = {
  leadId: string;
  brokerId: string | null;
  assignedAt: Date | null;
  messageAt: Date;
  alreadyNotified: boolean;
  /** Última mensagem da conversa antes desta, em qualquer direção (null: nenhuma no alcance lido). */
  previousMessageAt?: Date | null;
};

/**
 * "Voltou a chamar" é o cliente que sumiu e reapareceu (02/12/2026): a conversa estava parada há 24 h ou mais. Mensagem
 * nova no meio de uma conversa em andamento (o corretor falou há pouco, o cliente respondeu) nunca conta.
 */
export function conversationWasIdle(previousAt: Date | string | null | undefined, messageAt: Date | string, idleHours = CLIENT_RETURNED_AFTER_HOURS) {
  if (!previousAt) return true;
  const previous = new Date(previousAt).getTime();
  if (!Number.isFinite(previous)) return true;
  return new Date(messageAt).getTime() - previous >= idleHours * 60 * 60 * 1000;
}

/**
 * Only a message that reached the company's official number (29/10): the Meta channel shared by
 * the company, never the broker's own WhatsApp (WAHA connection) nor a channel owned by someone.
 */
export function isOfficialNumberInbound(message: { provider: string | null; channelId: string | null; channelProvider: string | null; channelType: string | null; channelOwnerUserId: string | null; whatsappConnectionId: string | null }) {
  return message.provider === "meta_cloud"
    && Boolean(message.channelId)
    && message.channelProvider === "meta_cloud"
    && message.channelType === "shared"
    && !message.channelOwnerUserId
    && !message.whatsappConnectionId;
}

/** One notice per lead, ever, and only when the message came long enough after the distribution. */
export function shouldNotifyClientReturned(candidate: ClientReturnedCandidate, afterHours = CLIENT_RETURNED_AFTER_HOURS) {
  if (!candidate.brokerId || !candidate.assignedAt || candidate.alreadyNotified) return false;
  if (!conversationWasIdle(candidate.previousMessageAt, candidate.messageAt, afterHours)) return false;
  return candidate.messageAt.getTime() - candidate.assignedAt.getTime() >= afterHours * 60 * 60 * 1000;
}

/** "29/10" for the notice text (São Paulo day of the distribution). */
export function assignedDayLabel(assignedAt: Date) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(assignedAt);
}

/** The audit row that marks the lead as already notified (the once per lead limit). */
export const CLIENT_RETURNED_AUDIT_ACTION = "lead.client_returned_notified";

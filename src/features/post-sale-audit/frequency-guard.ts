import { addBusinessDaysToDateKey, saoPauloDateKey } from "./auto-rules";

/**
 * Proteção contra excesso de mensagens do pós-venda (10/12/2026, plano 2026-12-10-pos-venda-todos-os-leads.md, seção 3).
 * Vale para todas as aberturas da régua, somadas a manual e a R0. Puro, sem I/O.
 * Nunca descarta o lead: só diz "agora não" e a régua tenta de novo no próximo ciclo.
 */

export const FREQUENCY_LIMITS = {
  /** Dias úteis mínimos entre duas aberturas de pós-venda do mesmo lead. */
  minBusinessDaysBetween: 3,
  /** Aberturas (contando lembretes) por lead em 30 dias. */
  maxOpeningsPer30Days: 3,
  /** Cliente e corretor trocaram mensagem há menos disso: espera. */
  brokerTalkingHours: 4,
  /** Outra mensagem automática da empresa (qualificação, recuperação) há menos disso: espera. */
  otherCadenceHours: 24,
  /** Abertura sem resposta conta como conversa aberta por esse tempo. */
  openConversationHours: 72,
} as const;

export type FrequencyOpening = {
  /** Quando a abertura foi criada (ou enviada). */
  at: Date;
  status: string;
  /** Quando o lembrete saiu, se saiu: conta como mais uma mensagem. */
  reminderAt?: Date | null;
};

export type FrequencyBlock = "open_conversation" | "min_interval" | "monthly_cap" | "broker_talking" | "other_cadence";

export const FREQUENCY_BLOCK_LABELS: Record<FrequencyBlock, string> = {
  open_conversation: "outra conversa de pós-venda em andamento",
  min_interval: `menos de ${FREQUENCY_LIMITS.minBusinessDaysBetween} dias úteis da última mensagem de pós-venda`,
  monthly_cap: `já recebeu ${FREQUENCY_LIMITS.maxOpeningsPer30Days} mensagens de pós-venda em 30 dias`,
  broker_talking: `cliente e corretor conversaram nas últimas ${FREQUENCY_LIMITS.brokerTalkingHours} h`,
  other_cadence: `outra mensagem automática da empresa nas últimas ${FREQUENCY_LIMITS.otherCadenceHours} h`,
};

const HOUR = 3_600_000;
const DAY = 86_400_000;
/** Contam como mensagem que chegou ao cliente (falha e ignorada não contam). */
const DELIVERED = new Set(["queued", "sent", "answering", "completed", "no_reply", "opted_out"]);
const OPEN = new Set(["queued", "answering"]);

/** Bloqueio que faz o lead esperar, ou null se a abertura pode sair agora. */
export function frequencyBlock(input: {
  now: Date;
  openings: readonly FrequencyOpening[];
  lastExchangeAt?: Date | null;
  lastOtherAutomationAt?: Date | null;
  /** Confirmação de fechamento: pode sair antes dos 3 dias úteis, mas nunca no mesmo dia de outra mensagem. */
  closing?: boolean;
}): FrequencyBlock | null {
  const now = input.now.getTime();
  const delivered = input.openings.filter((opening) => DELIVERED.has(opening.status));
  const open = delivered.some((opening) => OPEN.has(opening.status) || (opening.status === "sent" && now - opening.at.getTime() < FREQUENCY_LIMITS.openConversationHours * HOUR));
  if (open) return "open_conversation";

  const touches = delivered.flatMap((opening) => [opening.at, ...(opening.reminderAt ? [opening.reminderAt] : [])]);
  const lastTouch = touches.reduce<Date | null>((latest, at) => (!latest || at > latest ? at : latest), null);
  if (lastTouch) {
    const releaseDay = addBusinessDaysToDateKey(saoPauloDateKey(lastTouch), input.closing ? 1 : FREQUENCY_LIMITS.minBusinessDaysBetween);
    if (saoPauloDateKey(input.now) < releaseDay) return "min_interval";
  }
  if (touches.filter((at) => now - at.getTime() < 30 * DAY).length >= FREQUENCY_LIMITS.maxOpeningsPer30Days) return "monthly_cap";
  if (input.lastExchangeAt && now - input.lastExchangeAt.getTime() < FREQUENCY_LIMITS.brokerTalkingHours * HOUR) return "broker_talking";
  if (input.lastOtherAutomationAt && now - input.lastOtherAutomationAt.getTime() < FREQUENCY_LIMITS.otherCadenceHours * HOUR) return "other_cadence";
  return null;
}

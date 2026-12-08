/**
 * Carteira do corretor (07/12/2026, artifact "Carteira do corretor" aprovado): grupo de cada lead e os sinais de
 * "Em análise do supervisor". Regras puras, sem I/O. Os sinais pedem conferência, não acusam ninguém.
 */
import type { NegotiationLevel } from "@/features/negotiations/negotiation-model";

export const PORTFOLIO_LIMITS = {
  /** Abaixo disso a IA não tem o que ler. */
  fewMessages: 6,
  /** Horas úteis sem nenhuma mensagem do corretor registrada (em todos os leads) para o WhatsApp contar como parado. */
  whatsappSilentBusinessHours: 4,
  /** Lead que estava ativo nestes dias antes do silêncio entra na análise. */
  activeBeforeSilenceDays: 3,
  /** Pedido de pagamento até estes dias antes de marcar perdido. */
  lostAfterPaymentDays: 2,
  /** Só o cliente fala há estes dias. */
  onlyCustomerDays: 2,
  /** Perdidos olhados para a regra do pagamento. */
  lostLookbackDays: 14,
} as const;

export type PortfolioGroup = "closing" | "negotiation" | "converted" | "nocontact" | "few";
export type ReviewReason = "sale_outside_crm" | "whatsapp_stopped" | "lost_after_payment" | "only_customer";

export const PORTFOLIO_GROUP_LABELS: Record<PortfolioGroup, string> = {
  closing: "Fechamento",
  negotiation: "Negociação",
  converted: "Convertido",
  nocontact: "Sem contato no CRM",
  few: "Poucas mensagens",
};

export const REVIEW_REASON_LABELS: Record<ReviewReason, string> = {
  sale_outside_crm: "Possível venda fora do CRM",
  whatsapp_stopped: "WhatsApp parou de registrar",
  lost_after_payment: "Perdido logo após pedir pagamento",
  only_customer: "Só o cliente fala",
};

const NEGOTIATION_STATUSES = new Set(["quote_sent", "negotiation"]);
const CLOSING_STATUSES = new Set(["documentation_pending", "under_analysis"]);
const ACTIVE_STATUSES = new Set(["new", "distributed", "in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply"]);

/** Grupo da tabela. null: fora da carteira visível (perdido, por exemplo). */
export function portfolioGroup(input: { status: string; level: NegotiationLevel | null; hasBrokerMessageEver: boolean; messageCount: number }): PortfolioGroup | null {
  if (input.status === "converted") return "converted";
  if (!ACTIVE_STATUSES.has(input.status)) return null;
  if (input.level === "closing" || CLOSING_STATUSES.has(input.status)) return "closing";
  if (input.level === "no_crm_conversation" || !input.hasBrokerMessageEver) return "nocontact";
  if (input.messageCount < PORTFOLIO_LIMITS.fewMessages) return "few";
  return "negotiation";
}

const DAY = 24 * 60 * 60 * 1000;

function time(value: Date | string | null | undefined) {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.getTime() : null;
}

const SP_PARTS = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", weekday: "short", hour: "2-digit", hourCycle: "h23" });

function isBusinessHour(at: number) {
  const parts = SP_PARTS.formatToParts(new Date(at));
  const weekday = parts.find((part) => part.type === "weekday")?.value;
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  return weekday !== "Sun" && hour >= 8 && hour < 20;
}

/** Horas úteis (segunda a sábado, 8h às 20h de Brasília) entre dois instantes, de 15 em 15 minutos. */
export function businessHoursBetween(from: Date | string, to: Date | string) {
  const start = time(from);
  const end = time(to);
  if (start === null || end === null || end <= start) return 0;
  const step = 15 * 60 * 1000;
  let count = 0;
  for (let at = start; at < end && at - start < 31 * DAY; at += step) if (isBusinessHour(at)) count += 1;
  return count / 4;
}

const PAYMENT_REQUEST = /\b(boleto|pix|chave pix|link de pagamento|dados (banc[aá]rios|para (o )?pagamento)|como (eu )?pago|vou pagar|pagar hoje|posso pagar|manda (o )?(boleto|pix))\b/i;

export function asksToPay(text: string | null | undefined) {
  return Boolean(text && PAYMENT_REQUEST.test(text));
}

export type ReviewSignalInput = {
  status: string;
  group: PortfolioGroup | null;
  stageEnteredAt: Date | string | null;
  lastCustomerMessageAt: Date | string | null;
  lastBrokerMessageAt: Date | string | null;
  /** Última mensagem do corretor registrada em QUALQUER lead dele. */
  brokerLastAnyMessageAt: Date | string | null;
  /** Mensagens do cliente depois da última do corretor (ou desde sempre, sem nenhuma do corretor). */
  customerMessagesSinceBroker: number;
  /** A IA viu venda (confirmada ou provável) ou deixou o marcador para conferir, sem venda registrada. */
  aiSale: { status: "confirmed" | "likely" | "no"; evidence: string[]; marker: "suggested" | "unverified" | "converted" | null };
  /** Pedido de pagamento do cliente antes de ser marcado perdido (perdidos recentes). */
  paymentRequestBeforeLost: { text: string; at: string } | null;
  now: Date;
};

export type ReviewSignal = { reason: ReviewReason; why: string; evidence: string; signalAt: string | null };

function sp(value: Date | string | null) {
  const at = time(value);
  if (at === null) return "sem data";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(at)).replace(", ", " ").replace(":", "h");
}

/** O primeiro sinal que pede conferência, na ordem de gravidade; null quando nada chama atenção. */
export function reviewSignal(input: ReviewSignalInput): ReviewSignal | null {
  const now = input.now.getTime();
  const customerAt = time(input.lastCustomerMessageAt);
  const brokerAt = time(input.lastBrokerMessageAt);

  // 1. A IA leu venda nesta conversa e o CRM não tem a venda.
  const saleSeen = input.aiSale.status === "confirmed" || input.aiSale.status === "likely" || input.aiSale.marker === "suggested" || input.aiSale.marker === "unverified";
  if (saleSeen && input.status !== "converted") {
    const quote = input.aiSale.evidence[0] ?? null;
    return {
      reason: "sale_outside_crm",
      why: input.status === "lost" ? "A IA leu sinal de venda e o lead foi marcado como perdido." : "A IA leu sinal de venda e não há venda registrada.",
      evidence: quote ? `${quote}. Nenhuma venda registrada no CRM.` : "A leitura da IA aponta venda nesta conversa. Nenhuma venda registrada no CRM.",
      signalAt: input.lastCustomerMessageAt ? new Date(input.lastCustomerMessageAt).toISOString() : null,
    };
  }

  // 2. Perdido logo depois de o cliente pedir para pagar.
  if (input.status === "lost" && input.paymentRequestBeforeLost) {
    return {
      reason: "lost_after_payment",
      why: "O cliente pediu para pagar e o lead foi marcado como perdido logo depois.",
      evidence: `Cliente: "${input.paymentRequestBeforeLost.text.slice(0, 160)}" (${sp(input.paymentRequestBeforeLost.at)}). Marcado como perdido em ${sp(input.stageEnteredAt)}.`,
      signalAt: input.paymentRequestBeforeLost.at,
    };
  }

  const working = input.group === "closing" || input.group === "negotiation";
  if (!working) return null;

  // 3. O WhatsApp do corretor parou de registrar e este lead estava em troca até ali.
  const brokerAny = time(input.brokerLastAnyMessageAt);
  if (brokerAny !== null && businessHoursBetween(new Date(brokerAny), input.now) > PORTFOLIO_LIMITS.whatsappSilentBusinessHours) {
    const lastActivity = Math.max(customerAt ?? -Infinity, brokerAt ?? -Infinity);
    if (lastActivity !== -Infinity && brokerAny - lastActivity <= PORTFOLIO_LIMITS.activeBeforeSilenceDays * DAY) {
      return {
        reason: "whatsapp_stopped",
        why: `${input.group === "closing" ? "Em fechamento" : "Em negociação"} e sem mensagem do corretor registrada desde ${sp(new Date(brokerAny))}.`,
        evidence: `O WhatsApp do corretor não registra mensagens de nenhum lead desde ${sp(new Date(brokerAny))}. Este lead teve troca até ${sp(new Date(lastActivity))}.`,
        signalAt: new Date(brokerAny).toISOString(),
      };
    }
  }

  // 4. Só o cliente fala há dias, com o lead em Cotação ou Negociação.
  if (NEGOTIATION_STATUSES.has(input.status) && customerAt !== null && input.customerMessagesSinceBroker >= 2
    && (brokerAt === null || now - brokerAt >= PORTFOLIO_LIMITS.onlyCustomerDays * DAY) && customerAt > (brokerAt ?? -Infinity)) {
    return {
      reason: "only_customer",
      why: `O cliente mandou ${input.customerMessagesSinceBroker} mensagens e o corretor não respondeu pelo CRM.`,
      evidence: brokerAt === null
        ? `Nenhuma mensagem do corretor registrada. Última do cliente em ${sp(new Date(customerAt))}.`
        : `Última do corretor em ${sp(new Date(brokerAt))}; depois disso, ${input.customerMessagesSinceBroker} do cliente, a última em ${sp(new Date(customerAt))}.`,
      signalAt: new Date(customerAt).toISOString(),
    };
  }
  return null;
}

/** Conferido continua valendo até aparecer um sinal mais novo que a conferência. */
export function stillChecked(check: { checkedAt: Date | string; reason: string } | null | undefined, signal: ReviewSignal) {
  if (!check || check.reason !== signal.reason) return false;
  const checkedAt = time(check.checkedAt);
  const signalAt = time(signal.signalAt);
  return checkedAt !== null && (signalAt === null || signalAt <= checkedAt);
}


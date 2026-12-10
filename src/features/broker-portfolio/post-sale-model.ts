/**
 * Área Pós-venda do corretor (10/12/2026): as mensagens de pós-contato que a empresa mandou aos clientes
 * deste corretor e o que elas renderam. Cálculo puro, sem banco: a tela e os testes importam daqui.
 */

export type PostSaleChannel = "meta" | "waha";
export type PostSaleClosedAnswer = "yes" | "no" | "deciding";

export type BrokerPostSaleMessage = {
  id: string;
  leadId: string;
  leadName: string;
  sentAt: string;
  repliedAt: string | null;
  channel: PostSaleChannel | null;
  /** "R1 Checagem de atendimento", "Manual"... */
  kindLabel: string;
  /** Texto que saiu para o cliente, quando ficou guardado. */
  text: string | null;
  /** Resposta do cliente à pergunta "o corretor falou com você?". */
  contacted: boolean | null;
  /** Resposta do cliente à pergunta "fechou?". */
  closedAnswer: PostSaleClosedAnswer | null;
  rating: number | null;
  noContact: boolean;
  openAlert: boolean;
  leadStatus: string;
  /** Quando o lead virou venda (entrada na etapa convertido). */
  convertedAt: string | null;
};

export type BrokerPostSaleSummary = {
  sent: number;
  responded: number;
  /** Respondidas ÷ enviadas, em %, ou null sem envio. */
  contactRate: number | null;
  attended: number;
  attendanceAnswered: number;
  attendanceRate: number | null;
  noContact: number;
  averageRating: number | null;
  ratingCount: number;
  saysClosed: number;
  openAlerts: number;
  /** Clientes distintos que receberam pós-contato. */
  leads: number;
  /** Desses clientes, quantos viraram venda. */
  converted: number;
  /** Convertidos ÷ clientes com pós-contato, em %. */
  conversionRate: number | null;
  convertedLeads: Array<{ leadId: string; leadName: string; convertedAt: string | null }>;
};

export function percent(numerator: number, denominator: number) {
  return denominator > 0 ? Math.round((numerator / denominator) * 100) : null;
}

export function summarizeBrokerPostSale(messages: readonly BrokerPostSaleMessage[]): BrokerPostSaleSummary {
  let responded = 0, attended = 0, attendanceAnswered = 0, noContact = 0, ratingTotal = 0, ratingCount = 0, saysClosed = 0, openAlerts = 0;
  const leads = new Map<string, BrokerPostSaleMessage>();
  for (const message of messages) {
    if (message.repliedAt) responded += 1;
    if (message.contacted !== null) {
      attendanceAnswered += 1;
      if (message.contacted) attended += 1;
    }
    if (message.noContact) noContact += 1;
    if (typeof message.rating === "number" && message.rating >= 1 && message.rating <= 5) {
      ratingTotal += message.rating;
      ratingCount += 1;
    }
    if (message.closedAnswer === "yes") saysClosed += 1;
    if (message.openAlert) openAlerts += 1;
    if (!leads.has(message.leadId)) leads.set(message.leadId, message);
  }
  const convertedLeads = [...leads.values()]
    .filter((message) => message.leadStatus === "converted")
    .map((message) => ({ leadId: message.leadId, leadName: message.leadName, convertedAt: message.convertedAt }))
    .sort((a, b) => (b.convertedAt ?? "").localeCompare(a.convertedAt ?? ""));
  return {
    sent: messages.length,
    responded,
    contactRate: percent(responded, messages.length),
    attended,
    attendanceAnswered,
    attendanceRate: percent(attended, attendanceAnswered),
    noContact,
    averageRating: ratingCount ? Math.round((ratingTotal / ratingCount) * 10) / 10 : null,
    ratingCount,
    saysClosed,
    openAlerts,
    leads: leads.size,
    converted: convertedLeads.length,
    conversionRate: percent(convertedLeads.length, leads.size),
    convertedLeads,
  };
}

/** Lê as respostas guardadas na pesquisa (jsonb) sem confiar no formato. */
export function readPostSaleAnswers(answers: unknown): { contacted: boolean | null; closedAnswer: PostSaleClosedAnswer | null } {
  const record = answers && typeof answers === "object" && !Array.isArray(answers) ? answers as Record<string, unknown> : {};
  const contacted = record.contacted === true || record.contacted === false ? record.contacted : null;
  const closedAnswer = record.closed === "yes" || record.closed === "no" || record.closed === "deciding" ? record.closed : null;
  return { contacted, closedAnswer };
}

export const POST_SALE_CHANNEL_LABELS: Record<PostSaleChannel, string> = { meta: "Meta", waha: "WAHA" };

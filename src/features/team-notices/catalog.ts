/**
 * Team notices (DEC-125): the automatic WhatsApp messages sent to team
 * members. Pure data, no I/O. Each notice has a class that decides which
 * delivery limits apply:
 * - critical: new lead and lead information. No limits and no business
 *   hours (a Saturday plantão still gets its offers); only the company
 *   number's short spacing applies.
 * - informative: sent Mon–Fri 08:00–18:00, within per-person limits.
 * - reminder: informative rules plus at most 2 per person per day.
 */
export type NoticeClass = "critical" | "informative" | "reminder" | "any_day";
export type NoticeChannel = "company_number" | "meta";

export type TeamNotice = {
  key: string;
  purpose: string;
  label: string;
  description: string;
  class: NoticeClass;
  defaultEnabled: boolean;
  /** Only the Meta template works (secret link); channel and switch are locked. */
  metaOnly?: boolean;
  /** Cannot be switched off (turning it off would break the operation); the channel is still chosen. */
  alwaysOn?: boolean;
  /** Channel before anything is saved. Meta only unless stated. */
  defaultChannel?: NoticeChannel;
  /** Free text typed in the chat, not an automatic notice: only the channel is chosen. */
  chat?: boolean;
  /** Goes to the WhatsApp numbers the director types (not to a team member): the card shows the field. */
  phoneRecipients?: boolean;
  /** Não sai no sábado nem no domingo: fica na fila até segunda às 08:00 (pedido do Vinicios, 14/11). */
  weekdaysOnly?: boolean;
  /** Other outbox purposes governed by this notice (same switch, channel and numbers; built-in text only). */
  extraPurposes?: readonly string[];
};

export const TEAM_NOTICES: readonly TeamNotice[] = [
  {
    key: "LEAD_OFFER",
    purpose: "newLeadAssignment",
    label: "Novo lead disponível",
    description: "Oferta de lead para o corretor aceitar. O link abre o lead no CRM, onde ele aceita.",
    class: "critical",
    defaultEnabled: true,
  },
  {
    key: "LEAD_ASSIGNMENT",
    purpose: "brokerLeadNotification",
    label: "Lead atribuído",
    description: "Avisa o corretor quando um lead é atribuído a ele.",
    class: "critical",
    defaultEnabled: true,
  },
  {
    key: "LEAD_ASSIGNMENT_CONFIRMED",
    purpose: "leadAssignmentConfirmed",
    label: "Informações do lead",
    description: "Depois do aceite: telefone, interesse, tipo, dependentes e cidade do lead.",
    class: "critical",
    defaultEnabled: true,
  },
  {
    key: "LEAD_ASSIGNMENT_UNAVAILABLE",
    purpose: "leadAssignmentUnavailable",
    label: "Lead indisponível",
    description: "Resposta quando o corretor tenta aceitar um lead que já foi para outra pessoa.",
    // Outcome of an offer: goes out at once, any day, like the offer itself.
    class: "critical",
    defaultEnabled: true,
  },
  {
    key: "LEAD_ASSIGNMENT_EXPIRED",
    purpose: "leadAssignmentExpired",
    label: "Oferta expirada",
    description: "Avisa que o prazo de aceite de uma oferta acabou.",
    // Outcome of an offer: goes out at once, any day, like the offer itself.
    class: "critical",
    defaultEnabled: false,
  },
  {
    key: "LEAD_CLIENT_RETURNED",
    purpose: "leadClientReturned",
    label: "Cliente voltou a chamar",
    description: "Avisa o corretor quando um lead dele manda mensagem no número oficial da empresa 24 h ou mais depois da distribuição. Mensagem no WhatsApp do próprio corretor não conta. Uma vez por lead.",
    // The client is writing now: goes out at once, any day, like the lead notices.
    class: "critical",
    defaultEnabled: true,
    defaultChannel: "company_number",
  },
  {
    key: "LEAD_WAITING_REPLY",
    purpose: "leadWaitingReply",
    label: "Cliente esperando resposta",
    description: "Avisa o corretor no WhatsApp quando o vigia vê o cliente dele esperando resposta há 15 min úteis. Só casos novos, uma vez por espera, em horário comercial e com limite por hora.",
    // O vigia já decide horário, limites e uma vez por espera (customer-waiting/broker-whatsapp-rules.ts).
    class: "critical",
    defaultEnabled: true,
    defaultChannel: "company_number",
  },
  {
    key: "LEAD_CLOSING_STAGE",
    purpose: "leadClosingStage",
    label: "Lead na etapa de fechamento",
    description: "Parabeniza o corretor quando um lead dele entra em Documentação ou Em análise e lembra de registrar no CRM valor, vidas, operadora/plano, documentos e data. Uma vez por lead.",
    // The broker is closing now: goes out at once, any day, like the lead notices.
    class: "critical",
    defaultEnabled: true,
    defaultChannel: "company_number",
  },
  {
    key: "LEAD_CLOSING_DIRECTOR",
    purpose: "leadClosingDirectorAlert",
    label: "Fechamento para a direção",
    description: "Quando um lead entra em Documentação ou Em análise, manda para os números escolhidos abaixo: cliente, corretor, valor e vidas e o resumo da conversa feito pela IA. Uma vez por lead e número. No sábado e no domingo fica guardado e sai na segunda às 8h.",
    // A deal is closing now: goes out at once on weekdays; weekends wait for Monday 08:00.
    class: "critical",
    weekdaysOnly: true,
    defaultEnabled: true,
    defaultChannel: "company_number",
    phoneRecipients: true,
  },
  {
    key: "LEAD_CONVERTED_DIRECTOR",
    purpose: "leadConvertedDirectorAlert",
    label: "Venda fechada para a direção",
    description: "Quando um lead vira venda (pela IA ou por uma pessoa), manda para os números abaixo: cliente, negócio, corretor, dias no fechamento, como a venda foi confirmada e o que falta no CRM. Se a venda já tinha sido avisada e o corretor conclui o Registrar venda depois, sai uma mensagem curta com o que foi registrado. Sem números próprios, usa os do Fechamento para a direção. Uma vez por lead e número. No sábado e no domingo fica guardado e sai na segunda às 8h.",
    // A sale just closed: goes out at once on weekdays; weekends wait for Monday 08:00.
    class: "critical",
    weekdaysOnly: true,
    defaultEnabled: true,
    defaultChannel: "company_number",
    phoneRecipients: true,
    // "Venda registrada no CRM": o registro depois do aviso, mesmo interruptor e números (DEC-179).
    extraPurposes: ["leadSaleRegisteredDirectorAlert"],
  },
  {
    key: "DAILY_LEADS_REPORT",
    purpose: "dailyLeadsReport",
    label: "Relatório das 18h",
    description: "Todo dia às 18h, para os números abaixo: quantos leads entraram em cada fila e quantos ficaram quentes, mornos e frios. Sem números próprios, usa os do Fechamento para a direção.",
    // Sai no fim do dia, de segunda a sexta (fora do horário comercial); no sábado e no domingo não sai.
    class: "any_day",
    weekdaysOnly: true,
    defaultEnabled: true,
    defaultChannel: "company_number",
    phoneRecipients: true,
  },
  {
    key: "LEAD_FEEDBACK_REMINDER",
    purpose: "leadFeedbackReminder",
    label: "Lembrete de feedback",
    description: "Pede o registro do atendimento de um lead. No máximo 2 por pessoa por dia.",
    class: "reminder",
    defaultEnabled: false,
  },
  {
    key: "TASK_REMINDER",
    purpose: "taskReminder",
    label: "Lembrete de tarefa",
    description: "Lembra uma tarefa comercial agendada. No máximo 2 por pessoa por dia.",
    class: "reminder",
    defaultEnabled: false,
  },
  {
    key: "BROKER_ACCOUNT_ACTIVATED",
    purpose: "brokerAccountActivated",
    label: "Conta ativada",
    description: "Confirma o acesso ao CRM depois do primeiro acesso. Acontece uma vez por pessoa.",
    class: "critical",
    defaultEnabled: true,
  },
  {
    key: "BROKER_WELCOME",
    purpose: "brokerInvitation",
    label: "Convite de primeiro acesso",
    description: "Link seguro de primeiro acesso. Sempre ligado: sem ele o colaborador não cria o acesso.",
    class: "critical",
    defaultEnabled: true,
    alwaysOn: true,
    defaultChannel: "meta",
  },
  {
    key: "DUTY_PRESENCE_CONFIRMATION",
    purpose: "dutyPresenceConfirmation",
    label: "Confirmação de presença no plantão",
    description: "Link para o corretor confirmar o plantão. Sempre ligado: sem ele o corretor não entra na distribuição.",
    class: "critical",
    defaultEnabled: true,
    alwaysOn: true,
    defaultChannel: "meta",
  },
  {
    key: "DUTY_SHIFT_REMINDER",
    purpose: "dutyShiftReminder",
    label: "Lembrete do plantão do dia seguinte",
    description: "Lembrete pelo número corporativo, inclusive aos fins de semana.",
    class: "any_day",
    defaultEnabled: true,
    alwaysOn: true,
    defaultChannel: "company_number",
  },
  {
    key: "BROKER_CHAT",
    purpose: "brokerChatText",
    label: "Mensagens do chat",
    description: "Mensagens escritas diretamente no chat para o corretor.",
    class: "critical",
    defaultEnabled: true,
    alwaysOn: true,
    defaultChannel: "company_number",
    chat: true,
  },
];

export const BROKER_CHAT_NOTICE = TEAM_NOTICES.find((notice) => notice.chat)!;

/** Avisos mostrados à diretoria: o lembrete 24 h só aparece com a chave feature_duty_reminder_24h da empresa ligada. */
export function teamNoticesFor(dutyReminderEnabled: boolean) {
  return TEAM_NOTICES.filter((notice) => dutyReminderEnabled || notice.key !== "DUTY_SHIFT_REMINDER");
}

const byPurpose = new Map(TEAM_NOTICES.flatMap((notice) => [notice.purpose, ...(notice.extraPurposes ?? [])].map((purpose) => [purpose, notice] as const)));
const byKey = new Map(TEAM_NOTICES.map((notice) => [notice.key, notice]));

export function teamNoticeForPurpose(purpose: string) {
  return byPurpose.get(purpose) ?? null;
}

export function teamNoticeByKey(key: string) {
  return byKey.get(key) ?? null;
}

/** `freeMessageIds`: library messages that rotate on the company number; empty uses the built-in versions. */
export type TeamNoticeSetting = { enabled: boolean; channel: NoticeChannel; freeMessageIds: string[] };

/**
 * Stored setting, or the default on/off from the catalog. The channel is always the company WhatsApp
 * (26/11/2026): every message to the team leaves only through it, never Meta, whatever was stored
 * before (see enqueueTeamMemberCompanyMessage in outbound-service).
 */
export function effectiveNoticeSetting(notice: TeamNotice, stored: Partial<TeamNoticeSetting> | null | undefined): TeamNoticeSetting {
  return {
    enabled: notice.metaOnly || notice.alwaysOn ? true : stored?.enabled ?? notice.defaultEnabled,
    channel: "company_number",
    freeMessageIds: notice.chat ? [] : [...new Set(stored?.freeMessageIds ?? [])],
  };
}

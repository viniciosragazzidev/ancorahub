/**
 * Trava dos lembretes da tarefa /api/internal/reminders (30/11/2026). Regras puras, sem I/O.
 *
 * A tarefa nunca tinha rodado em produção. Na primeira rodada mandou 562 lembretes de feedback e 263 de tarefa
 * vencida de leads de até um mês atrás, e depois repetiu cerca de 94 escaladas a cada 5 minutos. Três travas:
 * 1. Marca "desde": a primeira rodada grava a hora e nada que nasceu antes dela vale. Sem acumulado antigo.
 * 2. Idade máxima por motivo, em horas: mesmo com a marca perdida, nada antigo sai.
 * 3. Teto por rodada e por empresa: o excedente espera a próxima rodada (e aparece no resultado).
 * Cada lembrete tem uma chave idempotente (destinatário + item + motivo): repetir a rodada não manda de novo.
 */

/** Chave em system_settings com a hora da primeira rodada protegida. */
export const REMINDERS_SINCE_KEY = "reminders_job_since";

/** Idade máxima, em horas, do motivo de cada lembrete (desde que ele passou a valer). */
export const REMINDER_MAX_AGE_HOURS = {
  /** Lead ativo sem feedback: o ciclo inteiro (intervalo × tentativas) cabe em poucas horas. */
  feedback: 12,
  /** Lead entregue sem primeiro contato: o SLA redistribui antes disso. */
  firstContact: 2,
  /** Tarefa vencida: um aviso no dia em que venceu. */
  taskOverdue: 24,
  /** Foto do plantão: só no turno. */
  dutyPhoto: 3,
} as const;

/** Teto por rodada e por empresa. */
export const REMINDER_CAPS = {
  /** Sino + push. */
  notificationsPerTenant: 60,
  /** WhatsApp (só quando a chave da empresa liga). */
  whatsappPerTenant: 20,
} as const;

export type ReminderSkipCounts = { sent: number; alreadySent: number; tooOld: number; deferred: number };

export function emptyCounts(): ReminderSkipCounts {
  return { sent: 0, alreadySent: 0, tooOld: 0, deferred: 0 };
}

/** Lê a marca guardada. Valor ausente ou inválido: null (a rodada grava a marca e não manda nada antigo). */
export function parseSince(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * O motivo do lembrete ainda vale? Nasceu depois da marca "desde" e não passou da idade máxima.
 * `bornAt` é quando o lembrete passou a ser devido (ex.: entrada na etapa + intervalo; vencimento da tarefa).
 */
export function isFreshReason(input: { bornAt: Date | null | undefined; since: Date; now: Date; maxAgeHours: number }) {
  if (!input.bornAt) return false;
  const born = input.bornAt.getTime();
  if (Number.isNaN(born)) return false;
  if (born < input.since.getTime()) return false;
  if (born > input.now.getTime()) return false;
  return input.now.getTime() - born <= input.maxAgeHours * 60 * 60_000;
}

/** Limite mais antigo para a consulta: nada antes da marca nem antes da idade máxima. */
export function oldestBornAt(since: Date, now: Date, maxAgeHours: number) {
  return new Date(Math.max(since.getTime(), now.getTime() - maxAgeHours * 60 * 60_000));
}

export type FeedbackLead = {
  id: string;
  nome: string;
  corretorId: string;
  status: string;
  /** Quando o lembrete passou a valer: entrada na etapa (ativo) ou entrega (sem primeiro contato). */
  startedAt: Date;
};

export type FeedbackHistory = {
  /** Lembretes deste lead para este corretor desde `startedAt`. */
  count: number;
  /** Último lembrete deste lead para este corretor. */
  lastSentAt: Date | null;
};

export type FeedbackNotice = {
  leadId: string;
  recipientUserId: string;
  kind: "first_contact" | "first_contact_urgent" | "feedback" | "feedback_urgent";
  title: string;
  message: string;
  idempotencyKey: string;
};

export type FeedbackSettings = {
  intervalMinutes: number;
  maxAttempts: number;
  firstContactIntervalMinutes: number;
  firstContactMaxAttempts: number;
  slaFirstContactMinutes: number;
};

/** Chave por lead + corretor + começo do motivo + tentativa: a mesma rodada repetida nunca manda de novo. */
export function feedbackKey(lead: Pick<FeedbackLead, "id" | "corretorId" | "startedAt">, part: string) {
  return `feedback:${lead.id}:${lead.corretorId}:${lead.startedAt.toISOString()}:${part}`;
}

/**
 * Decide os lembretes de feedback de uma rodada. Um lembrete por intervalo, no máximo `maxAttempts`, e a
 * escalada ("urgente") UMA vez por lead e etapa. Nada de motivo antigo (marca "desde" e idade máxima).
 */
export function planFeedbackNotices(input: {
  leads: readonly FeedbackLead[];
  history: ReadonlyMap<string, FeedbackHistory>;
  existingKeys: ReadonlySet<string>;
  settings: FeedbackSettings;
  since: Date;
  now: Date;
}): { notices: FeedbackNotice[]; counts: ReminderSkipCounts } {
  const counts = emptyCounts();
  const notices: FeedbackNotice[] = [];
  const { settings, now } = input;
  for (const lead of input.leads) {
    const firstContact = lead.status === "distributed";
    const interval = firstContact ? settings.firstContactIntervalMinutes : settings.intervalMinutes;
    const maxAttempts = firstContact ? settings.firstContactMaxAttempts : settings.maxAttempts;
    const bornAt = new Date(lead.startedAt.getTime() + interval * 60_000);
    const maxAgeHours = firstContact ? REMINDER_MAX_AGE_HOURS.firstContact : REMINDER_MAX_AGE_HOURS.feedback;
    if (!isFreshReason({ bornAt, since: input.since, now, maxAgeHours })) {
      counts.tooOld += 1;
      continue;
    }
    const history = input.history.get(`${lead.id}:${lead.corretorId}`) ?? { count: 0, lastSentAt: null };
    // Um lembrete por intervalo: a tarefa roda a cada 5 min, o lembrete não.
    if (history.lastSentAt && now.getTime() - history.lastSentAt.getTime() < interval * 60_000) {
      counts.alreadySent += 1;
      continue;
    }
    const urgent = history.count >= maxAttempts;
    const key = feedbackKey(lead, urgent ? "urgent" : String(history.count + 1));
    if (input.existingKeys.has(key)) {
      counts.alreadySent += 1;
      continue;
    }
    if (firstContact) {
      notices.push(urgent
        ? { leadId: lead.id, recipientUserId: lead.corretorId, kind: "first_contact_urgent", idempotencyKey: key, title: "⚠️ Primeiro contato urgente", message: `O lead ${lead.nome} está sem primeiro contato há mais de ${settings.slaFirstContactMinutes} minutos. Será redistribuído em breve.` }
        : { leadId: lead.id, recipientUserId: lead.corretorId, kind: "first_contact", idempotencyKey: key, title: "⚡ Faça o primeiro contato", message: `Você recebeu ${lead.nome} há mais de ${interval} min. Inicie o atendimento para não perder o lead (${history.count + 1}/${maxAttempts}).` });
    } else {
      notices.push(urgent
        ? { leadId: lead.id, recipientUserId: lead.corretorId, kind: "feedback_urgent", idempotencyKey: key, title: "⚠️ Feedback urgente", message: `O lead ${lead.nome} precisa de feedback há mais de ${maxAttempts} períodos. Registre agora para evitar redistribuição.` }
        : { leadId: lead.id, recipientUserId: lead.corretorId, kind: "feedback", idempotencyKey: key, title: "Atualize o atendimento", message: `Registre um feedback sobre ${lead.nome} e atualize o status (${history.count + 1}/${maxAttempts}).` });
    }
  }
  return { notices, counts };
}

/** Aplica o teto: os primeiros `cap` saem, o resto espera a próxima rodada. */
export function applyCap<T>(items: readonly T[], cap: number): { now: T[]; deferred: number } {
  return { now: items.slice(0, Math.max(0, cap)), deferred: Math.max(0, items.length - Math.max(0, cap)) };
}

/** Uma vez por tarefa vencida e responsável. */
export function taskOverdueKey(taskId: string, recipientUserId: string) {
  return `task-overdue:${taskId}:${recipientUserId}`;
}

/** Resumo da direção: no máximo um por hora e só quando houve escalada nova. */
export function escalationSummaryKey(tenantId: string, directorId: string, now: Date) {
  return `feedback-escalated-summary:${tenantId}:${directorId}:${now.toISOString().slice(0, 13)}`;
}

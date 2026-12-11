/**
 * Abordagem da Sasá (11/12/2026): regras puras de horário, limite, horários livres para reunião e textos.
 * Sem banco e sem rede, para testar.
 */

export type SendWindowId = "weekdays_9_18" | "weekdays_10_17" | "mon_sat_9_18";
export type SlotPresetId = "10-12,14-17" | "10-12" | "14-17" | "9-18";
export type Weekday = "1" | "2" | "3" | "4" | "5";

export type OutreachSettings = {
  enabled: boolean;
  wahaNumberId: string;
  window: SendWindowId;
  dailyLimit: number;
  /** Intervalo entre mensagens frias (primeira e lembrete). Ausente nas abordagens ligadas antes de 11/12/2026: vale o padrão. */
  gap?: GapId;
  /** Horários livres para reunião, por dia útil (1 = segunda). Null = sem reunião no dia. */
  slots: Record<Weekday, SlotPresetId | null>;
  enabledAt: string | null;
  enabledBy: string | null;
};

export type MeetingFacts = {
  at: string;
  mode: "call" | "video";
  contactName: string | null;
  contactRole: string | null;
  summary: string;
  livesHint: string | null;
  bookedAt: string;
};

export const SEND_WINDOWS: Record<SendWindowId, { days: number[]; start: number; end: number; label: string }> = {
  weekdays_9_18: { days: [1, 2, 3, 4, 5], start: 9, end: 18, label: "Dia útil, 9h às 18h" },
  weekdays_10_17: { days: [1, 2, 3, 4, 5], start: 10, end: 17, label: "Dia útil, 10h às 17h" },
  mon_sat_9_18: { days: [1, 2, 3, 4, 5, 6], start: 9, end: 18, label: "Segunda a sábado, 9h às 18h" },
};

export const DAILY_LIMIT_OPTIONS = [10, 20, 30, 40] as const;

/** Intervalo entre mensagens frias, sorteado dentro da faixa para não ter ritmo de robô (evita bloqueio do número). */
export type GapId = "3_6" | "5_10" | "10_20";
export const GAP_OPTIONS: Record<GapId, { label: string; min: number; max: number }> = {
  "3_6": { label: "3 a 6 min", min: 3, max: 6 },
  "5_10": { label: "5 a 10 min", min: 5, max: 10 },
  "10_20": { label: "10 a 20 min", min: 10, max: 20 },
};
export const DEFAULT_GAP: GapId = "5_10";

/** Quanto esperar depois do último envio do número. Sorteio fixo por envio (sai do horário dele), então o mesmo envio dá sempre a mesma espera. */
export function coldGapMs(gap: GapId | undefined, lastSentAt: Date | null) {
  const range = GAP_OPTIONS[gap ?? DEFAULT_GAP] ?? GAP_OPTIONS[DEFAULT_GAP];
  if (!lastSentAt) return range.min * 60_000;
  const seed = Math.abs(Math.sin(lastSentAt.getTime() / 1000) * 10_000) % 1;
  return Math.round((range.min + seed * (range.max - range.min)) * 60_000);
}

export const SLOT_PRESETS: Record<SlotPresetId, { label: string; ranges: Array<[number, number]> }> = {
  "10-12,14-17": { label: "10h às 12h e 14h às 17h", ranges: [[10, 12], [14, 17]] },
  "10-12": { label: "10h às 12h", ranges: [[10, 12]] },
  "14-17": { label: "14h às 17h", ranges: [[14, 17]] },
  "9-18": { label: "9h às 18h", ranges: [[9, 18]] },
};

export const WEEKDAYS: Array<{ id: Weekday; label: string }> = [
  { id: "1", label: "Segunda" },
  { id: "2", label: "Terça" },
  { id: "3", label: "Quarta" },
  { id: "4", label: "Quinta" },
  { id: "5", label: "Sexta" },
];

export function defaultOutreach(wahaNumberId: string): OutreachSettings {
  return {
    enabled: false,
    wahaNumberId,
    window: "weekdays_9_18",
    dailyLimit: 20,
    gap: DEFAULT_GAP,
    slots: { "1": "10-12,14-17", "2": "10-12,14-17", "3": "10-12,14-17", "4": "10-12,14-17", "5": "10-12,14-17" },
    enabledAt: null,
    enabledBy: null,
  };
}

/** São Paulo não tem horário de verão desde 2019: UTC-3 fixo. */
const SP_OFFSET_MS = 3 * 3_600_000;

export function spClock(now: Date) {
  const local = new Date(now.getTime() - SP_OFFSET_MS);
  return {
    day: local.getUTCDay(),
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes(),
    dateKey: local.toISOString().slice(0, 10),
  };
}

function spDate(dateKey: string, hour: number) {
  return new Date(`${dateKey}T${String(hour).padStart(2, "0")}:00:00-03:00`);
}

function addDays(dateKey: string, days: number) {
  const d = new Date(`${dateKey}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function inSendWindow(window: SendWindowId, now: Date) {
  const rule = SEND_WINDOWS[window];
  const clock = spClock(now);
  return rule.days.includes(clock.day) && clock.hour >= rule.start && clock.hour < rule.end;
}

/** Quando a próxima mensagem pode sair: "hoje até 18h" ou "amanhã a partir das 9h". */
export function nextSendText(window: SendWindowId, now: Date) {
  const rule = SEND_WINDOWS[window];
  if (inSendWindow(window, now)) return `Sai hoje até ${rule.end}h`;
  const clock = spClock(now);
  for (let offset = 0; offset < 8; offset += 1) {
    const key = addDays(clock.dateKey, offset);
    const day = new Date(`${key}T12:00:00Z`).getUTCDay();
    if (!rule.days.includes(day)) continue;
    if (offset === 0 && clock.hour >= rule.start) continue;
    const when = offset === 0 ? "hoje" : offset === 1 ? "amanhã" : WEEKDAY_NAME[day];
    return `Sai ${when} a partir das ${rule.start}h`;
  }
  return "Sai no próximo dia útil";
}

const WEEKDAY_NAME = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MONTH_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/**
 * Horários livres para reunião: de hora em hora dentro das faixas do dia, a partir de 3 h depois de agora,
 * nos próximos 10 dias, sem repetir horário já marcado (uma reunião por hora).
 */
export function freeSlots(slots: OutreachSettings["slots"], booked: Date[], now: Date, count = 8) {
  const result: Date[] = [];
  const earliest = now.getTime() + 3 * 3_600_000;
  const taken = new Set(booked.map((d) => Math.floor(d.getTime() / 3_600_000)));
  const today = spClock(now).dateKey;
  for (let offset = 0; offset < 14 && result.length < count; offset += 1) {
    const key = addDays(today, offset);
    const day = String(new Date(`${key}T12:00:00Z`).getUTCDay()) as Weekday;
    const preset = slots[day];
    if (!preset) continue;
    for (const [start, end] of SLOT_PRESETS[preset].ranges) {
      for (let hour = start; hour < end && result.length < count; hour += 1) {
        const at = spDate(key, hour);
        if (at.getTime() < earliest || taken.has(Math.floor(at.getTime() / 3_600_000))) continue;
        result.push(at);
      }
    }
  }
  return result;
}

/** "quinta, 11 dez, 14h" */
export function slotLong(at: Date | string) {
  const d = new Date(new Date(at).getTime() - SP_OFFSET_MS);
  const minutes = d.getUTCMinutes();
  return `${WEEKDAY_NAME[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]}, ${d.getUTCHours()}h${minutes ? String(minutes).padStart(2, "0") : ""}`;
}

/** "Qui 11 dez, 14h" */
export function slotShort(at: Date | string) {
  const d = new Date(new Date(at).getTime() - SP_OFFSET_MS);
  return `${WEEKDAY_SHORT[d.getUTCDay()]} ${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]}, ${d.getUTCHours()}h`;
}

/** "quinta às 14h" (para a mensagem à empresa) */
export function slotSpoken(at: Date | string) {
  const d = new Date(new Date(at).getTime() - SP_OFFSET_MS);
  return `${WEEKDAY_NAME[d.getUTCDay()]} às ${d.getUTCHours()}h`;
}

/** Primeira mensagem: tom de consultora, sem artigo antes do nome (não sabemos se é "o" ou "a"). */
export function firstOutreachMessage(companyName: string) {
  return `Oi, tudo bem? É da ${companyName}? Aqui é a Sasá, da Âncora Saúde. Ajudo empresas aqui do Rio a oferecer plano de saúde para a equipe com preço de plano empresarial, que costuma sair bem abaixo do individual. Vocês já têm plano para o time? Se fizer sentido, preparo uma simulação sem compromisso e te explico em 15 minutos, por ligação ou vídeo. Se preferir não receber mensagens, é só me avisar.`;
}

export function reminderMessage() {
  return "Oi, tudo bem? Passando para retomar: consigo montar uma simulação de plano empresarial para a equipe de vocês, comparando as principais operadoras e sem compromisso. São 15 minutos, por ligação ou vídeo. Posso preparar?";
}

export const OPT_OUT_REPLY = "Combinado, não te mando mais mensagens. Obrigada e bom trabalho!";
export const WANTS_PERSON_REPLY = "Claro! Vou pedir para um colega aqui da Âncora falar com você em seguida.";

/** "SAIR", "parar", "não quero receber"... sai na hora, sem IA. */
export function isOptOut(body: string) {
  const text = body.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
  return /^(sair|parar|pare|stop|remover|descadastrar|cancelar)\b[.!]*$/.test(text)
    || /(nao|n) (quero|desejo) (mais )?receber/.test(text)
    || /(tira|remov[ea]|exclu[ia]) (meu|o meu|esse|este) (numero|contato)/.test(text);
}

/** Últimos 11 dígitos do telefone, para casar a resposta com a empresa. */
export function phoneTail(phone: string | null | undefined) {
  const digits = String(phone ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-11) : null;
}

/** Destino do WhatsApp: o do site, senão o celular do mapa, senão o fixo (pode ter WhatsApp Business). */
export function outreachDestination(target: { whatsapp: string | null; phone: string | null }) {
  const raw = target.whatsapp ?? target.phone;
  const digits = String(raw ?? "").replace(/\D/g, "").replace(/^55/, "");
  if (digits.length !== 10 && digits.length !== 11) return null;
  return `55${digits}`;
}

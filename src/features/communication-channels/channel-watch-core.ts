/**
 * Vigia dos números do WhatsApp na Meta (1/12/2026): um número oficial ou do aplicativo (coexistência) que
 * para de mandar eventos para o CRM fica mudo sem ninguém saber. Em 28/11 o número da FILA TATIANA parou às
 * 01:38 e os contatos de dois dias de anúncio não viraram lead. Regras puras, sem I/O.
 */

/** Horário comercial em São Paulo: de 8h até antes das 22h. */
export const WATCH_BUSINESS_START_HOUR = 8;
export const WATCH_BUSINESS_END_HOUR = 22;
/** Sem nenhum evento por este tempo, o número está sem sinal (no horário comercial e fora dele). */
export const WATCH_SILENCE_BUSINESS_MINUTES = 3 * 60;
export const WATCH_SILENCE_NIGHT_MINUTES = 8 * 60;

/** Hora de 0 a 23 em São Paulo (UTC-3, sem horário de verão desde 2019). */
export function saoPauloHour(now: Date) {
  return (now.getUTCHours() + 21) % 24;
}

export function silenceLimitMinutes(now: Date) {
  const hour = saoPauloHour(now);
  return hour >= WATCH_BUSINESS_START_HOUR && hour < WATCH_BUSINESS_END_HOUR ? WATCH_SILENCE_BUSINESS_MINUTES : WATCH_SILENCE_NIGHT_MINUTES;
}

/** O que o vigia guarda por número enquanto o aviso de queda está valendo. */
export type ChannelWatchMemory = { alertedAt: string; silentSince: string | null };

export function parseChannelWatchMemory(raw: string | null | undefined): ChannelWatchMemory | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<ChannelWatchMemory>;
    if (typeof value.alertedAt !== "string" || Number.isNaN(Date.parse(value.alertedAt))) return null;
    return { alertedAt: value.alertedAt, silentSince: typeof value.silentSince === "string" ? value.silentSince : null };
  } catch {
    return null;
  }
}

export function channelWatchKey(channelId: string) {
  return `channel_watch_${channelId}`;
}

/** Minutos desde o último evento; null quando o número nunca mandou evento. */
export function silentMinutes(lastEventAt: Date | null, now: Date) {
  if (!lastEventAt) return null;
  return Math.max(0, Math.floor((now.getTime() - lastEventAt.getTime()) / 60_000));
}

/**
 * Um aviso por queda: "alert" na primeira vez que o silêncio passa do limite, "recovered" quando volta a chegar
 * evento depois do aviso, "none" no resto (inclusive enquanto a queda já avisada continua).
 * Número que nunca mandou evento não é vigiado (ainda está sendo conectado).
 */
export function decideChannelWatch(input: { lastEventAt: Date | null; now: Date; memory: ChannelWatchMemory | null }): "alert" | "recovered" | "none" {
  if (input.memory) {
    return input.lastEventAt && input.lastEventAt.getTime() > Date.parse(input.memory.alertedAt) ? "recovered" : "none";
  }
  const minutes = silentMinutes(input.lastEventAt, input.now);
  if (minutes === null) return "none";
  return minutes >= silenceLimitMinutes(input.now) ? "alert" : "none";
}

/** "45 min", "5 h", "2 dias". */
export function formatSilence(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} dias`;
}

/** Sem sinal para a tela: o mesmo limite do vigia, sem depender do aviso já ter saído. */
export function isChannelSilent(lastEventAt: Date | null, now: Date) {
  const minutes = silentMinutes(lastEventAt, now);
  return minutes !== null && minutes >= silenceLimitMinutes(now);
}

const timeLabel = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

/** Textos do aviso (app e WhatsApp). Frases curtas, com o que fazer e onde. */
export function silenceAlertText(input: { phone: string; queueName: string | null; lastEventAt: Date; baseUrl: string | null }) {
  const where = input.queueName ? ` (${input.queueName})` : "";
  const since = timeLabel.format(input.lastEventAt).replace(",", " às");
  const title = `WhatsApp ${input.phone} sem sinal`;
  const message = `O número ${input.phone}${where} parou de receber mensagens no CRM desde ${since}. Contatos novos não viram lead até reconectar. Reconecte em Integrações › WhatsApp.`;
  const base = input.baseUrl?.trim().replace(/\/$/, "");
  const whatsapp = base ? `${message}\n\n${base}/integrations/whatsapp` : message;
  return { title, message, whatsapp };
}

export function recoveredAlertText(input: { phone: string; queueName: string | null; silentSince: Date | null; baseUrl: string | null }) {
  const where = input.queueName ? ` (${input.queueName})` : "";
  const title = `WhatsApp ${input.phone} voltou`;
  const gap = input.silentSince ? ` Para recuperar quem escreveu desde ${timeLabel.format(input.silentSince).replace(",", " às")}, use Entrada de leads › Recuperar contatos.` : "";
  const message = `O número ${input.phone}${where} voltou a receber mensagens no CRM.${gap}`;
  const base = input.baseUrl?.trim().replace(/\/$/, "");
  const whatsapp = base ? `${message}\n\n${base}/integrations/whatsapp` : message;
  return { title, message, whatsapp };
}

/**
 * Quem recebe o aviso de número sem sinal (07/12/2026, pedido do diretor): só o diretor com este telefone, não todos
 * os diretores. Confere pelos últimos dígitos, com ou sem 55 e nono dígito como cadastrado.
 */
export const CHANNEL_WATCH_RECIPIENT_PHONE = "21959307782";

export function isChannelWatchRecipient(phone: string | null | undefined) {
  const digits = String(phone ?? "").replace(/\D/g, "");
  return digits.length >= 10 && digits.endsWith(CHANNEL_WATCH_RECIPIENT_PHONE);
}

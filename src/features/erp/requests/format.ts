const TIME_ZONE = "America/Sao_Paulo";
const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const WEEKDAYS_TITLE = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** R$ 2.384,70 (o Intl usa espaço não separável; normaliza para o espaço comum). */
export function formatCents(cents: number) {
  return money.format(cents / 100).replace(/ /g, " ");
}

/** 10/12 a partir de 2026-12-10. */
export function formatDayMonth(isoDate: string) {
  const [, month, day] = isoDate.split("-");
  return `${day}/${month}`;
}

/** 10/12/2026. */
export function formatDate(isoDate: string) {
  const [year, month, day] = isoDate.split("-");
  return `${day}/${month}/${year}`;
}

/** Data de hoje em São Paulo, yyyy-mm-dd. */
export function todayIso(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function weekdayOf(isoDate: string) {
  const [year, month, day] = isoDate.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** "10/12/2026, quinta" (campo de previsão). */
export function formatDueDate(isoDate: string) {
  return `${formatDate(isoDate)}, ${WEEKDAYS[weekdayOf(isoDate)]}`;
}

/** Cabeçalho do dia na tabela de pagamentos: "Hoje, quinta 03/12" ou "Sexta, 04/12". */
export function formatDayGroup(isoDate: string, today = todayIso()) {
  const weekday = weekdayOf(isoDate);
  if (isoDate === today) return `Hoje, ${WEEKDAYS[weekday]} ${formatDayMonth(isoDate)}`;
  return `${WEEKDAYS_TITLE[weekday]}, ${formatDayMonth(isoDate)}`;
}

/** "Dezembro de 2026" a partir de 2026-12. */
export function formatMonth(month: string) {
  const [year, m] = month.split("-").map(Number) as [number, number];
  const name = MONTHS[m - 1] ?? "";
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} de ${year}`;
}

export function shiftMonth(month: string, delta: number) {
  const [year, m] = month.split("-").map(Number) as [number, number];
  const index = year * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** Quando foi enviada/decidida: "Hoje 09h12", "Ontem 17h55", "01/12 18h22". */
export function formatWhen(iso: string, now = new Date()) {
  const date = new Date(iso);
  const parts = new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const time = `${get("hour")}h${get("minute")}`;
  const day = todayIso(date);
  const today = todayIso(now);
  const yesterday = todayIso(new Date(now.getTime() - 86_400_000));
  if (day === today) return `Hoje ${time}`;
  if (day === yesterday) return `Ontem ${time}`;
  return `${get("day")}/${get("month")} ${time}`;
}

/** "hoje 10h05" para frases ("Renan Costa, hoje 10h05"). */
export function formatWhenLower(iso: string, now = new Date()) {
  const text = formatWhen(iso, now);
  return text.startsWith("Hoje") || text.startsWith("Ontem") ? `${text.charAt(0).toLowerCase()}${text.slice(1)}` : text;
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return `${parts[0]![0] ?? ""}${parts.length > 1 ? parts[parts.length - 1]![0] ?? "" : ""}`.toUpperCase();
}

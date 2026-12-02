/** Período da tela de Desempenho (Hoje, 7 dias, 30 dias, Mês ou datas escolhidas), em dias de São Paulo. */

export type PeriodKey = "hoje" | "7d" | "30d" | "mes" | "datas";
export type Period = { key: PeriodKey; from: string; to: string; days: string[]; previousFrom: string; previousTo: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;

const toUtc = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => fromUtc(toUtc(day) + n * 86_400_000);

export function todayInSaoPaulo(now: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function listDays(from: string, to: string) {
  const days: string[] = [];
  for (let day = from; day <= to && days.length < MAX_DAYS; day = addDays(day, 1)) days.push(day);
  return days;
}

export function parsePeriod(params: { periodo?: string | null; de?: string | null; ate?: string | null }, now: Date): Period {
  const today = todayInSaoPaulo(now);
  let key: PeriodKey = "30d";
  let from = addDays(today, -29);
  let to = today;
  if (params.periodo === "hoje") { key = "hoje"; from = today; }
  else if (params.periodo === "7d") { key = "7d"; from = addDays(today, -6); }
  else if (params.periodo === "mes") { key = "mes"; from = `${today.slice(0, 8)}01`; }
  else if (params.periodo === "datas" && params.de && params.ate && DAY.test(params.de) && DAY.test(params.ate)) {
    const [a, b] = params.de <= params.ate ? [params.de, params.ate] : [params.ate, params.de];
    key = "datas";
    to = b > today ? today : b;
    from = a > to ? to : a;
    if (listDays(from, to).length >= MAX_DAYS) from = addDays(to, -(MAX_DAYS - 1));
  }
  const days = listDays(from, to);
  const previousTo = addDays(from, -1);
  const previousFrom = addDays(previousTo, -(days.length - 1));
  return { key, from, to, days, previousFrom, previousTo };
}

/** Início do dia em São Paulo (UTC-3, sem horário de verão desde 2019) como instante. */
export const startOfDay = (day: string) => new Date(`${day}T00:00:00-03:00`);
export const endOfDayExclusive = (day: string) => new Date(toUtc(addDays(day, 1)) + 3 * 3_600_000);

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const shortDay = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;

export function periodLabel(period: Period) {
  if (period.key === "hoje") return "Hoje";
  if (period.key === "7d") return "Últimos 7 dias";
  if (period.key === "30d") return "Últimos 30 dias";
  if (period.key === "mes") return "Este mês";
  return `${shortDay(period.from)} a ${shortDay(period.to)}`;
}

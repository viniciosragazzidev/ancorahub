/**
 * Entradas do turno por hora no Resumo da Distribuição (Leads vivo, 29/11/2026). Puro: recebe as horas já contadas
 * (06h às 19h, WhatsApp x formulário, `toHours` do painel) e acha o horário quente.
 */
import { PULSE_FIRST_HOUR, type PulseHour } from "@/features/dashboard/essential/pulse-core";

/** As `size` horas seguidas com mais entradas (empate: a mais cedo). Sem entradas, nada. */
export function hotWindow(hours: readonly PulseHour[], size = 3): { from: number; to: number; total: number } | null {
  const totals = hours.map((hour) => hour.whatsapp + hour.form);
  if (!totals.some((value) => value > 0)) return null;
  const width = Math.max(1, Math.min(size, totals.length));
  let best = { from: 0, to: width - 1, total: -1 };
  for (let start = 0; start + width <= totals.length; start += 1) {
    const total = totals.slice(start, start + width).reduce((sum, value) => sum + value, 0);
    if (total > best.total) best = { from: start, to: start + width - 1, total };
  }
  return best.total > 0 ? best : null;
}

/** Hora de agora em São Paulo (0 a 23). */
export function saoPauloHour(now: Date): number {
  const hour = Number(new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(now));
  return Number.isFinite(hour) ? hour : now.getHours();
}

/** Coluna da hora de agora na faixa das 06h às 19h; antes das 06h, -1 (nada chegou ainda no dia). */
export function turnHourIndex(now: Date, columns: number): number {
  const index = saoPauloHour(now) - PULSE_FIRST_HOUR;
  if (index < 0) return -1;
  return Math.min(columns - 1, index);
}

/** "10h às 12h" (a última hora conta inteira). */
export function hourRangeLabel(fromIndex: number, toIndex: number): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(PULSE_FIRST_HOUR + fromIndex)}h às ${pad(PULSE_FIRST_HOUR + toIndex + 1)}h`;
}

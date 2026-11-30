/**
 * Área "Requalificação dos frios" do Painel (aba Qualidade dos leads, 30/11/2026): contas puras sobre linhas já
 * agrupadas pelo banco. Mesma régua do requalificador (cold-lead-requalification-policy.ts): uma tentativa automática
 * 3 h depois de esfriar, só para quem esfriou nas últimas 24 h, enviada das 8 h às 20 h (São Paulo).
 */
import {
  AUTOMATIC_COLD_LEAD_REQUALIFICATION,
  AUTOMATIC_REQUALIFICATION_LOOKBACK_HOURS,
  nextRequalificationBusinessWindowAt,
} from "@/features/ai-qualification/cold-lead-requalification-policy";
import { alignToJobRun } from "@/features/live-status/job-schedule";

const HOUR = 3_600_000;
const INTERVAL_MS = AUTOMATIC_COLD_LEAD_REQUALIFICATION.intervalMinutes * 60_000;
const LOOKBACK_MS = AUTOMATIC_REQUALIFICATION_LOOKBACK_HOURS * HOUR;

/** Um lead do período que esfriou: ainda frio sem corretor, ou que recebeu tentativa de requalificação. */
export type PeriodColdLeadRow = {
  queueId: string | null;
  /** Continua frio, sem corretor e elegível para requalificar agora. */
  coldNow: boolean;
  /** Quando esfriou (fim da qualificação, o tempo limite que o segurou ou a chegada). */
  coldSince: Date;
  /** Saídas do requalificador (automática, manual ou da régua), sem as canceladas. */
  attempts: number;
  /** Mandou mensagem depois da primeira tentativa. */
  responded: boolean;
  /** Recuperado: respondeu depois da tentativa e a qualificação marcou morno ou quente. */
  recovered: "hot" | "warm" | null;
};

/** Frio sem corretor das últimas 48 h (faixa viva): base da próxima rodada automática. */
export type LiveColdRow = { queueId: string | null; coldSince: Date; attempts: number };

export type RequalificationCounts = {
  /** Esfriaram no período (ainda frios ou já tentados). */
  cold: number;
  /** Ainda frios sem corretor. */
  coldNow: number;
  requalified: number;
  once: number;
  twicePlus: number;
  responded: number;
  recovered: number;
  hot: number;
  warm: number;
  /** Sem tentativa, dentro das 24 h: a régua automática ainda vai tentar. */
  waiting: number;
  /** Sem tentativa, esfriou há mais de 24 h: só a requalificação manual alcança. */
  outsideWindow: number;
  /** Já tentados, ainda frios e sem resposta. */
  noAnswer: number;
};

export type NextRequalification =
  | { state: "scheduled"; at: Date; recipients: number; waiting: number }
  | { state: "off" }
  | { state: "turbo" }
  | { state: "none" };

export type RequalificationQueue = { queueId: string | null; name: string; counts: RequalificationCounts; next: NextRequalification };

export type RequalificationSummary = { totals: RequalificationCounts; next: NextRequalification; byQueue: RequalificationQueue[]; truncated: boolean };

export function emptyRequalificationCounts(): RequalificationCounts {
  return { cold: 0, coldNow: 0, requalified: 0, once: 0, twicePlus: 0, responded: 0, recovered: 0, hot: 0, warm: 0, waiting: 0, outsideWindow: 0, noAnswer: 0 };
}

export function countRequalification(rows: readonly PeriodColdLeadRow[], now: Date): RequalificationCounts {
  const counts = emptyRequalificationCounts();
  for (const row of rows) {
    counts.cold += 1;
    if (row.coldNow) counts.coldNow += 1;
    if (row.attempts > 0) {
      counts.requalified += 1;
      if (row.attempts === 1) counts.once += 1;
      else counts.twicePlus += 1;
      if (row.responded) counts.responded += 1;
      if (row.recovered) {
        counts.recovered += 1;
        if (row.recovered === "hot") counts.hot += 1;
        else counts.warm += 1;
      }
      if (row.coldNow && !row.responded) counts.noAnswer += 1;
    } else if (row.coldNow) {
      if (now.getTime() - row.coldSince.getTime() <= LOOKBACK_MS) counts.waiting += 1;
      else counts.outsideWindow += 1;
    }
  }
  return counts;
}

/**
 * A próxima rodada automática: o primeiro frio sem tentativa dentro das 24 h fica pronto 3 h depois de esfriar; o
 * envio sai no passo do robô e só das 8 h às 20 h. "Vão receber" = os que já estarão prontos nessa rodada.
 */
export function nextRequalification(input: { rows: readonly LiveColdRow[]; now: Date; automaticEnabled: boolean; turboCovers: boolean }): NextRequalification {
  if (!input.automaticEnabled) return { state: "off" };
  if (input.turboCovers) return { state: "turbo" };
  const nowMs = input.now.getTime();
  const eligible = input.rows.filter((row) => row.attempts === 0 && nowMs - row.coldSince.getTime() <= LOOKBACK_MS);
  if (!eligible.length) return { state: "none" };
  const first = eligible.reduce((best, row) => (row.coldSince < best.coldSince ? row : best));
  const dueAt = new Date(first.coldSince.getTime() + INTERVAL_MS);
  const at = alignToJobRun("qualification-timeout", nextRequalificationBusinessWindowAt(dueAt > input.now ? dueAt : input.now), input.now);
  const recipients = eligible.filter((row) => row.coldSince.getTime() + INTERVAL_MS <= at.getTime() && at.getTime() - row.coldSince.getTime() <= LOOKBACK_MS).length;
  return { state: "scheduled", at, recipients, waiting: eligible.length };
}

export function summarizeRequalification(input: {
  rows: readonly PeriodColdLeadRow[];
  live: { rows: readonly LiveColdRow[]; automaticEnabled: boolean; turboCovers: boolean; truncated?: boolean };
  now: Date;
  /** Filtro de fila da tela: a próxima rodada passa a contar só essa fila. */
  queueId?: string | null;
  queueNames: ReadonlyMap<string, string>;
}): RequalificationSummary {
  const liveRows = input.queueId ? input.live.rows.filter((row) => row.queueId === input.queueId) : input.live.rows;
  const flags = { automaticEnabled: input.live.automaticEnabled, turboCovers: input.live.turboCovers };
  const byQueueRows = new Map<string, PeriodColdLeadRow[]>();
  for (const row of input.rows) {
    const key = row.queueId ?? "__none";
    byQueueRows.set(key, [...(byQueueRows.get(key) ?? []), row]);
  }
  const byQueue = [...byQueueRows.entries()].map(([key, rows]): RequalificationQueue => {
    const queueId = key === "__none" ? null : key;
    return {
      queueId,
      name: queueId ? input.queueNames.get(queueId) ?? "Fila removida" : "Sem fila",
      counts: countRequalification(rows, input.now),
      next: nextRequalification({ rows: input.live.rows.filter((row) => row.queueId === queueId), now: input.now, ...flags }),
    };
  }).sort((a, b) => b.counts.cold - a.counts.cold || a.name.localeCompare(b.name, "pt-BR"));
  return {
    totals: countRequalification(input.rows, input.now),
    next: nextRequalification({ rows: liveRows, now: input.now, ...flags }),
    byQueue,
    truncated: Boolean(input.live.truncated),
  };
}

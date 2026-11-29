/**
 * Linha "Clientes que esperaram mais de 2 h" dos relatórios diário e do plantão (27/11/2026, plano "Ninguém fica sem
 * resposta"). Regras puras: em que conversa o cliente passou do tempo da direção esperando uma pessoa da equipe dentro
 * da janela do relatório, e o texto por corretor. A leitura do banco fica em `waiting-report.ts`.
 */
import { addBusinessMilliseconds } from "@/shared/time/business-hours";

import { isHumanReply, needsReply, type CustomerWaitingMessage } from "./domain";
import { formatBusinessMinutes } from "./waiting-list-rules";

function time(value: Date | string) {
  return (value instanceof Date ? value : new Date(value)).getTime();
}

function normalize(text: string | null | undefined) {
  return (text ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * O cliente passou de `thresholdMinutes` úteis esperando uma pessoa em algum ciclo, e esse momento caiu em
 * [since, until)? Ciclo: da 1ª mensagem do cliente que pede resposta até a próxima resposta de uma pessoa (ou da IA
 * antes da atribuição). O relógio do corretor só corre depois da atribuição.
 */
export function waitedOverThreshold(input: {
  messages: readonly CustomerWaitingMessage[];
  assignedAt: Date | string | null;
  thresholdMinutes: number;
  since: Date;
  until: Date;
}): boolean {
  const ordered = [...input.messages].filter((message) => Number.isFinite(time(message.sentAt))).sort((a, b) => time(a.sentAt) - time(b.sentAt));
  const assignedAt = input.assignedAt ? time(input.assignedAt) : NaN;
  const since = input.since.getTime();
  const until = input.until.getTime();
  const crossed = (start: number, end: number) => {
    const clock = Number.isFinite(assignedAt) ? Math.max(start, assignedAt) : start;
    const at = addBusinessMilliseconds(new Date(clock), input.thresholdMinutes * 60_000).getTime();
    return at >= since && at < until && at < end;
  };
  const earlierTexts = new Set<string>();
  let cycleStart: number | null = null;
  for (const message of ordered) {
    const at = time(message.sentAt);
    const aiBeforeAssignment = message.direction === "outbound" && (!Number.isFinite(assignedAt) || at < assignedAt);
    if (isHumanReply(message) || aiBeforeAssignment) {
      if (cycleStart !== null && crossed(cycleStart, at)) return true;
      cycleStart = null;
      continue;
    }
    if (message.direction !== "incoming") continue;
    const worthy = needsReply(message, earlierTexts);
    const text = normalize(message.body);
    if (text) earlierTexts.add(text);
    if (worthy && cycleStart === null) cycleStart = at;
  }
  return cycleStart !== null && crossed(cycleStart, until);
}

export type WaitedBrokerLine = { name: string; count: number };

/** Junta por corretor (mais clientes primeiro, depois o nome). */
export function groupWaitedByBroker(rows: readonly { brokerName: string | null }[]): WaitedBrokerLine[] {
  const byName = new Map<string, number>();
  for (const row of rows) {
    const name = row.brokerName?.trim() || "Sem nome";
    byName.set(name, (byName.get(name) ?? 0) + 1);
  }
  return [...byName.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "pt-BR"));
}

/**
 * "⏳ Clientes que esperaram mais de 2 h: 5 (Ana 3 · Bruno 2)". Sem ninguém: "…: nenhum". Com `maxLength`, os
 * corretores que não cabem viram "+N".
 */
export function buildWaitedLine(lines: readonly WaitedBrokerLine[], thresholdMinutes: number, maxLength?: number): string {
  const head = `⏳ Clientes que esperaram mais de ${formatBusinessMinutes(thresholdMinutes)}`;
  const total = lines.reduce((sum, line) => sum + line.count, 0);
  if (!total) return `${head}: nenhum`;
  const parts = lines.map((line) => `${line.name} ${line.count}`);
  const render = (shown: string[], hidden: number) => `${head}: ${total} (${[...shown, ...(hidden ? [`+${hidden}`] : [])].join(" · ")})`;
  if (!maxLength) return render(parts, 0);
  for (let shown = parts.length; shown >= 0; shown -= 1) {
    const text = render(parts.slice(0, shown), parts.length - shown);
    if (text.length <= maxLength || shown === 0) return text;
  }
  return render([], parts.length);
}

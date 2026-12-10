/**
 * Cobertura do pós-contato (10/12/2026, plano 2026-12-10, seção 5): de cada lead distribuído no período, se a
 * confirmação de contato ou de fechamento chegou, se o cliente respondeu e, se não saiu, por quê. Puro, sem I/O.
 */

export type CoverageSurvey = {
  ruleKey: string | null;
  status: string;
  skipReason: string | null;
  lastReplyAt: Date | null;
  createdAt: Date;
};

export type CoverageLead = {
  leadId: string;
  name: string;
  brokerName: string | null;
  assignedAt: Date;
  status: string;
  surveys: CoverageSurvey[];
};

export type CoverageState = "answered" | "no_reply" | "awaiting_reply" | "sending" | "waiting" | "skipped" | "closed_before" | "missing";

export const COVERAGE_STATE_LABELS: Record<CoverageState, string> = {
  answered: "Respondeu",
  no_reply: "Não respondeu",
  awaiting_reply: "Aguardando resposta",
  sending: "Saindo agora",
  waiting: "Ainda no prazo",
  skipped: "Não saiu",
  closed_before: "Vendido ou perdido antes",
  missing: "Sem confirmação",
};

export type PostSaleCoverage = {
  distributed: number;
  /** Receberam a confirmação de contato ou de fechamento. */
  reached: number;
  answered: number;
  noReply: number;
  awaitingReply: number;
  /** Ainda não saiu, mas está no prazo (aceito há menos de 36 h) ou saindo agora. */
  waiting: number;
  /** Não saiu, com o motivo (número sem modelo, opt-out, número inválido...). */
  skipped: number;
  skippedReasons: Array<{ reason: string; count: number }>;
  closedBefore: number;
  /** Aceitos há mais de 36 h, abertos, sem nenhuma tentativa: falha da régua. */
  missing: number;
  /** Leads ainda sem pós-contato (sem confirmação ou não saiu), mais antigos primeiro. */
  pending: Array<{ leadId: string; name: string; brokerName: string | null; assignedAt: string; state: CoverageState; reason: string | null }>;
};

const SENT = new Set(["sent", "answering", "completed", "no_reply", "opted_out"]);
const FAILED = new Set(["skipped", "failed"]);
const WATCH_AFTER_MS = 36 * 3_600_000;
const CONFIRMATION_RULES = new Set(["R1", "C2"]);

export function coverageState(lead: CoverageLead, now: Date): { state: CoverageState; reason: string | null } {
  const surveys = lead.surveys.filter((survey) => survey.ruleKey && CONFIRMATION_RULES.has(survey.ruleKey) && survey.createdAt >= lead.assignedAt);
  const sent = surveys.filter((survey) => SENT.has(survey.status));
  if (sent.length) {
    if (sent.some((survey) => survey.lastReplyAt)) return { state: "answered", reason: null };
    if (sent.some((survey) => survey.status === "no_reply")) return { state: "no_reply", reason: null };
    return { state: "awaiting_reply", reason: null };
  }
  if (surveys.some((survey) => survey.status === "queued")) return { state: "sending", reason: null };
  const failed = surveys.filter((survey) => FAILED.has(survey.status)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  if (failed) return { state: "skipped", reason: failed.skipReason?.trim() || "não saiu" };
  if (lead.status === "converted" || lead.status === "lost") return { state: "closed_before", reason: null };
  if (now.getTime() - lead.assignedAt.getTime() < WATCH_AFTER_MS) return { state: "waiting", reason: null };
  return { state: "missing", reason: null };
}

export function summarizePostSaleCoverage(leads: readonly CoverageLead[], now: Date): PostSaleCoverage {
  const coverage: PostSaleCoverage = { distributed: leads.length, reached: 0, answered: 0, noReply: 0, awaitingReply: 0, waiting: 0, skipped: 0, skippedReasons: [], closedBefore: 0, missing: 0, pending: [] };
  const reasons = new Map<string, number>();
  for (const lead of leads) {
    const { state, reason } = coverageState(lead, now);
    if (state === "answered" || state === "no_reply" || state === "awaiting_reply") coverage.reached += 1;
    if (state === "answered") coverage.answered += 1;
    if (state === "no_reply") coverage.noReply += 1;
    if (state === "awaiting_reply") coverage.awaitingReply += 1;
    if (state === "waiting" || state === "sending") coverage.waiting += 1;
    if (state === "closed_before") coverage.closedBefore += 1;
    if (state === "missing") coverage.missing += 1;
    if (state === "skipped") {
      coverage.skipped += 1;
      reasons.set(reason!, (reasons.get(reason!) ?? 0) + 1);
    }
    if (state === "missing" || state === "skipped") {
      coverage.pending.push({ leadId: lead.leadId, name: lead.name, brokerName: lead.brokerName, assignedAt: lead.assignedAt.toISOString(), state, reason });
    }
  }
  coverage.skippedReasons = [...reasons.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);
  coverage.pending.sort((a, b) => a.assignedAt.localeCompare(b.assignedAt));
  return coverage;
}

/** "62% dos distribuídos receberam" (sem divisão por zero). */
export function coveragePercent(part: number, total: number) {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

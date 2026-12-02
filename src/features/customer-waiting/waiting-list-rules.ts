/**
 * Visão "Esperando resposta" de /leads (27/11/2026, plano "Ninguém fica sem resposta"): regras puras da lista, sem
 * I/O, para servidor e tela. Degrau pelo tempo de espera em minutos úteis (os tempos da empresa em
 * `response-guard-settings.ts`), rótulo curto, ordem e o "Confere com o cliente em X".
 */
import { customerWaitingPolicyFrom, type CustomerWaitingPolicy } from "./domain";
import type { ResponseGuardSettings } from "./response-guard-settings";

/** 0: ainda dentro do prazo do corretor; 1: passou do aviso ao corretor; 2: equipe; 3: direção. */
export type WaitingStep = 0 | 1 | 2 | 3;

/** Etapas em que a redistribuição sozinha não acontece (só avisa): documentação e análise da operadora. */
export const NO_AUTO_REDISTRIBUTE_STATUSES = ["documentation_pending", "under_analysis"] as const;

/** Um dia útil tem 10 h (8h às 18h). */
const BUSINESS_DAY_MINUTES = 10 * 60;

export type WaitingSummary = {
  /** Espera em minutos úteis desde a 1ª mensagem sem resposta (ou da atribuição, se veio depois). */
  waitingMinutes: number;
  unansweredCount: number;
  /** A fala do cliente que melhor resume a espera, já curta. */
  customerQuote: string | null;
  clockStartedAt: string;
  /** Última mensagem do cliente: mais velha que o alcance do vigia (guard-reach.ts), ele não age mais. */
  lastCustomerMessageAt?: string;
  urgent: boolean;
};

/** Os tempos da empresa no formato da regra pura de espera (aviso ao corretor, equipe e direção). */
export function waitingPolicyFromSettings(settings: ResponseGuardSettings): CustomerWaitingPolicy {
  return customerWaitingPolicyFrom(settings);
}

export function waitingStep(minutes: number, settings: ResponseGuardSettings): WaitingStep {
  if (minutes >= settings.directorMinutes) return 3;
  if (minutes >= settings.teamMinutes) return 2;
  if (minutes >= settings.brokerMinutes) return 1;
  return 0;
}

/** "15 min", "1 h", "1 h 30 min", "2 dias úteis". */
export function formatBusinessMinutes(minutes: number): string {
  const value = Math.max(0, Math.floor(minutes));
  if (value < 60) return `${Math.max(1, value)} min`;
  if (value < BUSINESS_DAY_MINUTES) {
    const hours = Math.floor(value / 60);
    const rest = value % 60;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
  }
  const days = Math.floor(value / BUSINESS_DAY_MINUTES);
  return days === 1 ? "1 dia útil" : `${days} dias úteis`;
}

/** Selo do degrau: "Mais de 15 min", "Mais de 45 min", "Mais de 2 h". Abaixo do 1º degrau, "Aguardando". */
export function waitingStepLabel(step: WaitingStep, settings: ResponseGuardSettings): string {
  if (step === 0) return "Aguardando";
  const minutes = step === 1 ? settings.brokerMinutes : step === 2 ? settings.teamMinutes : settings.directorMinutes;
  return `Mais de ${formatBusinessMinutes(minutes)}`;
}

export function waitingStepTone(step: WaitingStep): "neutral" | "warning" | "danger" {
  if (step === 3) return "danger";
  if (step === 2) return "warning";
  return "neutral";
}

/**
 * "Confere com o cliente em 1 h 20 min" (02/12/2026: o lead só sai do corretor se o cliente confirmar) quando o
 * vigia está ligado com "Redistribuir sozinho" e a etapa permite.
 * null quando não vai redistribuir ou o prazo já passou (o vigia cuida no próximo ciclo).
 */
export function redistributeHint(input: { waitingMinutes: number; status: string }, settings: ResponseGuardSettings): string | null {
  if (!settings.enabled || !settings.autoRedistribute) return null;
  if ((NO_AUTO_REDISTRIBUTE_STATUSES as readonly string[]).includes(input.status)) return null;
  const left = settings.redistributeMinutes - input.waitingMinutes;
  if (left <= 0) return null;
  return `Confere com o cliente em ${formatBusinessMinutes(left)}`;
}

/** Fala curta do cliente para a linha (até 70 caracteres, com reticências). */
export function shortQuote(text: string | null | undefined, max = 70): string | null {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return null;
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/** Quem espera há mais tempo primeiro; empate: mais mensagens sem resposta, depois quem começou a esperar antes. */
export function sortWaitingRows<T extends { waiting: WaitingSummary }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) =>
    b.waiting.waitingMinutes - a.waiting.waitingMinutes
    || b.waiting.unansweredCount - a.waiting.unansweredCount
    || a.waiting.clockStartedAt.localeCompare(b.waiting.clockStartedAt));
}

/** Escopo do contador e da lista para o corretor: só os leads dele. Os outros papéis passam pelo escopo de /leads. */
export function brokerOwnsWaiting(role: string, userId: string, brokerId: string) {
  return role !== "broker" || brokerId === userId;
}

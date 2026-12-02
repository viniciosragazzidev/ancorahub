/**
 * Área "Sem resposta" de Leads (30/11/2026): clientes esperando o corretor, quem voltou a chamar depois de distribuído,
 * quem disse ao pós-venda que não foi atendido e quem o vigia redistribuiu. Regras puras, sem I/O: período, análise das
 * mensagens de um lead no período, mediana, degraus, junção por corretor e a lista de casos. A leitura fica em
 * `attention.ts`; a tela em `src/app/(dashboard)/leads/sem-resposta/`.
 */
import { businessMillisecondsBetween } from "@/shared/time/business-hours";

import { isHumanReply, needsReply, type CustomerWaitingMessage } from "./domain";
import { outsideGuardReach } from "./guard-reach";
import type { ResponseGuardSettings } from "./response-guard-settings";
import { formatBusinessMinutes } from "./waiting-list-rules";
import { waitedOverThreshold } from "./waiting-report-rules";

/* ---------- Período ---------- */

export type AttentionPeriodKey = "hoje" | "7d" | "30d" | "custom";

export const ATTENTION_PERIOD_LABELS: Record<AttentionPeriodKey, string> = {
  hoje: "Hoje",
  "7d": "7 dias",
  "30d": "30 dias",
  custom: "Personalizado",
};

/** Teto do personalizado: um mês de mensagens. */
export const ATTENTION_CUSTOM_MAX_DAYS = 31;

export type AttentionPeriod = {
  key: AttentionPeriodKey;
  since: Date;
  until: Date;
  /** "de" e "até" (AAAA-MM-DD) do personalizado, para o formulário. */
  from: string;
  to: string;
  /** Personalizado inválido: o motivo; a tela cai em 7 dias. */
  error: string | null;
};

const DAY_MS = 86_400_000;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-11-30": o dia em São Paulo. */
export function saoPauloDateKey(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** Meia-noite de São Paulo (UTC-3, sem horário de verão desde 2019). */
export function saoPauloDayStart(key: string) {
  return new Date(`${key}T00:00:00-03:00`);
}

function shiftKey(key: string, days: number) {
  return saoPauloDateKey(new Date(saoPauloDayStart(key).getTime() + days * DAY_MS + 12 * 3_600_000));
}

/** `?periodo=hoje|7d|30d|custom&de=AAAA-MM-DD&ate=AAAA-MM-DD`. Sem nada, 7 dias. */
export function resolveAttentionPeriod(params: { periodo?: string | null; de?: string | null; ate?: string | null }, now: Date): AttentionPeriod {
  const today = saoPauloDateKey(now);
  const days = (key: AttentionPeriodKey, error: string | null = null): AttentionPeriod => {
    const back = key === "hoje" ? 0 : key === "30d" ? 29 : 6;
    const from = shiftKey(today, -back);
    return { key, since: saoPauloDayStart(from), until: now, from, to: today, error };
  };
  const key = params.periodo;
  if (key === "hoje" || key === "30d" || key === "7d") return days(key);
  if (key !== "custom") return days("7d");
  const from = params.de?.trim() ?? "";
  const to = params.ate?.trim() || today;
  if (!DATE_KEY.test(from) || !DATE_KEY.test(to) || Number.isNaN(saoPauloDayStart(from).getTime()) || Number.isNaN(saoPauloDayStart(to).getTime())) {
    return days("7d", "Escolha as duas datas do período.");
  }
  if (from > to) return days("7d", "A data inicial vem depois da final.");
  if (to > today) return days("7d", "O período não pode terminar depois de hoje.");
  const span = Math.round((saoPauloDayStart(to).getTime() - saoPauloDayStart(from).getTime()) / DAY_MS) + 1;
  if (span > ATTENTION_CUSTOM_MAX_DAYS) return days("7d", `O período vai até ${ATTENTION_CUSTOM_MAX_DAYS} dias.`);
  const end = new Date(saoPauloDayStart(shiftKey(to, 1)).getTime());
  return { key: "custom", since: saoPauloDayStart(from), until: end.getTime() > now.getTime() ? now : end, from, to, error: null };
}

/* ---------- Mensagens de um lead no período ---------- */

/** Mesmo corte do aviso "Cliente voltou a chamar" (client-returned-core.ts): 24 h depois da distribuição. */
export const RETURNED_AFTER_HOURS = 24;

export type LeadPeriodAnalysis = {
  /** 1ª mensagem do cliente no período, 24 h ou mais depois de distribuído, que pedia resposta. */
  returnedAt: string | null;
  /** Minutos úteis até a 1ª resposta de uma pessoa, por espera que começou no período e foi respondida. */
  replyMinutes: number[];
  /** Passou do tempo da direção esperando (mesma regra da linha do relatório diário). */
  waitedOver: boolean;
  /** Maior espera do período em minutos úteis (a aberta conta até o fim do período). */
  worstMinutes: number;
};

function time(value: Date | string) {
  return (value instanceof Date ? value : new Date(value)).getTime();
}

/** O menor dos instantes válidos; NaN sem nenhum. */
function earliest(...values: (Date | string | null | undefined)[]) {
  const valid = values.filter((value): value is Date | string => Boolean(value)).map(time).filter(Number.isFinite);
  return valid.length ? Math.min(...valid) : NaN;
}

/**
 * Reentrada pelo anúncio ou formulário (30/11): o lead já tinha sido distribuído e chegou de novo pela integração.
 * Conta sempre, mesmo antes de 24 h e mesmo com o lead hoje sem corretor. A 1ª reentrada do período, depois da
 * 1ª distribuição; null sem nenhuma.
 */
export function firstReentryAt(input: { reentries: readonly (Date | string)[]; firstAssignedAt: Date | string | null | undefined; since: Date; until: Date }): string | null {
  const first = earliest(input.firstAssignedAt);
  if (!Number.isFinite(first)) return null;
  const hits = input.reentries.map(time).filter((at) => Number.isFinite(at) && at > first && at >= input.since.getTime() && at < input.until.getTime());
  return hits.length ? new Date(Math.min(...hits)).toISOString() : null;
}

/** "Voltou a chamar" do lead: o que veio antes, mensagem 24 h depois da 1ª distribuição ou reentrada. */
export function returnedAtOf(byMessage: string | null, byReentry: string | null) {
  if (!byMessage) return byReentry;
  if (!byReentry) return byMessage;
  return time(byMessage) <= time(byReentry) ? byMessage : byReentry;
}

function normalize(text: string | null | undefined) {
  return (text ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

function businessMinutes(start: number, end: number) {
  if (end <= start) return 0;
  return Math.floor(businessMillisecondsBetween(new Date(start), new Date(end)) / 60_000);
}

/**
 * Ciclos de espera do corretor: da 1ª mensagem do cliente que pede resposta até a próxima resposta de uma pessoa. O
 * relógio começa na atribuição se ela veio depois; antes da atribuição a IA responde e o ciclo não é do corretor.
 */
export function analyzeLeadPeriod(input: {
  messages: readonly CustomerWaitingMessage[];
  assignedAt: Date | string | null;
  /**
   * 1ª distribuição do lead (30/11). "Voltou a chamar" conta daqui, não da atribuição de agora: a redistribuição
   * (vigia, reentrada pelo anúncio) zera `assigned_at` e escondia quem voltou. Sem ela, vale `assignedAt`.
   */
  firstAssignedAt?: Date | string | null;
  since: Date;
  until: Date;
  thresholdMinutes: number;
  returnedAfterHours?: number;
}): LeadPeriodAnalysis {
  const ordered = [...input.messages].filter((message) => Number.isFinite(time(message.sentAt))).sort((a, b) => time(a.sentAt) - time(b.sentAt));
  const assignedAt = input.assignedAt ? time(input.assignedAt) : NaN;
  const firstAssigned = earliest(input.firstAssignedAt, input.assignedAt);
  const since = input.since.getTime();
  const until = input.until.getTime();
  const returnedMs = (input.returnedAfterHours ?? RETURNED_AFTER_HOURS) * 3_600_000;
  const replyMinutes: number[] = [];
  let worst = 0;
  let returnedAt: string | null = null;
  const earlierTexts = new Set<string>();
  let cycleStart: number | null = null;
  // Última mensagem antes da atual (qualquer direção): "voltou" só depois de 24 h de conversa parada (02/12/2026).
  let previousAt = -Infinity;

  const closeCycle = (end: number, answered: boolean) => {
    if (cycleStart === null || !Number.isFinite(assignedAt)) return;
    const clock = Math.max(cycleStart, assignedAt);
    const stop = Math.min(end, until);
    if (stop > since && stop > clock) worst = Math.max(worst, businessMinutes(clock, stop));
    if (answered && clock >= since && clock < until && end > clock) replyMinutes.push(businessMinutes(clock, end));
  };

  // 02/12/2026: a última mensagem da empresa foi de uma pessoa da equipe? Então o cliente está respondendo, não voltou.
  let lastCompanyWasPerson = false;
  for (const message of ordered) {
    const at = time(message.sentAt);
    if (at >= until) break;
    if (message.direction !== "incoming") lastCompanyWasPerson = isHumanReply(message);
    const idleBefore = at - previousAt >= returnedMs;
    // A conversa no WhatsApp do próprio corretor fica fora: conta a conversa no número da empresa.
    if (message.viaCompanyNumber !== false) previousAt = at;
    const aiBeforeAssignment = message.direction === "outbound" && (!Number.isFinite(assignedAt) || at < assignedAt);
    if (isHumanReply(message) || aiBeforeAssignment) {
      if (cycleStart !== null) closeCycle(at, !aiBeforeAssignment);
      cycleStart = null;
      continue;
    }
    if (message.direction !== "incoming") continue;
    const worthy = needsReply(message, earlierTexts);
    const text = normalize(message.body);
    if (text) earlierTexts.add(text);
    if (!worthy) continue;
    if (cycleStart === null) cycleStart = at;
    // 02/12/2026: "Voltou a chamar" é o cliente procurando a empresa de novo no número de qualificação; responder o
    // corretor (no WhatsApp dele ou pelo número da empresa, mesmo dias depois) não conta, nem mensagem no meio de uma
    // conversa em andamento (precisa de 24 h de conversa parada).
    const viaCompany = message.viaCompanyNumber !== false;
    if (!returnedAt && viaCompany && !lastCompanyWasPerson && idleBefore && at >= since && Number.isFinite(firstAssigned) && at - firstAssigned >= returnedMs) returnedAt = new Date(at).toISOString();
  }
  if (cycleStart !== null) closeCycle(until, false);

  const waitedOver = waitedOverThreshold({ messages: ordered, assignedAt: input.assignedAt, thresholdMinutes: input.thresholdMinutes, since: input.since, until: input.until });
  return { returnedAt, replyMinutes, waitedOver, worstMinutes: worst };
}

/** Mediana arredondada para baixo; null sem nenhum valor. */
export function medianMinutes(values: readonly number[]): number | null {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : Math.floor((sorted[middle - 1]! + sorted[middle]!) / 2);
}

/* ---------- Degraus ---------- */

/** 0 no prazo, 1 corretor avisado, 2 equipe, 3 direção, 4 passou do tempo de redistribuir. */
export type AttentionStep = 0 | 1 | 2 | 3 | 4;

export function attentionStep(minutes: number, settings: ResponseGuardSettings): AttentionStep {
  if (minutes >= settings.redistributeMinutes) return 4;
  if (minutes >= settings.directorMinutes) return 3;
  if (minutes >= settings.teamMinutes) return 2;
  if (minutes >= settings.brokerMinutes) return 1;
  return 0;
}

function stepMinutes(step: AttentionStep, settings: ResponseGuardSettings) {
  return [settings.brokerMinutes, settings.brokerMinutes, settings.teamMinutes, settings.directorMinutes, settings.redistributeMinutes][step];
}

/** "Até 15 min", "Mais de 45 min", "Mais de 4 h". */
export function attentionStepLabel(step: AttentionStep, settings: ResponseGuardSettings) {
  const minutes = formatBusinessMinutes(stepMinutes(step, settings));
  return step === 0 ? `Até ${minutes}` : `Mais de ${minutes}`;
}

/** O que o vigia já fez naquele degrau. */
export function attentionStepHint(step: AttentionStep, settings: ResponseGuardSettings) {
  if (step === 0) return "No prazo";
  if (step === 1) return "Corretor avisado";
  if (step === 2) return "Equipe avisada";
  if (step === 3) return "Direção avisada";
  return settings.enabled && settings.autoRedistribute ? "Vai para a fila" : "Redistribuição desligada";
}

/** Status só com texto: vermelho a partir da direção, âmbar na equipe, neutro antes. */
export function attentionStepTone(step: AttentionStep): "neutral" | "warning" | "danger" {
  if (step >= 3) return "danger";
  return step === 2 ? "warning" : "neutral";
}

export type StepBucket = { step: AttentionStep; label: string; hint: string; count: number };

export function bucketWaiting(minutes: readonly number[], settings: ResponseGuardSettings): StepBucket[] {
  const counts = [0, 0, 0, 0, 0];
  for (const value of minutes) counts[attentionStep(value, settings)] += 1;
  return ([0, 1, 2, 3, 4] as const).map((step) => ({ step, label: attentionStepLabel(step, settings), hint: attentionStepHint(step, settings), count: counts[step]! }));
}

/** A espera passou do alcance do vigia: ele não avisa nem redistribui mais. */
export const GUARD_OUT_OF_REACH_HINT = "O vigia não pega mais. Redistribua ou assuma.";

/**
 * Dica do degrau na linha: quando redistribui, ou que vai no próximo ciclo. Com a última mensagem do cliente mais
 * velha que o alcance do vigia (guard-reach.ts), diz que ninguém vai agir sozinho (30/11).
 */
export function attentionRedistributeHint(input: { waitingMinutes: number; status: string; lastCustomerMessageAt?: string | null }, settings: ResponseGuardSettings, now: Date = new Date()) {
  if (outsideGuardReach(input.lastCustomerMessageAt, now)) return GUARD_OUT_OF_REACH_HINT;
  if (!settings.enabled || !settings.autoRedistribute) return null;
  if (input.status === "documentation_pending" || input.status === "under_analysis") return "Não redistribui nesta etapa";
  const left = settings.redistributeMinutes - input.waitingMinutes;
  return left > 0 ? `Confere com o cliente em ${formatBusinessMinutes(left)}` : "Confere com o cliente no próximo ciclo";
}

/* ---------- Perguntar ao cliente ---------- */

/** Mesma janela da R0 (post-sale-audit/r0-rules.ts, R0_DEFAULTS.maxCustomerMessageAgeHours): o Meta só deixa texto livre até aí. */
export const ASK_CLIENT_WINDOW_HOURS = 23;

/**
 * Dá para a IA perguntar ao cliente agora se o corretor falou com ele (30/11)? Prévia do que o servidor confere de
 * novo na hora (decideManualR0Start): tem corretor, não fechou, sem pergunta aberta, o cliente escreveu num número da
 * empresa (não no WhatsApp do corretor) e, no número oficial do Meta, há menos de 23 h.
 */
export function canAskClientNow(input: {
  brokerId: string | null;
  status: string;
  openAsk: boolean;
  lastInbound: { at: string | null; meta: boolean; waha: boolean; own: boolean } | null;
  now: Date;
}) {
  if (!input.brokerId || ["converted", "lost"].includes(input.status) || input.openAsk) return false;
  const last = input.lastInbound;
  if (!last?.at || last.own) return false;
  if (last.meta) return input.now.getTime() - time(last.at) <= ASK_CLIENT_WINDOW_HOURS * 3_600_000;
  return last.waha;
}

export type AskSkipGroup = "window" | "no_broker" | "already" | "number" | "opted_out" | "closed" | "scope" | "failed";

const ASK_SKIP_TEXT: Record<AskSkipGroup, [string, string]> = {
  window: ["janela do Meta fechada", "janela do Meta fechada"],
  no_broker: ["sem corretor", "sem corretor"],
  already: ["já tinha pergunta aberta", "já tinham pergunta aberta"],
  number: ["escreveu num número que a pergunta não usa", "escreveram num número que a pergunta não usa"],
  opted_out: ["pediu para não receber", "pediram para não receber"],
  closed: ["já vendido ou perdido", "já vendidos ou perdidos"],
  scope: ["fora do seu escopo", "fora do seu escopo"],
  failed: ["falhou ao enviar", "falharam ao enviar"],
};

/** O motivo da R0 (`ManualR0Result.skip`) agrupado para o resumo do "Perguntar a todos". */
export function askSkipGroup(skip: string | undefined): AskSkipGroup {
  switch (skip) {
    case "window_closed": return "window";
    case "no_broker": return "no_broker";
    case "active_survey":
    case "already_started": return "already";
    case "source_unavailable":
    case "no_customer_message": return "number";
    case "opted_out": return "opted_out";
    case "closed": return "closed";
    case "out_of_scope": return "scope";
    default: return "failed";
  }
}

/** "Perguntamos a 4. 2 ficaram de fora: 1 janela do Meta fechada, 1 sem corretor." */
export function summarizeAskResults(results: readonly { started: boolean; skip?: string }[]) {
  const asked = results.filter((item) => item.started).length;
  const skipped: Partial<Record<AskSkipGroup, number>> = {};
  for (const item of results) if (!item.started) { const group = askSkipGroup(item.skip); skipped[group] = (skipped[group] ?? 0) + 1; }
  const out = results.length - asked;
  const head = asked ? `Perguntamos a ${asked}.` : "Ninguém foi perguntado.";
  if (!out) return { asked, skipped, message: head };
  const parts = (Object.entries(skipped) as [AskSkipGroup, number][]).map(([group, count]) => `${count} ${ASK_SKIP_TEXT[group][count === 1 ? 0 : 1]}`);
  return { asked, skipped, message: `${head} ${out} ${out === 1 ? "ficou" : "ficaram"} de fora: ${parts.join(", ")}.` };
}

/* ---------- Por corretor ---------- */

export type AttentionBrokerRow = {
  brokerId: string;
  name: string;
  team: string | null;
  waitingNow: number;
  overThreshold: number;
  redistributed: number;
  notAttended: number;
  returned: number;
  unreadNotices: number;
  /** Maior espera, agora ou no período, em minutos úteis. */
  worstMinutes: number;
};

type BrokerRef = { brokerId: string | null; brokerName: string | null; team?: string | null };

/**
 * Junta tudo por corretor. Ordem: quem tem mais clientes esperando agora; depois mais esperas acima do tempo da direção,
 * redistribuídos e "não fui atendido"; depois a pior espera; por fim o nome.
 */
export function aggregateByBroker(input: {
  waiting: readonly (BrokerRef & { waitingMinutes: number })[];
  period: readonly (BrokerRef & { waitedOver: boolean; returned: boolean; worstMinutes: number })[];
  redistributed: readonly BrokerRef[];
  notAttended: readonly BrokerRef[];
  unread: readonly { brokerId: string; count: number }[];
}): AttentionBrokerRow[] {
  const rows = new Map<string, AttentionBrokerRow>();
  const rowOf = (ref: BrokerRef) => {
    if (!ref.brokerId) return null;
    let row = rows.get(ref.brokerId);
    if (!row) {
      row = { brokerId: ref.brokerId, name: ref.brokerName?.trim() || "Sem nome", team: ref.team ?? null, waitingNow: 0, overThreshold: 0, redistributed: 0, notAttended: 0, returned: 0, unreadNotices: 0, worstMinutes: 0 };
      rows.set(ref.brokerId, row);
    }
    if (!row.team && ref.team) row.team = ref.team;
    if (row.name === "Sem nome" && ref.brokerName?.trim()) row.name = ref.brokerName.trim();
    return row;
  };
  for (const item of input.waiting) {
    const row = rowOf(item);
    if (!row) continue;
    row.waitingNow += 1;
    row.worstMinutes = Math.max(row.worstMinutes, item.waitingMinutes);
  }
  for (const item of input.period) {
    if (!item.waitedOver && !item.returned) continue;
    const row = rowOf(item);
    if (!row) continue;
    if (item.waitedOver) row.overThreshold += 1;
    if (item.returned) row.returned += 1;
    row.worstMinutes = Math.max(row.worstMinutes, item.worstMinutes);
  }
  for (const item of input.redistributed) {
    const row = rowOf(item);
    if (row) row.redistributed += 1;
  }
  for (const item of input.notAttended) {
    const row = rowOf(item);
    if (row) row.notAttended += 1;
  }
  for (const item of input.unread) {
    const row = rows.get(item.brokerId);
    if (row) row.unreadNotices += item.count;
  }
  return [...rows.values()].sort((a, b) =>
    b.waitingNow - a.waitingNow
    || (b.overThreshold + b.redistributed + b.notAttended) - (a.overThreshold + a.redistributed + a.notAttended)
    || b.worstMinutes - a.worstMinutes
    || a.name.localeCompare(b.name, "pt-BR"));
}

/* ---------- Casos ---------- */

export type AttentionReason = "waiting" | "returned" | "not_attended" | "redistributed";

/** Ordem do motivo principal da linha. */
export const ATTENTION_REASONS: readonly AttentionReason[] = ["waiting", "returned", "not_attended", "redistributed"];

export const ATTENTION_REASON_LABELS: Record<AttentionReason, string> = {
  waiting: "Esperando resposta",
  returned: "Voltou a chamar",
  not_attended: "Disse que não foi atendido",
  redistributed: "Redistribuído",
};

/** Rótulo curto do filtro de motivo. */
export const ATTENTION_REASON_FILTERS: Record<AttentionReason, string> = {
  waiting: "Esperando",
  returned: "Voltaram a chamar",
  not_attended: "Não foram atendidos",
  redistributed: "Redistribuídos",
};

export type AttentionNotice = { stage: string; at: string };

export type AttentionCase = {
  leadId: string;
  leadName: string;
  phone: string;
  status: string;
  brokerId: string | null;
  brokerName: string | null;
  /** "Equipe de X", ou "Antes: Fulano" no redistribuído. */
  brokerSub: string | null;
  /** Quem responde pelo caso: o corretor de antes no redistribuído, senão o de agora. */
  accountableBrokerId: string | null;
  reasons: AttentionReason[];
  /** Quando começou o motivo principal (espera, mensagem, resposta ao pós-venda, redistribuição). */
  at: string;
  waitingMinutes: number | null;
  unansweredCount: number | null;
  /** Espera que levou à redistribuição. */
  redistributedAfterMinutes: number | null;
  notice: AttentionNotice | null;
  /** Último aviso do vigia ao corretor deste lead: lido? null sem aviso ao corretor. */
  brokerReadAt: string | null | undefined;
  quote: string | null;
  /** Última mensagem do cliente da espera (para dizer quando o vigia não pega mais). */
  lastCustomerMessageAt?: string | null;
  /** Quando o corretor foi avisado no WhatsApp pelo vigia (30/11). */
  whatsappNoticeAt?: string | null;
  /** Quando a IA perguntou ao cliente se o corretor falou com ele (vigia, equipe ou automática). */
  clientAskedAt?: string | null;
  /** Dá para perguntar ao cliente agora: tem corretor e a janela do número em que ele escreveu está aberta. */
  askable?: boolean;
};

type CaseInput = Omit<AttentionCase, "reasons" | "at"> & { reason: AttentionReason; at: string };

/** Um lead, uma linha: os motivos se juntam e o principal segue `ATTENTION_REASONS`. Esperando primeiro, por espera. */
export function mergeCases(items: readonly CaseInput[]): AttentionCase[] {
  const byLead = new Map<string, AttentionCase & { ats: Partial<Record<AttentionReason, string>> }>();
  for (const item of items) {
    const { reason, at, ...rest } = item;
    const found = byLead.get(item.leadId);
    if (!found) {
      byLead.set(item.leadId, { ...rest, reasons: [reason], at, ats: { [reason]: at } });
      continue;
    }
    if (!found.reasons.includes(reason)) found.reasons.push(reason);
    found.ats[reason] = at;
    for (const key of Object.keys(rest) as (keyof typeof rest)[]) {
      if ((found[key] === null || found[key] === undefined) && rest[key] !== null && rest[key] !== undefined) (found as Record<string, unknown>)[key] = rest[key];
    }
  }
  const rank = (reason: AttentionReason) => ATTENTION_REASONS.indexOf(reason);
  return [...byLead.values()].map(({ ats, ...row }) => {
    const reasons = [...row.reasons].sort((a, b) => rank(a) - rank(b));
    return { ...row, reasons, at: ats[reasons[0]!] ?? row.at };
  }).sort((a, b) => {
    const aw = a.reasons[0] === "waiting" ? 0 : 1;
    const bw = b.reasons[0] === "waiting" ? 0 : 1;
    if (aw !== bw) return aw - bw;
    if (aw === 0) return (b.waitingMinutes ?? 0) - (a.waitingMinutes ?? 0);
    return b.at.localeCompare(a.at);
  });
}

export function countByReason(cases: readonly AttentionCase[]): Record<AttentionReason | "all", number> {
  const counts = { all: cases.length, waiting: 0, returned: 0, not_attended: 0, redistributed: 0 };
  for (const item of cases) for (const reason of item.reasons) counts[reason] += 1;
  return counts;
}

/* ---------- Textos de hora ---------- */

const clock = (date: Date) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(date);
const dayMonth = (date: Date) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(date);

/** "Hoje, 09:20", "Ontem, 16:40", "28/11, 10:15". */
export function formatWhen(iso: string, now: Date) {
  const date = new Date(iso);
  const key = saoPauloDateKey(date);
  const today = saoPauloDateKey(now);
  if (key === today) return `Hoje, ${clock(date)}`;
  if (key === shiftKey(today, -1)) return `Ontem, ${clock(date)}`;
  return `${dayMonth(date)}, ${clock(date)}`;
}

/** "às 14:02" hoje, "em 28/11 às 14:02" antes. */
export function formatAt(iso: string, now: Date) {
  const date = new Date(iso);
  return saoPauloDateKey(date) === saoPauloDateKey(now) ? `às ${clock(date)}` : `em ${dayMonth(date)} às ${clock(date)}`;
}

const NOTICE_NAMES: Record<string, string> = {
  acknowledge: "1º aviso",
  second_charge: "2º aviso",
  director: "Direção",
  reassign: "Redistribuição",
};

/** "2º aviso às 12:10", "Direção às 13:05". */
export function noticeLabel(notice: AttentionNotice | null, now: Date) {
  if (!notice) return "Sem aviso";
  return `${NOTICE_NAMES[notice.stage] ?? "Aviso"} ${formatAt(notice.at, now)}`;
}

/** "Lido às 12:31", "Não lido pelo corretor"; vazio sem aviso ao corretor. */
export function noticeReadLabel(readAt: string | null | undefined, now: Date) {
  if (readAt === undefined) return "";
  if (readAt === null) return "Não lido pelo corretor";
  return `Lido ${formatAt(readAt, now)}`;
}

/** "Avisado no WhatsApp às 12:10"; vazio sem aviso no WhatsApp. */
export function whatsappNoticeLabel(at: string | null | undefined, now: Date) {
  return at ? `Avisado no WhatsApp ${formatAt(at, now)}` : "";
}

/** "Perguntamos ao cliente às 12:40"; vazio sem pergunta. */
export function clientAskedLabel(at: string | null | undefined, now: Date) {
  return at ? `Perguntamos ao cliente ${formatAt(at, now)}` : "";
}

/** Iniciais do nome para o avatar. */
export function initialsOf(name: string | null | undefined) {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "·";
  return `${parts[0]!.charAt(0)}${parts.length > 1 ? parts[parts.length - 1]!.charAt(0) : ""}`.toUpperCase();
}

/** "Mais de 4 h · 5 h 10 min": degrau e tempo, para a pior espera. */
export function worstLabel(minutes: number, settings: ResponseGuardSettings) {
  return `${attentionStepLabel(attentionStep(minutes, settings), settings)} · ${formatBusinessMinutes(minutes)}`;
}

/* ---------- Quem abre ---------- */

/** Diretor, gestor (menos marketing e financeiro) e supervisor; o corretor fica com a visão "Esperando resposta". */
export function canOpenAttention(context: { role: string; jobTitle?: string | null }) {
  if (!["director", "manager", "supervisor"].includes(context.role)) return false;
  return !(context.role === "manager" && ["marketing", "finance"].includes(context.jobTitle ?? ""));
}

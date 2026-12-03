import { evidenceProves, normalizeEvidenceText } from "@/features/conversation-intelligence/sale-detection-core";

/**
 * Fechamento e convertidos (02/12/2026, pedido da Keila): quem está de fato em Documentação pendente ou Em análise
 * e quem virou Convertido no período, com o trecho da conversa que comprova. O palpite da IA sobre o estágio não conta.
 */

export const CLOSING_REPORT_STAGES = ["documentation_pending", "under_analysis"] as const;
export type ClosingReportStage = (typeof CLOSING_REPORT_STAGES)[number] | "converted";
export type ClosingReportSituation = "closing" | "converted";

export const CLOSING_STAGE_LABELS: Record<ClosingReportStage, string> = {
  documentation_pending: "Documentação pendente",
  under_analysis: "Em análise",
  converted: "Convertido",
};

// ─── Período ─────────────────────────────────────────────────────────

export const CLOSING_PERIODS = ["hoje", "7dias", "mes", "mes-passado", "datas"] as const;
export type ClosingPeriod = (typeof CLOSING_PERIODS)[number];
export const CLOSING_PERIOD_LABELS: Record<ClosingPeriod, string> = {
  hoje: "Hoje",
  "7dias": "7 dias",
  mes: "Este mês",
  "mes-passado": "Mês passado",
  datas: "Escolher datas",
};

const SP_OFFSET = "-03:00";
const DAY_MS = 24 * 60 * 60 * 1000;

function spDay(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function spMidnight(day: string) {
  return new Date(`${day}T00:00:00${SP_OFFSET}`);
}

/** Dia de São Paulo somado de n dias (meio-dia evita qualquer borda de fuso). */
function addDays(day: string, n: number) {
  return spDay(new Date(spMidnight(day).getTime() + n * DAY_MS + 12 * 60 * 60 * 1000));
}

function isDay(value: string | null | undefined): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00${SP_OFFSET}`).getTime()));
}

export type ResolvedClosingPeriod = {
  period: ClosingPeriod;
  /** Início, incluso. */
  from: Date;
  /** Fim, excluso. */
  to: Date;
  /** Dias de São Paulo, para os campos de data. */
  fromDay: string;
  toDay: string;
  label: string;
};

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

function dayLabel(day: string) {
  const [, month, date] = day.split("-");
  return `${date}/${month}`;
}

/** Período da tela e do PDF, sempre no fuso de São Paulo. Datas inválidas voltam para "Este mês". */
export function resolveClosingPeriod(input: { period?: string | null; de?: string | null; ate?: string | null }, now = new Date()): ResolvedClosingPeriod {
  const today = spDay(now);
  const [year, month] = today.split("-").map(Number) as [number, number];
  const monthStart = `${year}-${String(month).padStart(2, "0")}-01`;
  const period = (CLOSING_PERIODS as readonly string[]).includes(input.period ?? "") ? (input.period as ClosingPeriod) : "mes";
  const tomorrow = spMidnight(addDays(today, 1));

  if (period === "hoje") return { period, from: spMidnight(today), to: tomorrow, fromDay: today, toDay: today, label: `Hoje, ${dayLabel(today)}` };
  if (period === "7dias") {
    const fromDay = addDays(today, -6);
    return { period, from: spMidnight(fromDay), to: tomorrow, fromDay, toDay: today, label: `Últimos 7 dias, ${dayLabel(fromDay)} a ${dayLabel(today)}` };
  }
  if (period === "mes-passado") {
    const prevYear = month === 1 ? year - 1 : year;
    const prevMonth = month === 1 ? 12 : month - 1;
    const fromDay = `${prevYear}-${String(prevMonth).padStart(2, "0")}-01`;
    const lastDay = addDays(monthStart, -1);
    return { period, from: spMidnight(fromDay), to: spMidnight(monthStart), fromDay, toDay: lastDay, label: `${MONTHS[prevMonth - 1]} de ${prevYear}` };
  }
  if (period === "datas" && isDay(input.de) && isDay(input.ate)) {
    const [fromDay, toDay] = input.de! <= input.ate! ? [input.de!, input.ate!] : [input.ate!, input.de!];
    const to = spMidnight(addDays(toDay, 1));
    return { period, from: spMidnight(fromDay), to, fromDay, toDay, label: `${dayLabel(fromDay)} a ${dayLabel(toDay)}` };
  }
  return { period: "mes", from: spMidnight(monthStart), to: tomorrow, fromDay: monthStart, toDay: today, label: `${MONTHS[month - 1]} de ${year}` };
}

// ─── Trecho que comprova ─────────────────────────────────────────────

export type ProofMessage = { sender: "customer" | "broker"; text: string; at: Date };
/** "cited": trecho que a IA usou para mudar a etapa, sem palavra de prova reconhecida. */
export type ProofKind = "payment" | "transmission" | "interview" | "signature" | "documents" | "cited";
/** source "marking": o trecho que a IA citou quando mudou a etapa; "conversation": achado na conversa. */
export type ClosingProof = { quote: string; sender: "customer" | "broker"; at: Date; kind: ProofKind; source?: "conversation" | "marking"; reason?: string | null };
/** Quem pôs o lead na etapa: pela IA, à mão por alguém da equipe, pelo sistema, ou antes do histórico (by null). */
export type ClosingMarking = { by: "ai" | "person" | "system" | null; name: string | null; at: Date | null; hasConversation: boolean };

const DOC_WORDS = String.raw`(documento|documentos|documentacao|rg|cnh|cpf|comprovante de residencia|comprovante de endereco|carteirinha|certidao|contrato social|cartao cnpj|declaracao de saude)`;
/** Cliente entregou: "segue o RG", "te mandei os documentos", "enviei a CNH". */
const CUSTOMER_DOCS = new RegExp(String.raw`\b(segue|seguem|enviei|mandei|te mandei|te enviei|anexei|ta ai|estao ai|aqui esta|aqui estao|aqui os|aqui o)\b.*\b${DOC_WORDS}\b`);
/** Corretor confirmou: "recebi os documentos", "documentação completa", "proposta preenchida". */
const BROKER_DOCS = new RegExp(String.raw`\b(recebi (os|o|a|seus|suas|sua|seu) ${DOC_WORDS}|documentacao (completa|ok|recebida|certa)|documentos (recebidos|ok|completos|certos)|proposta (preenchida|pronta|cadastrada|enviada para assinatura))\b`);
/** Assinatura feita, por qualquer um: "assinei", "contrato assinado", "proposta assinada". */
const SIGNATURE_DONE = /\b(assinei|ja assinei|assinamos|contrato assinado|proposta assinada|assinatura (feita|concluida|ok)|assinou a proposta|assinou o contrato)\b/;
const NOT_DONE = /\b(vou|vai|vamos|amanha|depois|ainda nao|falta|faltam|quando|assim que|me manda|me mande|me envia|me envie|pode mandar|pode enviar|precisa)\b/;
/** Arquivo de documento enviado pelo cliente: "[documento: rg-frente.pdf]". */
const DOC_FILE = new RegExp(String.raw`^\[(documento|imagem|arquivo)[^\]]*\b${DOC_WORDS}\b[^\]]*\]`);

/** O que a mensagem prova para o fechamento: além do que prova venda, documentos entregues e assinatura. */
export function closingProofKind(text: string, sender: "customer" | "broker"): ProofKind | null {
  const sale = evidenceProves(text, sender);
  if (sale) return sale;
  const normalized = normalizeEvidenceText(text);
  if (!normalized || text.includes("?")) return null;
  const trimmed = text.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (sender === "customer" && DOC_FILE.test(trimmed)) return "documents";
  if (NOT_DONE.test(normalized)) return null;
  if (SIGNATURE_DONE.test(normalized)) return "signature";
  if (sender === "customer" && CUSTOMER_DOCS.test(normalized)) return "documents";
  if (sender === "broker" && BROKER_DOCS.test(normalized)) return "documents";
  return null;
}

const CONVERTED_PRIORITY: ProofKind[] = ["payment", "transmission", "interview", "signature"];
/** Fechamento se prova com proposta, assinatura, entrevista e documentos; "paguei" de quem ainda está aqui fica por último (03/12). */
const CLOSING_PRIORITY: ProofKind[] = ["transmission", "signature", "interview", "documents", "payment"];

/**
 * A frase mais forte e mais recente da conversa. Convertido aceita só pagamento, proposta transmitida, entrevista
 * ou assinatura feita; fechamento aceita também documentos entregues. `until` corta mensagens depois da conversão.
 */
export function pickClosingProof(messages: readonly ProofMessage[], situation: ClosingReportSituation, until?: Date | null): ClosingProof | null {
  const priority = situation === "converted" ? CONVERTED_PRIORITY : CLOSING_PRIORITY;
  const limit = until ? until.getTime() + DAY_MS : Number.POSITIVE_INFINITY;
  let best: ClosingProof | null = null;
  for (const message of messages) {
    if (message.at.getTime() > limit) continue;
    const kind = closingProofKind(message.text, message.sender);
    if (!kind || !priority.includes(kind)) continue;
    const candidate: ClosingProof = { quote: cleanQuote(message.text), sender: message.sender, at: message.at, kind };
    if (!best) { best = candidate; continue; }
    const rank = priority.indexOf(kind) - priority.indexOf(best.kind);
    if (rank < 0 || (rank === 0 && message.at.getTime() > best.at.getTime())) best = candidate;
  }
  return best;
}

/**
 * Trecho que a IA citou ao mudar a etapa ("Cliente: paguei a adesão"). Fica com o mais forte; se nenhum tiver palavra
 * de prova, o primeiro, porque foi com ele que a IA decidiu.
 */
export function pickMarkingProof(evidence: readonly string[], at: Date, situation: ClosingReportSituation, reason?: string | null): ClosingProof | null {
  const priority = situation === "converted" ? CONVERTED_PRIORITY : CLOSING_PRIORITY;
  let best: ClosingProof | null = null;
  for (const raw of evidence) {
    const match = /^\s*(cliente|corretor|corretora)\s*:\s*/i.exec(raw);
    const sender: ClosingProof["sender"] = match && match[1]!.toLowerCase() !== "cliente" ? "broker" : "customer";
    const text = (match ? raw.slice(match[0].length) : raw).trim();
    if (!text) continue;
    const found = closingProofKind(text, sender);
    const kind: ProofKind = found && priority.includes(found) ? found : "cited";
    const candidate: ClosingProof = { quote: cleanQuote(text), sender, at, kind, source: "marking", reason: reason?.trim() || null };
    if (!best || (kind !== "cited" && (best.kind === "cited" || priority.indexOf(kind) < priority.indexOf(best.kind)))) best = candidate;
  }
  return best;
}

/** Entre o trecho da marcação e o da conversa, o de prova mais forte; empate fica com o da marcação. */
export function chooseClosingProof(marking: ClosingProof | null, conversation: ClosingProof | null, situation: ClosingReportSituation): ClosingProof | null {
  if (!marking) return conversation;
  if (!conversation) return marking;
  if (marking.kind === "cited") return conversation;
  const priority = situation === "converted" ? CONVERTED_PRIORITY : CLOSING_PRIORITY;
  return priority.indexOf(conversation.kind) < priority.indexOf(marking.kind) ? conversation : marking;
}

const SHORT_DATE = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "America/Sao_Paulo" });
const shortDate = (value: Date) => SHORT_DATE.format(value);

/** A linha de prova do relatório: o trecho, ou como o lead chegou à etapa quando a conversa não tem frase que comprove. */
export function closingProofLine(row: Pick<ClosingReportRow, "proof" | "marking" | "since" | "situation" | "stage">): { text: string; quote: boolean } {
  const proof = row.proof;
  if (proof) {
    const who = PROOF_SENDER_LABELS[proof.sender];
    const when = proof.source === "marking" ? `citado pela IA ao marcar em ${shortDate(proof.at)}` : shortDate(proof.at);
    // Trecho sem palavra de prova: o motivo da IA explica por que ele bastou.
    const why = proof.kind === "cited" && proof.reason ? ` Motivo da IA: ${proof.reason}` : "";
    return { text: `${who}, ${when}: "${proof.quote}".${why}`, quote: true };
  }
  const marking = row.marking;
  const stageWord = CLOSING_STAGE_LABELS[row.stage];
  const noChat = marking && !marking.hasConversation ? " Sem conversa de WhatsApp no CRM." : " A conversa não tem frase de pagamento, proposta ou documentos.";
  if (!marking || !marking.by) {
    const since = row.since ?? marking?.at ?? null;
    return { text: `Entrou em ${stageWord}${since ? ` em ${shortDate(since)}` : ""}, antes do histórico de etapas do CRM.${noChat}`, quote: false };
  }
  const when = marking.at ? ` em ${shortDate(marking.at)}` : "";
  if (marking.by === "person") return { text: `Marcado à mão por ${marking.name ?? "alguém da equipe"}${when}.${noChat}`, quote: false };
  if (marking.by === "ai") return { text: `Marcado pela IA${when}, antes de ela guardar o trecho usado.${noChat}`, quote: false };
  return { text: `Voltou para ${stageWord} pelo sistema${when}.${noChat}`, quote: false };
}

function cleanQuote(text: string) {
  const single = text.replace(/\s+/g, " ").trim();
  return single.length > 220 ? `${single.slice(0, 217).trimEnd()}...` : single;
}

/** "Em análise → Documentação pendente · IA" a partir do texto da mudança de etapa; null se o texto não traz a seta. */
export function stageChangeLabel(detail: string | null | undefined) {
  if (!detail) return null;
  const match = /([^:\n.(]+?)\s*→\s*([^.(\n]+)/.exec(detail);
  if (!match) return null;
  const by = /^Status alterado automaticamente pela IA/.test(detail) ? " · IA"
    : /^Reavalia/.test(detail) ? " · reavaliação"
    : /^Cliente sem resposta/.test(detail) ? " · chat parado"
    : /^(Lead devolvido|Mudança da IA desfeita)/.test(detail) ? " · desfeito"
    : "";
  const from = match[1]!.trim().replace(/^.*\b(de|status alterado)\s+/i, "");
  return `${from} → ${match[2]!.trim()}${by}`;
}

export const PROOF_SENDER_LABELS: Record<ClosingProof["sender"], string> = { customer: "Cliente", broker: "Corretor" };

// ─── Resumo ──────────────────────────────────────────────────────────

export type ClosingReportRow = {
  id: string;
  name: string;
  phone: string | null;
  type: string | null;
  situation: ClosingReportSituation;
  stage: ClosingReportStage;
  brokerId: string | null;
  brokerName: string | null;
  branchName: string | null;
  planName: string | null;
  lives: number | null;
  monthlyValue: number | null;
  /** Fechamento: quando entrou na etapa. Convertido: quando virou Convertido. */
  since: Date | null;
  proposalNumber: string | null;
  /** Convertido sem a venda registrada (a IA detectou, falta o corretor completar). */
  registrationPending: boolean;
  summary: string | null;
  proof: ClosingProof | null;
  /** Como chegou à etapa; mostrado quando não há trecho. */
  marking?: ClosingMarking | null;
};

export type ClosingReportSummary = {
  closingCount: number;
  closingValue: number;
  convertedCount: number;
  convertedValue: number;
  convertedLives: number;
  /** Saíram do fechamento no período e quantas dessas viraram venda. */
  leftClosing: number;
  closedFromClosing: number;
};

export function summarizeClosingReport(rows: readonly ClosingReportRow[], exits: { left: number; closed: number }): ClosingReportSummary {
  const closing = rows.filter((row) => row.situation === "closing");
  const converted = rows.filter((row) => row.situation === "converted");
  const sum = (list: readonly ClosingReportRow[]) => list.reduce((total, row) => total + (row.monthlyValue ?? 0), 0);
  return {
    closingCount: closing.length,
    closingValue: sum(closing),
    convertedCount: converted.length,
    convertedValue: sum(converted),
    convertedLives: converted.reduce((total, row) => total + (row.lives ?? 0), 0),
    leftClosing: exits.left,
    closedFromClosing: exits.closed,
  };
}

export function exitRateLabel(summary: Pick<ClosingReportSummary, "leftClosing" | "closedFromClosing">) {
  return summary.leftClosing ? `${Math.round((summary.closedFromClosing / summary.leftClosing) * 100)}%` : "Sem saídas";
}

/** Ordem da tabela e do PDF: fechamento primeiro (mais antigo na etapa no topo), depois convertidos (mais recente no topo). */
export function sortClosingReportRows(rows: readonly ClosingReportRow[]) {
  return [...rows].sort((left, right) => {
    if (left.situation !== right.situation) return left.situation === "closing" ? -1 : 1;
    const a = left.since?.getTime() ?? 0;
    const b = right.since?.getTime() ?? 0;
    return left.situation === "closing" ? a - b : b - a;
  });
}

export function formatBrl(value: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(value);
}

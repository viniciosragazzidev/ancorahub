/**
 * Adiantamento por e-mail (04/12/2026): leitura do texto livre que o supervisor ou a Adm manda para
 * adiantamentos@ e escolha dos anexos. Funções puras, sem banco e sem IA: o que der para ler por regra
 * sai daqui; o que não der vira "Precisa revisar" com o motivo, nunca descarte.
 */

import { matchProductionBroker, matchProductionByCode, type ProductionBroker } from "@/features/erp/production-import";
import { findLinhasDigitaveis } from "@/features/payment-proof-validator/boleto";

export type EmailRange = { type: "total" } | { type: "first" } | { type: "installments"; from: number; to: number };

export type EmailRequestText = {
  /** Códigos ligados à palavra corretor(a), na ordem em que aparecem. */
  brokerCodes: string[];
  /** Outros números de 2 a 5 dígitos que podem ser o código (sem os do supervisor). */
  looseCodes: string[];
  /** Nome escrito depois de corretor(a), em maiúsculas ou não. */
  brokerName: string | null;
  range: EmailRange | null;
};

const BROKER_WORD = /\bcorretor(?:a)?\b\s*[:\-–]?\s*/gi;
const SUPERVISOR_WORD = /\b(?:supervisor(?:a)?|gerente|adm)\b/i;

function fold(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Texto citado e assinatura do encaminhamento ficam: o pedido do corretor costuma estar ali. Só tiramos HTML. */
export function htmlToText(html: string) {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

/** Números soltos que podem ser código: sem dinheiro, data, hora, CPF, telefone ou parte de número maior. */
function standaloneCodes(text: string) {
  const out: { code: string; index: number }[] = [];
  // "GPS:10577" vale (08/12/2026); "12:44" não, porque o ":" vem depois de número.
  const pattern = /(?<![\d.,/\-R$])(?<!\d\s?:\s?)(\d{2,5})(?![\d.,/:\-]\d|\d|\s?%)/g;
  for (const match of text.matchAll(pattern)) {
    const before = text.slice(Math.max(0, (match.index ?? 0) - 4), match.index ?? 0);
    if (/R\$\s*$/i.test(before)) continue;
    out.push({ code: match[1]!, index: match.index ?? 0 });
  }
  return out;
}

const STOP_NAME = /\b(?:SUPERVISOR|SUPERVISORA|GERENTE|ADM|CLIENTE|PROPOSTA|OPERADORA|CODIGO|COD|CÓDIGO|TOTAL|PARCELA|ANTECIPAR|ADIANTAMENTO|SULAMERICA|SULAMÉRICA|BRADESCO|HAPVIDA|PORTO|AMIL|UNIMED)\b/i;

function nameAfter(text: string, start: number) {
  const tail = text.slice(start, start + 80).split(/[\n,;()]/)[0] ?? "";
  const words: string[] = [];
  for (const word of tail.trim().split(/\s+/)) {
    // "Corretor: corretor Jonas Andrade" (08/12/2026): a palavra repetida não é parte do nome.
    if (!words.length && /^corretor(?:a)?:?$/i.test(word)) continue;
    if (!/^[A-Za-zÀ-ÿ'.]+$/.test(word) || STOP_NAME.test(word)) break;
    if (/^(?:de|da|do|dos|das|e)$/i.test(word) && !words.length) break;
    words.push(word);
    if (words.length >= 5) break;
  }
  while (words.length && /^(?:de|da|do|dos|das|e)$/i.test(words[words.length - 1]!)) words.pop();
  return words.length ? words.join(" ") : null;
}

/** Faixa de parcelas pedida: "total", "1ª parcela", "parcelas 1 a 3", "1ª e 2ª". */
export function parseRange(text: string): EmailRange | null {
  const folded = fold(text).toLowerCase();
  const span = /parcelas?\s*(?:da\s*)?(\d{1,2})\s*(?:a{1}|ate|-|à)\s*(?:a\s*)?(\d{1,2})/.exec(folded) ?? /(\d{1,2})\s*[ªaº]?\s*(?:a|ate|-)\s*(\d{1,2})\s*[ªaº]?\s*parcelas?/.exec(folded);
  if (span) {
    const from = Number(span[1]);
    const to = Number(span[2]);
    if (from >= 1 && to >= from && to <= 24) return from === 1 && to === 1 ? { type: "first" } : { type: "installments", from, to };
  }
  const pair = /(\d{1,2})\s*[ªaº]\s*e\s*(?:a\s*)?(\d{1,2})\s*[ªaº]\s*parcelas?/.exec(folded);
  if (pair) {
    const from = Number(pair[1]);
    const to = Number(pair[2]);
    if (from >= 1 && to === from + 1) return { type: "installments", from, to };
  }
  // "total" solto não basta: "valor total" aparece em todo boleto encaminhado.
  if (/\b(?:antecip\w*|adiant\w*)\s+(?:(?:de|da)\s+comissao\s+)?total\b|\btotal\s+(?:da\s+)?comissao\b|\btodas\s+as\s+parcelas\b/.test(folded)) return { type: "total" };
  if (/\b(?:1\s*[ªaº]|primeira)\s*parcela\b/.test(folded)) return { type: "first" };
  return null;
}

export function parseEmailRequest(subject: string, body: string): EmailRequestText {
  const text = `${subject}\n${body}`;
  const brokerCodes: string[] = [];
  let brokerName: string | null = null;
  const claimed = new Set<number>();
  for (const match of text.matchAll(BROKER_WORD)) {
    const start = (match.index ?? 0) + match[0].length;
    brokerName ??= nameAfter(text, start);
    // O código vem logo depois do nome, até a próxima menção ao supervisor.
    const window = text.slice(start, start + 90);
    const stop = window.search(SUPERVISOR_WORD);
    const scope = stop >= 0 ? window.slice(0, stop) : window;
    const found = standaloneCodes(scope)[0];
    if (found) {
      brokerCodes.push(found.code);
      claimed.add(start + found.index);
    }
  }
  // Os números ditos junto do supervisor não são do corretor.
  const supervisorZones: [number, number][] = [];
  for (const match of text.matchAll(new RegExp(SUPERVISOR_WORD.source, "gi"))) supervisorZones.push([match.index ?? 0, (match.index ?? 0) + 90]);
  const looseCodes = standaloneCodes(text)
    .filter((item) => !claimed.has(item.index) && !supervisorZones.some(([from, to]) => item.index >= from && item.index <= to))
    .map((item) => item.code)
    .filter((code, index, list) => list.indexOf(code) === index && !brokerCodes.includes(code));
  return { brokerCodes: [...new Set(brokerCodes)], looseCodes, brokerName, range: parseRange(text) };
}

/**
 * Corretor pelo código (os ligados a "corretor" primeiro), depois pelo nome escrito, e por último pelo único número
 * solto que bate com um corretor. Mesmas regras de casamento da produção importada (código no perfil, código ligado,
 * número no nome).
 */
export function findBroker(read: EmailRequestText, brokers: readonly ProductionBroker[], savedCodes: ReadonlyMap<string, string>): { brokerId: string | null; code: string | null } {
  for (const code of read.brokerCodes) {
    const id = matchProductionByCode(code, brokers, savedCodes);
    if (id) return { brokerId: id, code };
  }
  if (read.brokerName) {
    const byName = matchProductionBroker({ code: "", name: read.brokerName }, brokers, savedCodes);
    if (byName.brokerId) return { brokerId: byName.brokerId, code: read.brokerCodes[0] ?? null };
  }
  const loose = [...new Set(read.looseCodes.map((code) => matchProductionByCode(code, brokers, savedCodes)).filter(Boolean))];
  if (loose.length === 1) return { brokerId: loose[0]!, code: read.looseCodes.find((code) => matchProductionByCode(code, brokers, savedCodes) === loose[0]) ?? null };
  return { brokerId: null, code: read.brokerCodes[0] ?? read.looseCodes[0] ?? null };
}

export type AttachmentKind = "proposta" | "comprovante" | "boleto";

/** Tipo do anexo pelo nome; null quando o nome não diz. */
export function kindFromName(name: string): AttachmentKind | null {
  const folded = fold(name).toLowerCase();
  if (/comprovante|compr\b|pagto|pagamento|recibo|transferencia|\bpix\b/.test(folded)) return "comprovante";
  if (/boleto|fatura|\bbol\b/.test(folded)) return "boleto";
  if (/proposta|contrato|adesao|ficha/.test(folded)) return "proposta";
  return null;
}

/** Tipo do anexo pelo texto lido: comprovante fala em pagamento efetuado; boleto tem linha digitável e vencimento. */
export function kindFromText(text: string): AttachmentKind | null {
  const folded = fold(text).toLowerCase();
  if (!folded.replace(/\s/g, "")) return null;
  const proof = /comprovante|pagamento (?:efetuado|realizado|agendado)|autenticacao|transacao (?:efetuada|realizada)|\bpix\b.*(?:realizado|enviado)|valor pago|data do pagamento/.test(folded);
  const boleto = findLinhasDigitaveis(text).length > 0 && /vencimento|beneficiario|cedente|pagavel/.test(folded);
  const proposal = /proposta|titular|beneficiario titular|declaracao de saude|dependente|carencia/.test(folded);
  if (proof && !/proposta de adesao/.test(folded)) return "comprovante";
  if (boleto && !proposal) return "boleto";
  if (proposal) return "proposta";
  if (boleto) return "boleto";
  return null;
}

export type ReadAttachment = { index: number; name: string; text: string; pages: number };

/**
 * Proposta, comprovante e boleto entre os anexos. Primeiro o nome, depois o texto; o que sobrar sem tipo vai
 * para o que falta, a proposta (o maior documento) por último.
 */
export function pickDocuments(files: readonly ReadAttachment[]): Partial<Record<AttachmentKind, number>> {
  const chosen: Partial<Record<AttachmentKind, number>> = {};
  const used = new Set<number>();
  const take = (kind: AttachmentKind | null, file: ReadAttachment) => {
    if (!kind || chosen[kind] !== undefined || used.has(file.index)) return;
    chosen[kind] = file.index;
    used.add(file.index);
  };
  for (const file of files) take(kindFromName(file.name), file);
  for (const file of files) take(kindFromText(file.text), file);
  const rest = files.filter((file) => !used.has(file.index)).sort((a, b) => b.pages - a.pages);
  for (const kind of ["proposta", "comprovante", "boleto"] as const) {
    const next = rest.find((file) => !used.has(file.index));
    if (next && chosen[kind] === undefined) take(kind, next);
  }
  return chosen;
}

/** "Fulana <fulana@x.com>" → e-mail em minúsculas. */
export function emailOf(header: string | null | undefined) {
  const match = /<([^>]+)>/.exec(header ?? "") ?? /([^\s,;]+@[^\s,;]+)/.exec(header ?? "");
  return match ? match[1]!.trim().toLowerCase() : null;
}

export type ReplyDecision =
  | { type: "approved"; paymentDueDate: string | null; clientName: string; brokerName: string }
  | { type: "refused" | "returned"; reason: string; clientName: string; brokerName: string };

function brDate(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

/** Texto da resposta no mesmo e-mail, quando o financeiro (ou quem autoriza) decide. */
export function replyBody(decision: ReplyDecision) {
  const who = `${decision.clientName || "o cliente"} (corretor ${decision.brokerName})`;
  if (decision.type === "approved") {
    const due = decision.paymentDueDate ? ` Previsão de pagamento: ${brDate(decision.paymentDueDate)}.` : "";
    return `Olá,\n\nO adiantamento de ${who} foi aprovado pelo financeiro.${due}\n\nMensagem automática do AncoraHub.`;
  }
  const verb = decision.type === "refused" ? "foi recusado" : "voltou para ajuste";
  return `Olá,\n\nO adiantamento de ${who} ${verb}.\nMotivo: ${decision.reason.trim()}\n\nMensagem automática do AncoraHub.`;
}

/**
 * Achar pelo remetente (08/12/2026): sem corretor pelo código ou pelo nome, quem mandou o e-mail é o dono do pedido
 * se for corretor ou supervisor ativo da empresa. O corretor vem antes, caso o mesmo e-mail esteja nos dois.
 */
export function brokerFromSender<T extends { id: string; email: string | null; role: string }>(from: string | null, people: readonly T[]): T | null {
  const email = from?.trim().toLowerCase();
  if (!email) return null;
  const same = people.filter((person) => person.email?.trim().toLowerCase() === email);
  return same.find((person) => person.role === "broker") ?? same.find((person) => person.role === "supervisor") ?? null;
}

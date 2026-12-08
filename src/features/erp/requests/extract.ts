import { toJSONSchema, z } from "zod";

import { runGateway } from "@/features/ai-gateway/gateway";
import { aiExtractPdfText } from "@/features/ai/vision";
import { isValidCnpj } from "@/features/companies/cnpj";
import { isValidCpf } from "@/features/leads/sale-details-core";
import { extractText, getDocumentProxy } from "unpdf";

import { emptyRequestData, type RequestData } from "./contracts";
import { pickProposalPages } from "./pages";

const MAX_TEXT_CHARS = 16_000;
const MIN_PDF_TEXT_CHARS = 40;

export class RequestReadError extends Error {
  /** O que deu para ler mesmo assim (08/12/2026): proposta em foto ilegível, comprovante lido. */
  partial: RequestData | null;
  constructor(message: string, partial: RequestData | null = null) {
    super(message);
    this.partial = partial;
    this.name = "RequestReadError";
  }
}

async function readPdfPages(bytes: Uint8Array): Promise<string[]> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: false });
  return Array.isArray(text) ? text : [text];
}

/** Texto do PDF por página; PDF escaneado vira uma página só, transcrita pela leitura de imagem. */
export async function readPdfText(bytes: Uint8Array): Promise<string[]> {
  const pages = await readPdfPages(bytes).catch(() => [] as string[]);
  if (pages.join("").replace(/\s/g, "").length >= MIN_PDF_TEXT_CHARS) return pages;
  try {
    const { text: scanned } = await aiExtractPdfText({
      pdf: bytes,
      instruction: "Transcreva literalmente todo o texto deste documento, sem resumir e sem corrigir. Mantenha números e datas como aparecem.",
      maxTokens: 6000,
    });
    if (scanned.replace(/\s/g, "").length >= MIN_PDF_TEXT_CHARS) return [scanned];
  } catch (error) {
    // Sem leitura de imagem configurada ou falha do provedor: cai no aviso abaixo, com a causa no log.
    console.error("[erp-requests] leitura de PDF em imagem falhou", error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 300) : "unknown");
  }
  throw new RequestReadError("O PDF parece ser uma foto sem texto.");
}

const PHONE = /(?<!\d)(?:\+?55\s?)?\(?([1-9]\d)\)?[\s.-]?(9\d{4})[\s.-]?(\d{4})(?!\d)/g;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const CPF = /(?<!\d)\d{3}[.\s]?\d{3}[.\s]?\d{3}[-\s]?\d{2}(?!\d)/g;
const CNPJ = /(?<!\d)\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/g;

/**
 * Dados pessoais saem do texto por regra, aqui no servidor, e nunca vão para o modelo (LGPD):
 * celulares, e-mails, CPFs e CNPJ.
 */
export function readContacts(text: string): Pick<RequestData, "phones" | "emails" | "cpfs" | "cnpj"> {
  const phones = [...new Set([...text.matchAll(PHONE)].map((match) => `${match[1]}${match[2]}${match[3]}`))].slice(0, 5);
  const emails = [...new Set((text.match(EMAIL) ?? []).map((email) => email.toLowerCase().replace(/\.$/, "")))].slice(0, 5);
  const cpfs = [...new Set((text.match(CPF) ?? []).map((value) => value.replace(/\D/g, "")).filter(isValidCpf))].slice(0, 60);
  const cnpj = (text.match(CNPJ) ?? []).map((value) => value.replace(/\D/g, "")).find((value) => isValidCnpj(value)) ?? null;
  return { phones, emails, cpfs, cnpj };
}

const aiSchema = z.object({
  holderName: z.string().nullable(),
  companyName: z.string().nullable(),
  planType: z.enum(["individual", "familiar", "pme", "empresarial"]).nullable(),
  carrierName: z.string().nullable(),
  planName: z.string().nullable(),
  monthlyValue: z.number().nullable(),
  coverageStartDate: z.string().nullable(),
  paidValue: z.number().nullable(),
  paidAt: z.string().nullable(),
  paymentMethod: z.string().nullable(),
  documentKind: z.enum(["proposta", "cotacao", "outro"]).nullable(),
  proposalNumber: z.string().nullable(),
  people: z.array(z.object({ name: z.string(), birthDate: z.string().nullable(), age: z.number().nullable(), holder: z.boolean() })).max(60),
});
type AiReading = z.infer<typeof aiSchema>;

const INSTRUCTION =
  "Você recebe o texto de uma proposta de plano de saúde e o texto do comprovante de pagamento, separados por marcadores. " +
  "Extraia: nome do titular (holderName); razão social quando for PME ou empresarial (companyName; no PME o cliente é a empresa e pode não haver pessoas listadas); tipo do plano (planType); " +
  "operadora (carrierName): a empresa do plano, no cabeçalho, no logotipo escrito, na razão social da operadora ou junto do 'Registro ANS' de 6 dígitos da operadora; " +
  "plano (planName): o nome do produto contratado; no quadro 'Dados do Produto Contratado' use o nome depois do número em 'Número e nome ANS' (ex.: '485413206 - Dental K25 Nac R PF' vira 'Dental K25 Nac R PF'), senão o 'Nome comercial' ou o 'Nome Técnico'; plano odontológico também é plano; " +
  "no tipo do plano, 'PF' ou pessoa física é individual (familiar quando há dependentes), 'PJ', PME ou CNPJ é pme, adesão ou coletivo empresarial é empresarial; " +
  "mensalidade total (monthlyValue, número); início da vigência (coverageStartDate, yyyy-mm-dd); " +
  "valor pago no comprovante (paidValue, número); data do pagamento (paidAt, yyyy-mm-dd); forma de pagamento (paymentMethod); " +
  "número da proposta (proposalNumber): o número da proposta ou do protocolo; na Porto Seguro é o 'Número e validade do estudo' (só o número, sem a data, ex.: 3560530); " +
  "tipo do documento (documentKind): com qualquer desses números = proposta, mesmo com título 'proposta comercial' ou 'indicativo de preços' e mesmo sem pessoas listadas; " +
  "só é cotacao quando não há número nenhum; senão outro; " +
  "e as pessoas do contrato (people), titular primeiro com holder=true, cada uma com nascimento (yyyy-mm-dd) ou idade. " +
  "Telefones, e-mails e CPFs aparecem mascarados: ignore. Não invente: use null quando não existir.";

function isoOrNull(value: string | null | undefined) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

export function ageFrom(birthDate: string, today: Date) {
  const [year, month, day] = birthDate.split("-").map(Number) as [number, number, number];
  let age = today.getFullYear() - year;
  if (today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day)) age -= 1;
  return age >= 0 && age <= 120 ? age : null;
}

/** Junta a leitura da IA com os contatos lidos por regra. Função pura, testada. */
export function mergeReading(ai: AiReading, contacts: Pick<RequestData, "phones" | "emails" | "cpfs" | "cnpj">, today = new Date()): RequestData {
  const base = emptyRequestData();
  const money = (value: number | null) => (value != null && Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : null);
  const people = ai.people
    .filter((person) => person.name.trim())
    .map((person, index) => {
      const birthDate = isoOrNull(person.birthDate);
      const age = birthDate ? ageFrom(birthDate, today) : person.age != null && person.age >= 0 && person.age <= 120 ? Math.round(person.age) : null;
      return { name: person.name.trim().slice(0, 160), birthDate, age, holder: index === 0 ? true : false };
    });
  const holderName = (ai.holderName?.trim() || people[0]?.name || "").slice(0, 160);
  return {
    ...base,
    holderName,
    companyName: ai.companyName?.trim().slice(0, 200) || null,
    planType: ai.planType ?? null,
    carrierName: ai.carrierName?.trim().slice(0, 160) || null,
    planName: ai.planName?.trim().slice(0, 200) || null,
    monthlyValue: money(ai.monthlyValue),
    coverageStartDate: isoOrNull(ai.coverageStartDate),
    paidValue: money(ai.paidValue),
    paidAt: isoOrNull(ai.paidAt),
    paymentMethod: ai.paymentMethod?.trim().slice(0, 60) || null,
    documentKind: ai.documentKind ?? null,
    proposalNumber: ai.proposalNumber?.trim().slice(0, 60) || null,
    people,
    ...contacts,
  };
}

export type ReadActor = { tenantId: string; userId: string };

/** Lê os dois PDFs e devolve os dados da solicitação. */
export async function readRequestDocuments(input: { proposal: Uint8Array; proof: Uint8Array }, actor: ReadActor): Promise<RequestData> {
  let proposalPages: string[] = [];
  let proposalUnreadable = false;
  try {
    proposalPages = await readPdfText(input.proposal);
  } catch (error) {
    if (!(error instanceof RequestReadError)) throw error;
    proposalUnreadable = true;
  }
  const proofText = (await readPdfText(input.proof).catch(() => [] as string[])).join("\n");
  // Proposta ilegível (foto): o comprovante ainda diz quem pagou, quanto e quando (08/12/2026).
  if (proposalUnreadable && proofText.replace(/\s/g, "").length < MIN_PDF_TEXT_CHARS) {
    throw new RequestReadError("Não consegui ler a proposta. O PDF parece ser uma foto sem texto.");
  }
  // Só as páginas com dado vão para a IA (proposta de 166 páginas: 15 páginas, 95% menos texto e custo).
  const proposalText = pickProposalPages(proposalPages, MAX_TEXT_CHARS).text;
  // Contatos saem por regra do documento inteiro, sem custo de IA.
  const fullText = `${proposalPages.join("\n")}\n${proofText}`;
  const contacts = readContacts(fullText);
  const result = await runGateway({
    profile: "json-structured",
    purpose: "erp_commission_request",
    tenantId: actor.tenantId,
    userId: actor.userId,
    maskPersonalData: true,
    temperature: 0,
    maxTokens: 2000,
    timeoutMs: 45_000,
    schema: aiSchema,
    messages: [
      { role: "system", content: `${INSTRUCTION}\nResponda só com um objeto JSON neste JSON Schema:\n${JSON.stringify(toJSONSchema(aiSchema))}` },
      { role: "user", content: `### PROPOSTA\n${proposalText.slice(0, MAX_TEXT_CHARS) || "(não foi possível ler a proposta; use só o comprovante e deixe null o que só a proposta diria)"}\n\n### COMPROVANTE\n${proofText.slice(0, 8000) || "(sem texto)"}` },
    ],
  });
  if (!result.ok) {
    console.error("[erp-requests] leitura falhou", result.reason);
    throw new RequestReadError("Não consegui ler os documentos agora.");
  }
  const data = mergeReading(result.value, contacts);
  if (proposalUnreadable) throw new RequestReadError("Não consegui ler a proposta. O PDF parece ser uma foto sem texto. O comprovante foi lido.", data);
  return data;
}

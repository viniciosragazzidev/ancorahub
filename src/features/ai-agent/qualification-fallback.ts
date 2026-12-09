import type { AiMemoryUpdate } from "./ai-response-schema";
import { applyImpliedQualificationFacts, COLLECTIBLE_FIELDS, readAgeList, type ConversationMemory, type MemoryField } from "./memory";

/**
 * The model is only an interpreter here. It cannot choose a stage or write
 * arbitrary JSON into the conversation memory. This allow-list keeps the
 * qualification engine authoritative while still handling natural language,
 * spelling mistakes and answers that contain more than one fact.
 */
const FIELD_ALIASES: Record<string, keyof ConversationMemory> = {
  nome: "customerName",
  nomecompleto: "customerName",
  firstname: "customerFirstName",
  primeironome: "customerFirstName",
  cidade: "city",
  municipio: "city",
  estado: "state",
  uf: "state",
  idade: "age",
  idades: "age",
  datadenascimento: "birthDate",
  nascimento: "birthDate",
  tipodeplano: "planType",
  plano: "planType",
  plan: "planType",
  numerodevidas: "numberOfLives",
  vidas: "numberOfLives",
  pessoas: "numberOfLives",
  quantidade: "numberOfLives",
  quantidadedepessoas: "numberOfLives",
  email: "email",
  emaildecontato: "email",
  cnpj: "companyHasCnpj",
  empresacomcnpj: "companyHasCnpj",
  intencao: "intent",
  interesse: "intent",
};

const NUMBER_WORDS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5,
  seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12,
  treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16,
  dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20,
};

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function canonicalField(field: string): keyof ConversationMemory | undefined {
  const key = normalize(field);
  return FIELD_ALIASES[key] ?? (COLLECTIBLE_FIELDS.some((candidate) => candidate.key === field) ? field as keyof ConversationMemory : undefined);
}

function canonicalValue(field: keyof ConversationMemory, raw: string): string | undefined {
  const value = raw.trim().replace(/\s+/g, " ");
  if (!value) return undefined;
  const normalized = normalize(value);

  if (field === "planType") {
    if (/^(?:individual|pf|pessoafisica|paramim|soeu)$/.test(normalized)) return "individual";
    if (/^(?:familiar|familia|familiaridade|parafamilia|paraminhafamilia)$/.test(normalized)) return "familiar";
    if (/^(?:empresarial|pme|pj|pessoajuridica|paraempresa|paraminhaempresa|coletivo)$/.test(normalized)) return "empresarial";
    return undefined;
  }

  if (field === "numberOfLives") {
    const parseToken = (token: string) => {
      const numeric = Number(token);
      if (Number.isInteger(numeric) && numeric > 0 && numeric < 100) return numeric;
      return NUMBER_WORDS[normalize(token)];
    };
    const composition = value
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .match(/\b(\d+|[a-z]+)\s+adultos?\s*(?:e|,|mais)\s*(\d+|[a-z]+)\s+criancas?\b/i);
    if (composition) {
      const total = (parseToken(composition[1]) ?? 0) + (parseToken(composition[2]) ?? 0);
      if (total > 0 && total < 100) return String(total);
    }
    const digits = value.match(/\b([1-9]\d?)\b/);
    if (digits) return digits[1];
    const word = NUMBER_WORDS[normalized]
      ?? NUMBER_WORDS[value.toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().split(/\s+/).find((part) => NUMBER_WORDS[part]) ?? ""];
    return word ? String(word) : undefined;
  }

  if (field === "age") {
    const ages = value.match(/\b(?:[1-9]|[1-9]\d|1[0-4]\d)\b/g);
    return ages?.length ? ages.join(", ") : undefined;
  }

  if (field === "email") {
    const email = value.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i)?.[0];
    return email?.toLowerCase();
  }

  if (field === "companyHasCnpj") {
    if (/^(?:sim|true|tenho|possuo|possui|tem)$/.test(normalized)) return "true";
    if (/^(?:nao|false|não)$/.test(normalized)) return "false";
    return undefined;
  }

  return value.slice(0, 200);
}

export type AppliedAiMemoryUpdate = {
  field: keyof ConversationMemory;
  value: string;
  confidence: 0 | 1;
};

/**
 * Decide when the model should interpret a turn in addition to the
 * deterministic extractor. Long answers and attachments deserve a fallback
 * pass even when one of the expected fields was recognized, because they can
 * contain facts for later stages as well.
 */
export function shouldUseQualificationFallback(input: {
  hasPendingQuestion: boolean;
  expectedWasAnswered: boolean;
  advancedToAnotherField: boolean;
  extractedFieldCount: number;
  messageLength: number;
  messageKind: string;
}) {
  if (!input.hasPendingQuestion) return false;
  const isComplexAnswer = input.messageLength >= 120 && input.extractedFieldCount < 2;
  const isAttachment = input.messageKind !== "text";
  return (!input.expectedWasAnswered && !input.advancedToAnotherField) || isComplexAnswer || isAttachment;
}

const normalizeForGrounding = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Whether a fact the model proposed is supported by what the customer wrote.
 * The model also sees the lead's registered type and the history, and must
 * not turn those into answers (e.g. "individual" from a lead registered as PF
 * when the customer only said "oi").
 */
/**
 * "decline", "objection", "sem interesse" (02/12/2026, caso Roberto Cavalcante): a leitura do intérprete sobre uma
 * recusa não é um dado do cliente. Guardada como "interesse", ela contava como resposta e o lead seguia para corretor.
 */
export function isRefusalIntent(value: string) {
  return /^(declin|objec|refus|recus|opt ?out|no ?interest|not ?interest|nao (tem )?interess|sem interess|desist)/.test(normalizeForGrounding(value).replace(/[_-]+/g, " "));
}

export function isGroundedInMessage(field: string, value: string, customerMessage: string) {
  const message = normalizeForGrounding(customerMessage);
  const normalizedValue = normalizeForGrounding(value);
  switch (field) {
    case "planType":
      if (normalizedValue === "individual") return /individual|\bpf\b|pessoa fisica|pa?ra mim|so eu|sozinh|eu mesm|apenas eu/.test(message);
      if (normalizedValue === "familiar") return /famil|esposa|marido|filh|dependente|mulher|\bmae\b|\bpai\b|\bpais\b/.test(message);
      return /empres|\bpme\b|\bpj\b|\bmei\b|cnpj|coletiv|funcionari|socio|pessoa juridica/.test(message);
    case "numberOfLives": {
      // An age is not a quantity: in "Para 12 , 42 anos" the 12 is an age.
      const saidAsPeople = new RegExp(`\\b${normalizedValue}\\s*(?:pessoas?|vidas?|beneficiari)`).test(message);
      if (readAgeList(customerMessage).includes(Number(normalizedValue)) && !saidAsPeople) return false;
      return /\d|\b(um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|so eu|sozinh|eu e)\b/.test(message);
    }
    case "age":
    case "averageAge":
      return /\d/.test(message);
    case "email":
      return message.includes("@") || message.includes(normalizedValue);
    case "city":
    case "customerName": {
      const firstToken = normalizedValue.split(/\s+/).find((token) => token.length >= 3);
      return Boolean(firstToken && message.includes(firstToken));
    }
    default:
      return true;
  }
}

export function applyAiMemoryUpdates(
  memory: ConversationMemory,
  updates: AiMemoryUpdate[] | undefined,
  sourceMessageId?: string,
  /** When given, a proposed fact must be supported by this message to be kept. */
  customerMessage?: string,
): { memory: ConversationMemory; applied: AppliedAiMemoryUpdate[] } {
  if (!updates?.length) return { memory, applied: [] };

  const next: ConversationMemory = { ...memory, collectedFields: [...memory.collectedFields] };
  const applied: AppliedAiMemoryUpdate[] = [];

  for (const update of updates) {
    const field = canonicalField(update.field);
    if (!field || field === "collectedFields" || field === "updatedAt" || field === "lastQuestionAsked" || field === "conversationSummary") continue;
    const value = canonicalValue(field, update.value);
    if (!value) continue;
    // Do not let a low-confidence guess advance a qualification stage. The
    // model must explicitly mark a fact as reliable before it is persisted.
    if (typeof update.confidence === "number" && update.confidence < 0.7) continue;
    if (field === "intent" && isRefusalIntent(value)) continue;
    if (customerMessage !== undefined && !isGroundedInMessage(field, value, customerMessage)) continue;
    const confidence = 1 as const;
    const current = next[field] as MemoryField | undefined;
    if (current?.value && current.confidence > confidence) continue;

    const fieldValue: MemoryField = { value, confidence, sourceMessageId };
    (next as Record<string, unknown>)[field] = fieldValue;
    if (!next.collectedFields.includes(field)) next.collectedFields.push(field);
    if (field === "customerName") {
      next.customerFirstName = { value: value.split(/\s+/)[0], confidence, sourceMessageId };
      if (!next.collectedFields.includes("customerName")) next.collectedFields.push("customerName");
    }
    applied.push({ field, value, confidence });
  }

  if (applied.length) next.updatedAt = new Date().toISOString();
  // A plan type read by the model carries its implied facts too (individual: 1 life).
  return { memory: applied.length ? applyImpliedQualificationFacts(next) : next, applied };
}

export function buildQualificationFallbackPrompt(expectedField: string, expectedQuestion: string) {
  return `Você é um interpretador de respostas para uma qualificação de planos de saúde.\n` +
    `A pergunta pendente é sobre o campo "${expectedField}" e foi: "${expectedQuestion}".\n` +
    `Leia o histórico e a mensagem mais recente. Extraia somente fatos que o cliente realmente informou agora, ` +
    `inclusive se houver erro de digitação ou se ele responder em linguagem natural. Não invente valores. ` +
    `Uma única mensagem pode conter vários fatos; extraia todos os campos confiáveis de uma vez. ` +
    `Respostas curtas se referem à pergunta pendente: "pode ser 1", "só 1", "seria 2", "umas 3", "três" respondem a quantidade pedida; ` +
    `"somente eu" é 1 pessoa e "eu e minha esposa" são 2. ` +
    `Números seguidos de "anos" são idades (ex.: "Para 12, 42 anos" são duas pessoas, de 12 e 42 anos: numberOfLives 2, age "12, 42"). ` +
    `Se a mensagem indicar uma imagem ou documento, registre apenas que o arquivo foi recebido e não invente seu conteúdo. ` +
    `Retorne memoryUpdates com os campos canônicos (customerName, planType, numberOfLives, age, city, email, ` +
    `companyHasCnpj ou intent), usando planType individual, familiar ou empresarial. ` +
    `"Para a minha filha", "pro meu pai" ou "só para o meu filho" é um plano individual para outra pessoa: planType individual e numberOfLives 1; "eu e minha filha" é familiar com 2 pessoas. ` +
    `Uma resposta pode parecer recusa e na verdade responder a pergunta (ex.: "já tenho" quando a pergunta foi se a empresa tem CNPJ): leia sempre contra a pergunta pendente. ` +
    `Não escolha outra etapa e não repita a pergunta: a aplicação escolherá a próxima pergunta. Só escreva "reply" para objeção, recusa ou "wrong_place". ` +
    `Se não houver informação confiável, retorne memoryUpdates vazio e confidence baixo.`;
}

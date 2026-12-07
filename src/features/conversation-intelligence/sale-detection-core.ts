/**
 * Venda detectada pela IA (10/11, pedido do Vinicios): quando a conversa prova que a venda aconteceu
 * (adesão paga, proposta transmitida, entrevista concluída, carteirinha ou nº da proposta emitido), o lead vai sozinho para
 * Convertido, o corretor é parabenizado e a direção é avisada. Regras puras, sem I/O.
 */
import { z } from "zod";

export const SALE_SIGNALS = [
  "payment",
  "proposal_transmitted",
  "contract_signed",
  "card_or_proposal_number",
  "medical_interview_approved",
  "interview",
] as const;
export type SaleSignal = (typeof SALE_SIGNALS)[number];

export const SALE_SIGNAL_LABELS: Record<SaleSignal, string> = {
  payment: "adesão paga",
  proposal_transmitted: "proposta transmitida",
  contract_signed: "contrato assinado",
  card_or_proposal_number: "carteirinha ou nº da proposta emitido",
  medical_interview_approved: "entrevista médica aprovada",
  interview: "entrevista da operadora concluída",
};

const NO_SALE = { status: "no" as const, signals: [] as SaleSignal[], evidence: [] as string[] };

/**
 * Sinal estruturado de venda concluída. Análises antigas não têm o campo e qualquer valor fora do formato
 * vira "no": nunca converte por erro de leitura.
 */
export const SaleCompletedSchema = z
  .object({
    status: z.enum(["confirmed", "likely", "no"]).catch("no"),
    signals: z
      .array(z.string())
      .catch([])
      .transform((items) => [...new Set(items.filter((item): item is SaleSignal => (SALE_SIGNALS as readonly string[]).includes(item)))]),
    evidence: z
      .array(z.string())
      .catch([])
      .transform((items) => items.map((item) => item.trim().slice(0, 300)).filter(Boolean).slice(0, 5)),
  })
  .catch(NO_SALE);
export type SaleCompleted = z.infer<typeof SaleCompletedSchema>;

export function readSaleCompleted(value: unknown): SaleCompleted {
  return value === undefined || value === null ? NO_SALE : SaleCompletedSchema.parse(value);
}

/**
 * Frases explícitas só reforçam uma venda que a IA já confirmou lendo a conversa inteira. Desde 03/12 (Christiane
 * Moté: "só paguei uma mensalidade" falava do plano antigo da Unimed) palavra-chave nunca vira venda sozinha: se a
 * IA disse "no" ou "likely", fica como está.
 */
export function mergeSaleCompletedWithExplicitEvidence(sale: SaleCompleted, messages: readonly SaleEvidenceMessage[]): SaleCompleted {
  if (sale.status !== "confirmed") return sale;
  const explicit = messages.flatMap((message) => {
    if (message.sender === "system") return [];
    const proof = evidenceProves(message.text, message.sender);
    if (!proof) return [];
    const signal: SaleSignal = proof === "transmission" ? "proposal_transmitted" : proof;
    const speaker = message.sender === "customer" ? "Cliente" : "Corretor";
    return [{ signal, evidence: `${speaker}: ${message.text.trim().slice(0, 260)}` }];
  });
  if (!explicit.length) return sale;
  const signals = new Set<SaleSignal>(sale.signals);
  explicit.forEach((item) => signals.add(item.signal));
  const evidence = [...new Set([...sale.evidence, ...explicit.map((item) => item.evidence)])].slice(0, 5);
  return {
    status: "confirmed",
    signals: SALE_SIGNALS.filter((signal) => signals.has(signal)),
    evidence,
  };
}

/** Etapas de fechamento: Documentação e Em análise. */
const CLOSING_STATUSES: ReadonlySet<string> = new Set(["documentation_pending", "under_analysis"]);
/**
 * No fechamento e em Negociação, pagamento, transmissão, entrevista APROVADA ou proposta emitida provam a venda.
 * Desde 03/12 (Eduarda: "já fiz a entrevista") entrevista só feita deixa o lead Em análise, não converte.
 */
const CLOSING_PROOF: readonly SaleSignal[] = ["payment", "proposal_transmitted", "medical_interview_approved", "card_or_proposal_number"];
const NEGOTIATION_PROOF: readonly SaleSignal[] = ["payment", "proposal_transmitted", "medical_interview_approved"];

/** O que fica em qualificationDetails.aiSaleDetected depois da conversão automática (uma vez por lead). */
export type AiSaleDetection = {
  /**
   * converted: a IA moveu para Convertido (marcadores antigos sem status contam como converted).
   * suggested: empresa no modo sugestão, a IA pede para confirmar a venda.
   * unverified: a IA disse venda, mas o trecho não foi achado na conversa; sem aviso, só para conferência.
   */
  status?: "converted" | "suggested" | "unverified";
  at: string;
  fromStatus: string;
  signals: SaleSignal[];
  evidence: string[];
  /** Pagamentos validados, preservados mesmo quando saem da janela recente da conversa. */
  paymentEvidence?: string[];
  reason: string;
  /** O corretor ainda não completou o "Registrar venda" (valor, operadora, vidas). */
  registrationPending: boolean;
};

export type AiSaleDecisionInput = {
  status: string;
  saleCompleted: SaleCompleted;
  /** Modo da IA na empresa: só o automático converte. */
  mode: "auto" | "suggest" | "off";
  hasBroker: boolean;
  /** O dono do lead é diretor: a IA não mexe. */
  ownerIsDirector: boolean;
  /** Já convertido pela IA antes (marcador aiSaleDetected converted): uma vez por lead. */
  alreadyDetected: boolean;
  /** Venda já sugerida ao corretor (modo sugestão): não sugere de novo. */
  alreadySuggested?: boolean;
  /** Uma pessoa já tirou este lead de Convertido: a IA não converte de novo. */
  personMovedOutOfConverted: boolean;
  /** Venda ativa já registrada para o lead. */
  hasActiveSale: boolean;
  /** O corretor desfez um avanço da IA há menos de 7 dias. */
  recentlyUndone?: boolean;
};

export type AiSaleDecision =
  | { convert: true; suggest?: false; signals: SaleSignal[]; reason: string }
  | { convert: false; suggest: true; signals: SaleSignal[]; reason: string }
  | { convert: false; suggest?: false; why: string };

export function aiSaleReason(signals: readonly SaleSignal[]) {
  const labels = signals.map((signal) => SALE_SIGNAL_LABELS[signal]);
  return `Venda detectada pela IA: ${labels.join(", ")}`;
}

export function decideAiSaleConversion(input: AiSaleDecisionInput): AiSaleDecision {
  const sale = input.saleCompleted;
  if (sale.status !== "confirmed") return { convert: false, why: "A IA não confirmou a venda." };
  if (!sale.evidence.length) return { convert: false, why: "Venda sem trecho da conversa que comprove." };
  if (input.mode === "off") return { convert: false, why: "A empresa desligou a mudança de etapa pela IA." };
  if (input.status === "lost" || input.status === "converted") return { convert: false, why: "Lead já finalizado." };
  if (!input.hasBroker) return { convert: false, why: "Lead sem corretor." };
  if (input.ownerIsDirector) return { convert: false, why: "Lead de diretor: a IA não muda a etapa." };
  if (input.alreadyDetected) return { convert: false, why: "A IA já converteu este lead uma vez." };
  if (input.personMovedOutOfConverted) return { convert: false, why: "Uma pessoa já tirou este lead de Convertido." };
  if (input.hasActiveSale) return { convert: false, why: "Venda já registrada." };
  if (input.recentlyUndone) return { convert: false, why: "O corretor desfez um avanço da IA há pouco." };

  const proof = CLOSING_STATUSES.has(input.status) ? CLOSING_PROOF : input.status === "negotiation" ? NEGOTIATION_PROOF : null;
  if (!proof) return { convert: false, why: "Etapa ainda longe do fechamento." };
  if (!sale.signals.some((signal) => proof.includes(signal))) {
    return { convert: false, why: "Falta prova de pagamento, proposta transmitida, entrevista aprovada ou proposta emitida." };
  }
  // Ordem fixa no motivo: o mais forte primeiro.
  const signals = SALE_SIGNALS.filter((signal) => sale.signals.includes(signal));
  // Modo sugestão (implantação segura): a IA pede para confirmar a venda em vez de converter.
  if (input.mode === "suggest") {
    if (input.alreadySuggested) return { convert: false, why: "A venda já foi sugerida ao corretor." };
    return { convert: false, suggest: true, signals, reason: aiSaleReason(signals) };
  }
  return { convert: true, signals, reason: aiSaleReason(signals) };
}

/** Uma notificação por lead e pessoa: repetir a análise nunca avisa duas vezes. */
export function aiSaleNotificationKey(leadId: string, recipientUserId: string) {
  return `lead-ai-sale:${leadId}:${recipientUserId}`;
}

export type AiSaleMissingInput = {
  /** Documentos obrigatórios ainda sem aprovação (por requisito e beneficiário). */
  pendingRequiredDocuments: number;
  /** Algum documento aprovado que sirva de confirmação da operadora. */
  hasApprovedDocument: boolean;
  monthlyValue: string | number | null;
  hasPlan: boolean;
  livesCount: number | null;
};

/** O que falta para o "Registrar venda": documentos da venda e valor, operadora/plano e vidas. */
export function aiSaleMissingItems(input: AiSaleMissingInput): string[] {
  const items: string[] = [];
  if (input.pendingRequiredDocuments > 0) {
    items.push(input.pendingRequiredDocuments === 1 ? "documentos da venda (1 pendente)" : `documentos da venda (${input.pendingRequiredDocuments} pendentes)`);
  }
  if (!input.hasApprovedDocument) items.push("confirmação da operadora");
  const value = input.monthlyValue === null || input.monthlyValue === "" ? Number.NaN : Number(input.monthlyValue);
  if (!(Number.isFinite(value) && value > 0)) items.push("valor");
  if (!input.hasPlan) items.push("operadora/plano");
  if (!(input.livesCount && input.livesCount > 0)) items.push("vidas");
  return items;
}

/**
 * Parabéns e pedido da documentação da venda ao corretor, numa notificação só. A lista diz o que falta;
 * sem nada faltando, só pede para concluir o registro.
 */
export function aiSaleBrokerNotice(leadName: string | null, missing: readonly string[] = []) {
  const lead = leadName?.trim() || "seu cliente";
  const todo = missing.length
    ? `Envie a documentação da venda e complete no CRM: ${missing.join(", ")}.`
    : "Confira os dados e conclua o Registrar venda.";
  return {
    title: `Parabéns! A venda de ${lead} foi concluída`,
    message: `A IA viu a venda fechada na conversa. ${todo}`,
    pushTitle: "Venda concluída 🎉",
    pushBody: `Parabéns! A venda de ${lead} foi concluída. ${todo}`,
  };
}

export function aiSaleDirectorNotice(input: { leadName: string | null; brokerName: string | null; reason: string; evidence: readonly string[] }) {
  const lead = input.leadName?.trim() || "Cliente";
  const broker = input.brokerName?.trim() || "sem corretor";
  const quote = input.evidence[0] ? ` Trecho: "${input.evidence[0].slice(0, 140)}".` : "";
  return {
    title: `Venda fechada: ${lead}`,
    message: `Corretor: ${broker}. ${input.reason}.${quote} O corretor foi parabenizado e vai completar o registro.`,
    pushTitle: "Venda fechada 🎉",
    pushBody: `${lead} (${broker}). ${input.reason}.`,
  };
}

/** Estado do marcador aiSaleDetected guardado no lead. */
export function aiSaleMarkerStatus(details: unknown): AiSaleDetection["status"] | null {
  if (!details || typeof details !== "object") return null;
  const marker = (details as { aiSaleDetected?: Partial<AiSaleDetection> | null }).aiSaleDetected;
  if (!marker || typeof marker !== "object") return null;
  return marker.status === "suggested" || marker.status === "unverified" ? marker.status : "converted";
}

/**
 * O que a ficha do lead mostra: "register" (convertido pela IA, falta o Registrar venda), "confirm" (a IA
 * sugeriu a venda) ou "check" (a IA viu venda sem trecho comprovado). Registrar a venda confirma nos três.
 */
export function aiSalePrompt(status: string, details: unknown): "register" | "confirm" | "check" | null {
  if (aiSaleRegistrationPending(status, details)) return "register";
  if (status === "converted" || status === "lost") return null;
  const marker = aiSaleMarkerStatus(details);
  if (marker === "suggested") return "confirm";
  if (marker === "unverified") return "check";
  return null;
}

/** O card "Complete o registro da venda" aparece enquanto o lead segue Convertido pela IA sem venda registrada. */
export function aiSaleRegistrationPending(status: string, details: unknown) {
  if (status !== "converted" || !details || typeof details !== "object") return false;
  const marker = (details as { aiSaleDetected?: Partial<AiSaleDetection> }).aiSaleDetected;
  return Boolean(marker?.registrationPending);
}

// ─── Conferência do trecho com a conversa real ───────────────────────

export type SaleEvidenceMessage = { sender: "customer" | "broker" | "system"; text: string };
export type SaleEvidenceKind = "payment" | "transmission" | "interview";
export type ValidatedEvidence = { quote: string; sender: "customer" | "broker"; proves: SaleEvidenceKind | null };
export type SaleDetectionTranscriptMessage = SaleEvidenceMessage & { id: string; timestamp: Date };

/** Minúsculas, sem acento, sem pontuação e sem espaço repetido. */
export function normalizeEvidenceText(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Tira "Cliente:" / "Corretor:" e aspas do começo do trecho citado pela IA. */
function stripSpeaker(quote: string) {
  return quote.trim().replace(/^["'“”]+|["'“”]+$/g, "").replace(/^(cliente|corretora?|client|broker)\s*[:\-]\s*/i, "").replace(/^["'“”]+|["'“”]+$/g, "");
}

/** Pagamento dito pelo cliente: "paguei", "pix feito", "segue o comprovante". */
const CLIENT_PAYMENT = /\b(paguei|pagamos|ja paguei|ta pago|esta pago|pix feito|fiz o pix|fiz a transferencia|fiz o pagamento|fiz pagamento|transferi|segue o comprovante|segue comprovante|ai o comprovante|mandei o comprovante|enviei o comprovante|pagamento feito|pagamento efetuado)\b/;
/** Pagamento dado como feito pelo corretor: "recebi o comprovante", "pagamento confirmado", "adesão paga". */
const BROKER_PAYMENT_DONE = /\b(recebi o comprovante|recebi seu comprovante|recebi o pix|pix recebido|pagamento confirmado|pagamento recebido|confirmei o pagamento|adesao paga|adesao foi paga|adesao ja foi paga|adesao esta paga)\b/;
const TRANSMISSION_WORDS = /\b(transmiti|transmitiu|transmitida|transmitido|transmitimos|implantada|implantado|implantacao feita|enviada (a|para a) operadora|enviei (a proposta )?(a|para a) operadora)\b/;
/** Futuro, plano ou negativa: "vai ser transmitida", "será transmitida amanhã", "ainda não foi transmitida". */
const NOT_DONE_YET = /\b(vai ser|vao ser|sera|serao|vamos|vou|iremos|ainda nao|nao foi|nao foram|amanha|depois|quando|assim que|aguardando|falta)\b/;
/** Pedido ou promessa, nunca prova: "me manda o comprovante", "pode pagar", "vou te mandar o boleto". */
const REQUEST_WORDS = /\b(me manda|me mande|manda o|mande o|me envia|me envie|envia o|envie o|pode pagar|pode fazer o pix|pode fazer a transferencia|vou te mandar|vou mandar|vou enviar|vou te enviar|vou pagar|vou fazer o pix|precisa pagar|falta pagar|aguardo o comprovante|assim que pagar|quando pagar|depois que pagar|consegue pagar)\b/;
/**
 * Pagamento que não é desta venda (03/12): plano antigo ou atual, outra operadora ou corretora, carência e
 * aproveitamento, mensalidades passadas. "Só paguei uma mensalidade" e "não paguei" também não provam nada.
 */
const OTHER_PLAN_PAYMENT = /\b(plano (antigo|anterior|atual|velho|de antes|que (eu )?(tenho|tinha|tem|tinha antes))|meu plano|nosso plano|outro plano|outra operadora|outra corretora|outro corretor|aproveitamento|carencia|carencias|carta de permanencia|cancelei|cancelado|cancelar|portabilidade|mensalidades? (passada|passadas|anterior|anteriores|atrasada|atrasadas)|paguei (so|apenas|somente) (uma|1|duas|2) mensalidade|unimed|bradesco|sulamerica|hapvida|notredame|golden cross|porto seguro|assim saude|amil antig[ao])\b/;
const PAYMENT_NEGATED = /\b(nao|nunca|so|apenas|somente|ainda nao|nem) (paguei|pagamos|pagou|fiz o pix|fiz o pagamento|transferi)\b|\bnao (terei|tenho|teria|vou ter)\b/;
/** O que liga um pedido ao pagamento. */
const PAYMENT_TOPIC = /\b(comprovante|pix|pagamento|pagar|adesao|boleto|transferencia)\b/;
/** Nome de arquivo de pagamento: comprovante, recibo, pix. */
const PAYMENT_FILE = /\b(comprovante|recibo|pix|pagamento|pago|transferencia)\b/;
const INTERVIEW_TOPIC = /\b(entrevista(?: medica)?|video ?chamada|videio ?chamada|video ?chamanda|videio ?chamanda|videochamada|chamada de video|chamanda de video)\b/;
const INTERVIEW_DONE = /\b(consegui fazer|conseguimos fazer|fiz|fizemos|realizei|realizamos|feita|feito|aprovada|aprovado|conclui|concluida|concluido)\b/;
const INTERVIEW_NOT_DONE = /\b(nao|nunca) (consegui|conclui|fiz|realizei|foi|deu|pude)\b/;
/** Trecho que é só um arquivo: "[documento: comprovante.pdf]", "[imagem]". */
const FILE_ONLY = /^\[[^\]]+\]$/;

/** Fração dos termos do trecho que aparecem na mensagem. */
function tokenOverlap(quoteTokens: string[], messageTokens: Set<string>) {
  if (!quoteTokens.length) return 0;
  return quoteTokens.filter((token) => messageTokens.has(token)).length / quoteTokens.length;
}

/** O que um trecho de texto prova, conforme quem disse. Pedido ou promessa nunca prova. */
export function evidenceProves(quote: string, sender: "customer" | "broker"): SaleEvidenceKind | null {
  const text = normalizeEvidenceText(quote);
  if (REQUEST_WORDS.test(text)) return null;
  const otherPlan = OTHER_PLAN_PAYMENT.test(text) || PAYMENT_NEGATED.test(text);
  if (sender === "customer" && !otherPlan && CLIENT_PAYMENT.test(text)) return "payment";
  if (sender === "broker" && !otherPlan && BROKER_PAYMENT_DONE.test(text)) return "payment";
  // Transmission only as a done fact told by the broker: no questions, plans or negatives (Vigia, 09/11).
  if (sender === "broker" && !quote.includes("?") && !NOT_DONE_YET.test(text) && TRANSMISSION_WORDS.test(text)) return "transmission";
  // Interview/video call is a strong signal only as a completed fact from either participant.
  if (!quote.includes("?") && !NOT_DONE_YET.test(text) && !INTERVIEW_NOT_DONE.test(text) && INTERVIEW_TOPIC.test(text) && INTERVIEW_DONE.test(text)) return "interview";
  return null;
}

/**
 * Seleciona uma janela recente mais todas as mensagens que podem provar pagamento ou transmissão.
 * Uma mídia genérica só traz também o pedido de pagamento imediatamente anterior para validar o vínculo.
 */
export function selectSaleDetectionTranscript(
  messages: readonly SaleDetectionTranscriptMessage[],
  maxRecentMessages = 12,
): SaleDetectionTranscriptMessage[] {
  const chronological = [...messages].sort((left, right) => left.timestamp.getTime() - right.timestamp.getTime());
  const selected = new Map<string, SaleDetectionTranscriptMessage>();
  const recentLimit = Math.max(0, maxRecentMessages);
  if (recentLimit > 0) for (const message of chronological.slice(-recentLimit)) selected.set(message.id, message);

  for (let index = 0; index < chronological.length; index += 1) {
    const message = chronological[index]!;
    const normalized = normalizeEvidenceText(message.text);
    const fileOnly = FILE_ONLY.test(message.text.trim());
    const isPaymentFile = message.sender === "customer" && fileOnly && PAYMENT_FILE.test(normalized);
    const isEvidence = message.sender !== "system" && evidenceProves(message.text, message.sender) !== null;
    if (isEvidence || isPaymentFile) selected.set(message.id, message);

    if (message.sender === "customer" && fileOnly) {
      for (let previous = index - 1; previous >= Math.max(0, index - 3); previous -= 1) {
        const candidate = chronological[previous]!;
        if (candidate.sender !== "broker") continue;
        const candidateText = normalizeEvidenceText(candidate.text);
        if (REQUEST_WORDS.test(candidateText) && PAYMENT_TOPIC.test(candidateText)) {
          selected.set(candidate.id, candidate);
          selected.set(message.id, message);
        }
        break;
      }
    }
  }

  return [...selected.values()].sort((left, right) => left.timestamp.getTime() - right.timestamp.getTime());
}

/** Evidence already validated against real WhatsApp messages by an earlier server analysis. */
export function readValidatedPaymentEvidence(details: unknown): string[] {
  if (!details || typeof details !== "object") return [];
  const root = details as Record<string, unknown>;
  const stored = root.aiSaleEvidence && typeof root.aiSaleEvidence === "object"
    ? (root.aiSaleEvidence as { paymentEvidence?: unknown }).paymentEvidence
    : null;
  if (Array.isArray(stored)) {
    return [...new Set(stored.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean))].slice(0, 5);
  }

  // Markers written by sale detection were persisted only after quote validation.
  const marker = root.aiSaleDetected && typeof root.aiSaleDetected === "object"
    ? root.aiSaleDetected as { status?: unknown; signals?: unknown; paymentEvidence?: unknown; evidence?: unknown }
    : null;
  if (!marker || (marker.status !== "converted" && marker.status !== "suggested") || !Array.isArray(marker.signals) || !marker.signals.includes("payment")) return [];
  const evidence = Array.isArray(marker.paymentEvidence) ? marker.paymentEvidence : marker.evidence;
  return [...new Set((Array.isArray(evidence) ? evidence : [])
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => {
      const sender = /^corretor(?:a)?\s*:/i.test(item) ? "broker" : "customer";
      return evidenceProves(item, sender) === "payment";
    }))].slice(0, 5);
}

/**
 * Confere cada trecho citado pela IA com as mensagens reais, em ordem cronológica (texto, legenda e nome do
 * arquivo). Vale o trecho que está dentro de uma mensagem do cliente ou do corretor, ou que tem 80% ou mais
 * dos termos de uma delas; trechos curtos ("sim", "ok") nunca valem. Pagamento só prova quando o cliente diz
 * que pagou ou o corretor dá o pagamento como feito. Um arquivo sozinho só prova pagamento quando o cliente
 * o enviou e o nome fala de pagamento, ou logo depois de o corretor pedir o pagamento.
 */
export function validateSaleEvidence(evidence: readonly string[], messages: readonly SaleEvidenceMessage[]): ValidatedEvidence[] {
  const candidates = messages
    .filter((message): message is SaleEvidenceMessage & { sender: "customer" | "broker" } => message.sender !== "system")
    .map((message) => {
      const normalized = normalizeEvidenceText(message.text);
      return { sender: message.sender, normalized, tokens: new Set(normalized.split(" ").filter(Boolean)) };
    })
    .filter((message) => message.normalized && message.normalized !== "text");
  const askedForPaymentBefore = (index: number) => {
    // A mensagem anterior (até 3 antes) é do corretor pedindo o pagamento.
    for (let previous = index - 1; previous >= Math.max(0, index - 3); previous -= 1) {
      const message = candidates[previous]!;
      if (message.sender !== "broker") continue;
      return REQUEST_WORDS.test(message.normalized) && PAYMENT_TOPIC.test(message.normalized);
    }
    return false;
  };
  const validated: ValidatedEvidence[] = [];
  for (const raw of evidence) {
    const stripped = stripSpeaker(raw).trim();
    const quote = normalizeEvidenceText(stripped);
    if (!quote) continue;

    if (FILE_ONLY.test(stripped)) {
      const files = candidates
        .map((message, index) => ({ message, index }))
        .filter(({ message }) => message.sender === "customer" && message.normalized.startsWith(quote));
      if (!files.length) continue;
      const proving = files.find(({ message, index }) => PAYMENT_FILE.test(message.normalized) || askedForPaymentBefore(index));
      validated.push({ quote: raw.trim(), sender: "customer", proves: proving ? "payment" : null });
      continue;
    }

    const quoteTokens = quote.split(" ").filter(Boolean);
    if (quote.length < 8 || quoteTokens.length < 2) continue;
    let matchIndex = candidates.findIndex((message) => message.normalized.includes(quote));
    if (matchIndex < 0 && quoteTokens.length >= 3) matchIndex = candidates.findIndex((message) => tokenOverlap(quoteTokens, message.tokens) >= 0.8);
    if (matchIndex < 0) continue;
    const match = candidates[matchIndex]!;
    let proves = evidenceProves(quote, match.sender);
    // 07/12: "paguei o boleto ontem" sem citar o plano na mesma frase. O pagamento do cliente só prova
    // quando a conversa em volta não fala do plano atual e o corretor já tinha tratado do pagamento da proposta.
    if (proves === "payment" && match.sender === "customer" && !customerPaymentBelongsToSale(candidates, matchIndex)) proves = null;
    validated.push({ quote: raw.trim(), sender: match.sender, proves });
  }
  return validated;
}

/**
 * Pagamento dito pelo cliente é desta venda? (07/12) Não é quando as mensagens perto dele (3 antes, 2 depois)
 * falam do plano atual ou antigo, e só é quando o corretor tratou antes do pagamento da proposta
 * (boleto, pix, adesão, comprovante). Cliente que conta ter pago o plano atual e pede preço não vira venda.
 */
/** Fala do plano que o cliente já tem (sem nome de operadora: o corretor pode estar vendendo a mesma). */
const CURRENT_PLAN_CONTEXT = /\b(plano (antigo|anterior|atual|velho|de antes|de hoje|que (eu )?(tenho|tinha|pago|pagava))|meu plano (atual|de hoje|antigo|velho)|seu plano (atual|de hoje|antigo)|o plano que (eu )?(tenho|pago|pagava)|ja tenho (um )?plano|tenho (um )?plano|outra operadora|outra corretora|carta de permanencia)\b/;

const NEW_SALE_PAYMENT = /\b(adesao|proposta|primeira mensalidade|1a mensalidade|plano novo|novo plano)\b/;

export function customerPaymentBelongsToSale(messages: readonly { sender: "customer" | "broker"; normalized: string }[], index: number) {
  for (let near = Math.max(0, index - 3); near <= Math.min(messages.length - 1, index + 2); near += 1) {
    if (CURRENT_PLAN_CONTEXT.test(messages[near]!.normalized)) return false;
  }
  // A própria fala nomeia a venda nova: "paguei a adesão", "paguei o boleto da proposta".
  if (NEW_SALE_PAYMENT.test(messages[index]!.normalized)) return true;
  for (let previous = index - 1; previous >= 0; previous -= 1) {
    const message = messages[previous]!;
    if (message.sender === "broker" && PAYMENT_TOPIC.test(message.normalized)) return true;
  }
  return false;
}

/** Para converter (ou sugerir), ao menos um trecho real de pagamento, proposta transmitida ou entrevista aprovada. */
export function saleEvidenceProven(validated: readonly ValidatedEvidence[]) {
  return validated.some((item) => item.proves === "payment" || item.proves === "transmission"
    || (item.proves === "interview" && /\baprovad[ao]\b/.test(normalizeEvidenceText(item.quote))));
}

// ─── Relatório (leitura antiga) ───────────────────────────────────────

const LEGACY_PATTERNS: Array<{ signal: SaleSignal; pattern: RegExp }> = [
  { signal: "payment", pattern: /(ades[aã]o|1[ªa]? ?mensalidade|primeira mensalidade|boleto|pix)[^.;]{0,40}\b(pag[ao]|paga|quitad[ao]|comprovante)|\b(pagou|paguei|pix feito|comprovante (do pix|de pagamento|enviado))/i },
  { signal: "proposal_transmitted", pattern: /proposta[^.;]{0,40}(transmitida|implantada|enviada [àa] operadora)/i },
  { signal: "card_or_proposal_number", pattern: /(carteirinha|n[uú]mero da proposta|n[ºo°] da proposta)[^.;]{0,30}(emitid|enviad|gerad)/i },
  { signal: "medical_interview_approved", pattern: /entrevista m[eé]dica[^.;]{0,40}aprovad/i },
  { signal: "contract_signed", pattern: /(contrato|proposta)[^.;]{0,20}assinad/i },
];

/**
 * Leitura das análises antigas (sem saleCompleted), só para o relatório de conferência: procura nos fatos e
 * sinais de compra as mesmas provas. Nunca converte; a conversão espera a próxima análise com o campo novo.
 */
export function legacySaleSignals(assessment: { facts?: unknown; buyingSignals?: unknown; directorBrief?: unknown } | null | undefined) {
  if (!assessment) return { signals: [] as SaleSignal[], evidence: [] as string[] };
  const texts = [
    ...(Array.isArray(assessment.facts) ? assessment.facts : []),
    ...(Array.isArray(assessment.buyingSignals) ? assessment.buyingSignals : []),
    typeof assessment.directorBrief === "string" ? assessment.directorBrief : "",
  ].filter((text): text is string => typeof text === "string" && text.trim().length > 0);
  const signals = new Set<SaleSignal>();
  const evidence: string[] = [];
  for (const text of texts) {
    // "Carteirinha ainda não emitida" não é prova.
    if (/\bn[aã]o\b|\bainda\b|pendente|aguardando/i.test(text) && !/pag|transmit/i.test(text)) continue;
    for (const { signal, pattern } of LEGACY_PATTERNS) {
      if (pattern.test(text)) {
        signals.add(signal);
        if (!evidence.includes(text)) evidence.push(text);
      }
    }
  }
  return { signals: SALE_SIGNALS.filter((signal) => signals.has(signal)), evidence: evidence.slice(0, 5) };
}

/** Modo sugestão: a IA pede para confirmar a venda (registrar a venda confirma). */
export function aiSaleSuggestionNotice(input: { leadName: string | null; reason: string }) {
  const lead = input.leadName?.trim() || "Cliente";
  return {
    title: `A IA detectou a venda de ${lead}: confirmar?`,
    message: `${input.reason}. Abra o lead e, se a venda fechou, use Registrar venda.`,
    pushTitle: "Venda detectada: confirmar?",
    pushBody: `${lead}: ${input.reason}.`,
  };
}

export type AiSalePrompt = "register" | "confirm" | "check";

/** Texto do card na ficha do lead para cada estado. */
export function aiSalePromptCopy(prompt: AiSalePrompt) {
  if (prompt === "register") {
    return { title: "Parabéns! A venda foi concluída", body: "A IA viu a venda fechada na conversa. Complete o registro: valor, operadora e vidas, com a confirmação da operadora." };
  }
  if (prompt === "confirm") {
    return { title: "A IA detectou a venda: confirmar?", body: "A conversa mostra pagamento ou proposta transmitida. Se a venda fechou, registre: valor, operadora e vidas." };
  }
  return { title: "A IA acha que a venda fechou", body: "Mas o trecho de pagamento ou de proposta transmitida não foi encontrado na conversa. Confira e, se fechou, registre a venda." };
}

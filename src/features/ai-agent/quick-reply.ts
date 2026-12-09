import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { getDatabase, schema } from "@/shared/db";
import { DEFAULT_HUMAN_REQUEST_TEXT } from "@/features/qualification-engine/reply-composer";
import { phraseMatches } from "@/features/attendance-situations/catalog";

export const quickReplyIntentValues = [
  "GREETING", "CONFIRMATION", "NEGATION", "THANKS", "GOODBYE", "WAITING_FOR_RESPONSE",
  "REQUEST_HUMAN", "HUMAN_ALREADY_CONTACTED", "REQUEST_CALLBACK", "URGENT_REQUEST",
  "NO_LONGER_INTERESTED", "OPT_OUT", "WRONG_NUMBER", "MEDIA_RECEIVED", "EMPTY_OR_UNCLEAR",
  // Pediu vaga ou parceria (30/11): vai para a fila Aquisição Corretores, sem a IA de qualificação.
  "BROKER_RECRUITMENT",
] as const;
export type QuickReplyIntent = (typeof quickReplyIntentValues)[number];

/**
 * Terminal quick replies (no interest, already solved, wrong number) stop the automated
 * conversation and keep the lead away from brokers: disqualified and held for the director,
 * who can hand it back (Vinicios, 18/10). Before, it was queued as cold and reached a broker.
 * The automatic-distribution guard (lead-distribution/domain.ts) also holds disqualified leads.
 */
export function terminalReplyLeadDisposition() {
  return {
    status: "new" as const,
    distributionStatus: "manual_hold" as const,
    qualificationStatus: "disqualified" as const,
    qualificationState: "COMPLETED" as const,
  };
}

export const conversationAutomationStateValues = ["AI_ACTIVE", "WAITING_HUMAN", "HUMAN_IN_PROGRESS", "PAUSED", "CLOSED"] as const;
export type ConversationAutomationState = (typeof conversationAutomationStateValues)[number];

export const quickReplyMessageKindValues = ["text", "audio", "image", "document", "video", "sticker", "unknown"] as const;
export type QuickReplyMessageKind = (typeof quickReplyMessageKindValues)[number];

/** Attachments are acknowledged by a quick reply only when no qualification
 * question is pending. During an active qualification the attachment must
 * continue through the state machine, otherwise the generic media template
 * short-circuits the next question. */
export function shouldContinueQualificationAfterMedia(input: {
  messageKind?: QuickReplyMessageKind;
  hasPendingQuestion: boolean;
  conversationState: ConversationAutomationState;
}) {
  return input.messageKind !== undefined
    && input.messageKind !== "text"
    && input.hasPendingQuestion
    && input.conversationState === "AI_ACTIVE";
}

export const quickReplyTemplateSchema = z.object({
  ruleKey: z.string().trim().min(1).max(80),
  templateKey: z.string().trim().min(1).max(80),
  body: z.string().trim().min(1).max(1000),
  active: z.boolean().default(true),
});
export type QuickReplyTemplate = z.infer<typeof quickReplyTemplateSchema>;

export type QuickReplyRule = {
  key: string;
  intent: QuickReplyIntent;
  templateKey: string;
  priority: number;
  resolve: (input: QuickReplyInput) => boolean;
};

export type QuickReplyCooldown = {
  lastTemplateKey?: string | null;
  lastSentAt?: Date | null;
  waitWindowStartedAt?: Date | null;
  waitResponseCount: number;
  now?: Date;
};

export type QuickReplyInput = {
  body?: string | null;
  messageKind?: QuickReplyMessageKind;
  conversationState: ConversationAutomationState;
  isNewConversation: boolean;
  hasPriorMessages: boolean;
  hasPendingQuestion: boolean;
  cooldown?: QuickReplyCooldown;
  now?: Date;
  /** Phrases the tenant taught, per rule key (Atendimento → Situações). */
  phrases?: Partial<Record<string, readonly string[]>>;
  /** Optional rules the tenant switched off (never the critical ones). */
  disabledRules?: readonly string[];
  /** Lead's first name: "não sou o Adriano" is a wrong number, "não sou corretor" is not. */
  leadFirstName?: string | null;
};

const taught = (input: QuickReplyInput, ruleKey: string) => phraseMatches(input.body, input.phrases?.[ruleKey]);

export type QuickReplyResolution = {
  resolved: boolean;
  intent: QuickReplyIntent | null;
  ruleKey: string | null;
  templateKey: string | null;
  nextState?: ConversationAutomationState;
  notifyHuman: boolean;
  suppressReason?: "template_cooldown" | "wait_limit";
};


export function normalizeQuickReplyText(value: string | null | undefined) {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9@.\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseBooleanReply(value: string | null | undefined): boolean | null {
  const text = normalizeQuickReplyText(value);
  if (/^(sim|s|yes|y|ok|okay|certo|isso|exato|pode|perfeito|confirmo|confirmado)$/.test(text)) return true;
  if (/^(nao|n|no|nem|negativo|cancelar|cancela)$/.test(text)) return false;
  return null;
}

export function parseGreeting(value: string | null | undefined) {
  const text = normalizeQuickReplyText(value);
  return /^(oi|ola|ola bom dia|bom dia|boa tarde|boa noite|hey|hello|tudo bem)$/.test(text);
}

export function parseThanks(value: string | null | undefined) {
  return /^(obrigad[oa]|valeu|agradeco|muito obrigado|muito obrigada|thanks|obg)$/.test(normalizeQuickReplyText(value));
}

export function parseHumanRequest(value: string | null | undefined) {
  const text = normalizeQuickReplyText(value);
  return /(falar|conversar|quero|preciso|chama|mande|manda|passa).{0,20}(atendente|corretor|humano|pessoa)/.test(text) || /^(atendente|corretor|humano|falar com atendente)$/.test(text);
}

/**
 * An explicit command to stop messages (LGPD): always ends the automation at once.
 * Softer refusals ("já tenho", "agora não", "sem interesse") are objections: the
 * qualification interpreter reads them in context, asks why once and only then
 * closes (case Adelair, 21/10: "Eu já tenho" closed the chat, then "quero pra minha filha").
 */
export function parseExplicitStop(value: string | null | undefined) {
  const text = normalizeQuickReplyText(value);
  return /^(sair|parar|pare|stop|remover|descadastrar|cancelar mensagens|pode encerrar|encerrar)$/.test(text)
    || /(nao me (mande|envie|manda|chame) mais|pare de (me )?(enviar|mandar|chamar)|para de (me )?(enviar|mandar|chamar)|nao (quero|desejo) (mais )?receber|me (remova|tire|exclua) d|descadastr|nao solicitei|nao pedi|bloquear)/.test(text);
}

/** A refusal that is not an explicit stop: handled as an objection by the interpreter. */
export function parseSoftDecline(value: string | null | undefined) {
  return parseOptOut(value) && !parseExplicitStop(value);
}

/**
 * A refusal that is the whole message (08/12/2026, caso Cleonice: "Não quero mas não" foi lido pelo intérprete
 * como outra coisa, a IA repetiu a pergunta e o lead foi para corretor). Vale mesmo quando o intérprete discorda.
 */
export function parseClearDecline(value: string | null | undefined) {
  const text = normalizeQuickReplyText(value).replace(/\./g, " ")
    .replace(/\b(obrigad[oa]|obg|valeu|ok|viu|moco|moca|amigo|amiga)\b/g, " ")
    .replace(/\s+/g, " ").trim();
  if (/^(nao|n)$/.test(text) && /\bobrigad|\bobg\b|\bvaleu\b/.test(normalizeQuickReplyText(value))) return true;
  return /^((nao|n) )?(eu )?(nao|n) (quero|desejo|preciso)( (mais|mas|nada|nao|o plano|plano|cotacao|nenhum|nenhuma|isso|agora|no momento))*$/.test(text)
    || /^(eu )?((nao|n) tenho|sem)( mais)? interesse( (mais|nao|agora|no momento|em plano|nisso))*$/.test(text)
    || /^desisti( (da cotacao|do plano|disso))?$/.test(text);
}

/**
 * A pessoa acha que falou com hospital, SUS ou clínica (09/12/2026, caso Welliingn: "é o hospital público pelo SUS?
 * tô com uma dúvida sobre um exame"). Rede de segurança do intérprete: só sinais claros de outro tipo de lugar.
 */
export function parseWrongPlace(value: string | null | undefined) {
  const text = normalizeQuickReplyText(value);
  if (!text) return false;
  return /\bsus\b|hospital (publico|municipal|estadual|federal)|pelo hospital|posto de saude|\bupa\b|clinica da familia|secretaria de saude/.test(text)
    || /\b(marcar|agendar|remarcar|desmarcar) (um |o |a |uma )?(exame|consulta|cirurgia|retorno)\b/.test(text)
    || /\b(resultado|laudo) d[oe] (meu |minha |o |um )?exame\b/.test(text)
    || /\b(duvida|pergunta|informacao) sobre (um |o |meu |uma )?exame\b/.test(text)
    || /\bfaz (o |esse |este )?exame\b/.test(text);
}

/** Resposta de "lugar errado" quando o intérprete não escreveu uma. */
export function defaultWrongPlaceReply(companyName: string | null | undefined, firstName?: string | null) {
  const company = companyName?.trim() || "uma corretora de planos de saúde";
  const who = companyName?.trim() ? `${company}, uma corretora de planos de saúde` : company;
  return `${firstName ? `${firstName}, aqui` : "Aqui"} é a ${who}: a gente ajuda a escolher e contratar plano de saúde. Não somos hospital nem clínica e não atendemos pelo SUS, então pra exame pelo SUS o caminho é a unidade de saúde ou a secretaria de saúde da sua cidade. Se quiser, eu vejo pra você as opções de plano mais em conta, quer?`;
}

export function parseOptOut(value: string | null | undefined) {
  const text = normalizeQuickReplyText(value);
  // "Já tenho CNPJ" answers the PME question, it is not "já tenho plano" (22/10).
  // "Agora não" and "Pode encerrar" are the stop buttons of the qualification templates (turbo, 21/10).
  return /^(sair|parar|stop|nao quero mais|nao me mande|remover|descadastrar|cancelar mensagens|pare de enviar|pare de enviar mensagens|nao tenho interesse|sem interesse|agora nao|pode encerrar)$/.test(text)
    || /(nao tenho interesse|sem interesse|nao quero|nao tenho mais interesse|ja contratei|ja tenho(?! (o |um |uma )?(cnpj|mei|empresa))|nao solicitei|nao pedi|(fechei|contratei) com outr)/.test(text)
    // "Already solved" only as the whole answer: "já consegui os documentos" mid-conversation is not a no (18/10).
    || /^ja (consegui|fechei|fiz|resolvi)( (o|um) plano)?( obrigad[oa])?$/.test(text);
}

/** Common questions mid-qualification now live with the situations (Atendimento → Situações). */
export { matchFaqSituation, type FaqSituation } from "@/features/attendance-situations/catalog";

export function parseStartQualification(value: string | null | undefined) {
  const text = normalizeQuickReplyText(value);
  // Plus the "continue" buttons of the qualification templates (turbo, 21/10).
  return /^(iniciar atendimento|iniciar|iniciar qualificacao|comecar|vamos la|quero iniciar|por aqui no whatsapp|prefiro por aqui|quero ver as opcoes|quero receber|ainda procuro|pode montar)$/.test(text);
}

/**
 * Wrong number only with a clear intent (30/11, caso Adriano: "Eu não sou corretor mas... tem vaga?"
 * was read as "não sou" and the lead was dropped). "Não sou de SP", "não sou MEI", "não sou eu quem
 * decide" are answers, not a wrong number: they go on to the interpreter.
 */
export function parseWrongNumber(value: string | null | undefined, leadFirstName?: string | null) {
  const text = normalizeQuickReplyText(value);
  if (!text) return false;
  if (/\b(numero errado|numero trocado|telefone errado|pessoa errada|contato errado|engano|por engano|foi engano|e engano)\b/.test(text)) return true;
  if (/\bnao conheco (ninguem|essa pessoa|esse nome|esta pessoa|nenhum|nenhuma|voces|vcs|essa empresa)\b/.test(text)) return true;
  if (/\b(esse|este) (numero|telefone|whats|whatsapp|zap) nao e (mais )?(d[oa]|de)\b/.test(text)) return true;
  const first = normalizeQuickReplyText(leadFirstName ?? "").split(" ")[0];
  if (first && first.length >= 2 && !/^lead$/.test(first)) {
    const name = first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b(nao sou|nao e|aqui nao e|nao tem nenhum|nao tem nenhuma|nao conheco) (o |a )?${name}\\b`).test(text)) return true;
  }
  // "Não sou eu" / "não sou essa pessoa" only as a sentence of its own.
  const sentences = String(value ?? "").split(/[.!?\n;]+/).map((part) => normalizeQuickReplyText(part)).filter(Boolean);
  return sentences.some((sentence) => /^(eu )?nao sou (eu|essa pessoa|esta pessoa|ele|ela|quem voces procuram|quem vcs procuram)$/.test(sentence));
}

function isWaiting(text: string) {
  return /(aguardando|ainda nao|sem retorno|quando vao|cadê|cade|tem alguma novidade|me responde)/.test(text);
}

function isCallback(text: string) {
  if (/\bnao\b[^.!?]{0,25}(lig|telefon|cham)/.test(text)) return false;
  return /(me liga|ligue|ligar|ligacao|retornar|retorno)/.test(text);
}

function isUrgent(text: string) {
  return /(urgente|urgencia|emergencia|o quanto antes|agora)/.test(text);
}

function isGoodbye(text: string) {
  return /^(tchau|ate mais|ate logo|falou|bom fim de semana|vou pensar)$/.test(text);
}

export const quickReplyRules: QuickReplyRule[] = [
  // Only explicit stops (or phrases the tenant taught) end the automation here; soft refusals go to the interpreter.
  { key: "opt_out", intent: "OPT_OUT", templateKey: "opt_out.confirmed", priority: 100, resolve: (input) => parseExplicitStop(input.body) || taught(input, "opt_out") || (input.conversationState !== "AI_ACTIVE" && parseOptOut(input.body)) },
  { key: "wrong_number", intent: "WRONG_NUMBER", templateKey: "wrong_number.confirmed", priority: 95, resolve: (input) => parseWrongNumber(input.body, input.leadFirstName) || taught(input, "wrong_number") },
  // Already with (or waiting for) a person: asking again gets the reminder
  // below instead of a second transfer and a second distribution.
  { key: "request_human", intent: "REQUEST_HUMAN", templateKey: "human.requested", priority: 90, resolve: (input) => input.conversationState !== "WAITING_HUMAN" && input.conversationState !== "HUMAN_IN_PROGRESS" && (parseHumanRequest(input.body) || taught(input, "request_human")) },
  { key: "media_received", intent: "MEDIA_RECEIVED", templateKey: "media.received", priority: 85, resolve: (input) => input.messageKind !== "text" && input.messageKind !== undefined },
  { key: "human_already_contacted", intent: "HUMAN_ALREADY_CONTACTED", templateKey: "human.already_assigned", priority: 80, resolve: (input) => input.conversationState === "HUMAN_IN_PROGRESS" },
  { key: "waiting_human", intent: "WAITING_FOR_RESPONSE", templateKey: "human.waiting_reminder", priority: 75, resolve: (input) => input.conversationState === "WAITING_HUMAN" },
  { key: "waiting_response", intent: "WAITING_FOR_RESPONSE", templateKey: "human.waiting_reminder", priority: 74, resolve: (input) => isWaiting(normalizeQuickReplyText(input.body)) },
  { key: "urgent", intent: "URGENT_REQUEST", templateKey: "urgent.requested", priority: 70, resolve: (input) => (isUrgent(normalizeQuickReplyText(input.body)) && !parseOptOut(input.body)) || taught(input, "urgent") },
  { key: "callback", intent: "REQUEST_CALLBACK", templateKey: "callback.requested", priority: 65, resolve: (input) => (isCallback(normalizeQuickReplyText(input.body)) && !parseOptOut(input.body)) || taught(input, "callback") },
  // During AI qualification, greetings and short confirmations can be the
  // customer's answer to the persisted question. They must reach extraction
  // and the next-field resolver, never replace the flow with a generic reply.
  { key: "thanks", intent: "THANKS", templateKey: "thanks.confirmed", priority: 50, resolve: (input) => !input.hasPendingQuestion && input.conversationState !== "AI_ACTIVE" && parseThanks(input.body) },
  { key: "goodbye", intent: "GOODBYE", templateKey: "goodbye.confirmed", priority: 45, resolve: (input) => !input.hasPendingQuestion && input.conversationState !== "AI_ACTIVE" && isGoodbye(normalizeQuickReplyText(input.body)) },
  { key: "empty_or_unclear", intent: "EMPTY_OR_UNCLEAR", templateKey: "message.unclear", priority: 1, resolve: (input) => normalizeQuickReplyText(input.body).length === 0 },
];

/**
 * Configuração de cooldown do quick-reply.
 * Esses valores vêm da tabela aiQualificationConfigs (configurável pelo diretor).
 * Valores padrão refletem os defaults da tabela.
 */
export type QuickReplyCooldownConfig = {
  /** Minutos de cooldown antes de repetir o mesmo template (default: 10) */
  cooldownMinutes: number;
  /** Janela de tempo (minutos) para contar respostas de aguardando (default: 30) */
  waitWindowMinutes: number;
  /** Máximo de respostas de aguardando antes de suprimir (default: 2) */
  waitLimitCount: number;
};

export const defaultQuickReplyCooldownConfig: QuickReplyCooldownConfig = {
  cooldownMinutes: 10,
  waitWindowMinutes: 30,
  waitLimitCount: 2,
};

function isWithin(date: Date | null | undefined, ms: number, now: Date) {
  return Boolean(date && now.getTime() - date.getTime() < ms);
}

export function isQuickReplySuppressed(input: {
  templateKey: string;
  ruleKey: string;
  cooldown?: QuickReplyCooldown;
  now?: Date;
  cooldownConfig?: QuickReplyCooldownConfig;
}) {
  const now = input.now ?? new Date();
  const cooldown = input.cooldown;
  const config = input.cooldownConfig ?? defaultQuickReplyCooldownConfig;

  if (!cooldown) return undefined;

  if (
    cooldown.lastTemplateKey === input.templateKey &&
    isWithin(cooldown.lastSentAt, config.cooldownMinutes * 60 * 1000, now)
  ) {
    return "template_cooldown" as const;
  }

  if (input.ruleKey === "waiting_human" || input.ruleKey === "waiting_response") {
    const count = isWithin(cooldown.waitWindowStartedAt, config.waitWindowMinutes * 60 * 1000, now)
      ? cooldown.waitResponseCount
      : 0;
    if (count >= config.waitLimitCount) return "wait_limit" as const;
  }

  return undefined;
}

export function resolveQuickReply(input: QuickReplyInput & { cooldownConfig?: QuickReplyCooldownConfig }): QuickReplyResolution {
  if (parseStartQualification(input.body)) {
    return { resolved: false, intent: "GREETING", ruleKey: "start_qualification", templateKey: null, nextState: "AI_ACTIVE", notifyHuman: false };
  }
  const disabled = new Set(input.disabledRules ?? []);
  const rule = [...quickReplyRules].sort((a, b) => b.priority - a.priority).find((candidate) => !disabled.has(candidate.key) && candidate.resolve(input));
  if (!rule) return { resolved: false, intent: null, ruleKey: null, templateKey: null, notifyHuman: false };
  const suppressed = isQuickReplySuppressed({ templateKey: rule.templateKey, ruleKey: rule.key, cooldown: input.cooldown, now: input.now, cooldownConfig: input.cooldownConfig });
  if (suppressed) return { resolved: true, intent: rule.intent, ruleKey: rule.key, templateKey: rule.templateKey, notifyHuman: rule.intent !== "GREETING", suppressReason: suppressed };
  let nextState: ConversationAutomationState | undefined;
  if (rule.intent === "OPT_OUT" || rule.intent === "WRONG_NUMBER") nextState = "PAUSED";
  else if (rule.intent === "REQUEST_HUMAN") nextState = "WAITING_HUMAN";
  // "Prefiro ligação" during the automated qualification: a broker takes it and calls.
  else if (rule.intent === "REQUEST_CALLBACK" && input.conversationState === "AI_ACTIVE") nextState = "WAITING_HUMAN";
  else if (rule.intent === "GREETING") nextState = "AI_ACTIVE";
  return { resolved: true, intent: rule.intent, ruleKey: rule.key, templateKey: rule.templateKey, nextState, notifyHuman: rule.intent === "REQUEST_HUMAN" || rule.intent === "WAITING_FOR_RESPONSE" || rule.intent === "MEDIA_RECEIVED" || rule.intent === "URGENT_REQUEST" || rule.intent === "REQUEST_CALLBACK" || rule.intent === "HUMAN_ALREADY_CONTACTED" || rule.intent === "WRONG_NUMBER" };
}

/** Resposta a quem pede vaga ou parceria (aprovada pelo Vinicios, 30/11). Sai uma vez por lead. */
export const BROKER_RECRUITMENT_REPLY = "Que bom que você quer trabalhar com a gente! Vou passar seu contato para o time de vagas e parcerias, e eles falam com você por aqui.";
export const BROKER_RECRUITMENT_RULE_KEY = "broker_recruitment";
export const BROKER_RECRUITMENT_TEMPLATE_KEY = "broker_recruitment.handoff";

export function getDefaultQuickReplyTemplates(): Record<string, QuickReplyTemplate> {
  return {
    "human.already_assigned": { ruleKey: "human.already_assigned", templateKey: "human.already_assigned", body: "Recebi sua mensagem, obrigado! O corretor responsável já foi avisado e continua seu atendimento por aqui.", active: true },
    "human.waiting_reminder": { ruleKey: "human.waiting_reminder", templateKey: "human.waiting_reminder", body: "Recebi sua mensagem e já avisei o corretor responsável, que te responde por aqui.", active: true },
    "conversation.returning_lead": { ruleKey: "conversation.returning_lead", templateKey: "conversation.returning_lead", body: "Oi, {{nome}}! Que bom ter você de volta. Vou avisar o corretor que acompanhou seu atendimento.", active: true },
    "greeting.initial": { ruleKey: "greeting.initial", templateKey: "greeting.initial", body: "Oi! Obrigado pelo contato, espero que esteja bem. Vou fazer algumas perguntas rápidas pra preparar seu atendimento.", active: true },
    // {{nome}} and {{resumo}} come from what the customer already told; an empty one disappears with its punctuation.
    "human.requested": { ruleKey: "human.requested", templateKey: "human.requested", body: DEFAULT_HUMAN_REQUEST_TEXT, active: true },
    "faq.price": { ruleKey: "faq.price", templateKey: "faq.price", body: "O valor depende principalmente da idade, da cidade e do tipo de plano. Com essas respostas, o corretor já te manda as opções com preço certinho.", active: true },
    "faq.operators": { ruleKey: "faq.operators", templateKey: "faq.operators", body: "Trabalhamos com as principais operadoras da região, e a gente escolhe com você as que combinam com o seu perfil.", active: true },
    "faq.waiting_period": { ruleKey: "faq.waiting_period", templateKey: "faq.waiting_period", body: "Cada operadora tem suas carências, que variam por plano, e em alguns casos dá pra reduzir. O corretor te explica tudo com calma junto com as opções.", active: true },
    "faq.who": { ruleKey: "faq.who", templateKey: "faq.who", body: "Sou a assistente virtual da corretora e estou organizando seu atendimento pra um corretor especialista te atender.", active: true },
    "opt_out.confirmed": { ruleKey: "opt_out.confirmed", templateKey: "opt_out.confirmed", body: "Tudo bem, respeito sua escolha. Registrei seu pedido e não vou mais enviar mensagens automáticas por aqui. Se precisar, é só chamar.", active: true },
    "wrong_number.confirmed": { ruleKey: "wrong_number.confirmed", templateKey: "wrong_number.confirmed", body: "Desculpa o incômodo, obrigado por avisar. Vou tirar esse número do nosso atendimento.", active: true },
    "media.received": { ruleKey: "media.received", templateKey: "media.received", body: "Recebi, obrigado! Já avisei o corretor responsável pra dar uma olhada com calma.", active: true },
    "broker_recruitment.handoff": { ruleKey: "broker_recruitment.handoff", templateKey: "broker_recruitment.handoff", body: BROKER_RECRUITMENT_REPLY, active: true },
    "message.unclear": { ruleKey: "message.unclear", templateKey: "message.unclear", body: "Não consegui entender essa mensagem, tudo bem. Se preferir falar com uma pessoa, posso passar seu atendimento para um corretor.", active: true },
    "callback.requested": { ruleKey: "callback.requested", templateKey: "callback.requested", body: "Combinado! Já avisei o corretor para te ligar assim que possível.", active: true },
    "urgent.requested": { ruleKey: "urgent.requested", templateKey: "urgent.requested", body: "Entendi, vou avisar o corretor responsável agora mesmo, com prioridade.", active: true },
    "goodbye.confirmed": { ruleKey: "goodbye.confirmed", templateKey: "goodbye.confirmed", body: "Tudo bem, {{nome}}! Quando quiser retomar, é só me chamar por aqui.", active: true },
    "thanks.confirmed": { ruleKey: "thanks.confirmed", templateKey: "thanks.confirmed", body: "Imagina, foi um prazer! Qualquer coisa, é só chamar por aqui.", active: true },
  };
}

/**
 * Former default texts. A tenant row that still holds one was saved without
 * being customized, so the current default applies instead (the old
 * human-request text asked again for the name and the number of people).
 */
const RETIRED_DEFAULT_BODIES: Record<string, readonly string[]> = {
  "human.requested": ["Certo! Estou transferindo seu atendimento para a fila de um corretor especialista agora mesmo. Para agilizar seu atendimento, pode me informar seu nome e para quantas pessoas busca o plano?", "Claro, {{nome}}! Já passei seu atendimento para um corretor especialista com o que você me contou ({{resumo}}). Ele continua a conversa por aqui em instantes."],
  "human.already_assigned": ["Recebi sua mensagem. O corretor responsável já foi avisado e continuará seu atendimento por aqui."],
  "human.waiting_reminder": ["Sua mensagem foi recebida. Reforcei o chamado para o corretor responsável."],
  "conversation.returning_lead": ["Olá novamente. Vou avisar o corretor que acompanhou seu atendimento."],
  "greeting.initial": ["Olá! Vou fazer algumas perguntas rápidas para preparar seu atendimento."],
  "faq.price": ["O valor depende principalmente da idade, da cidade e do tipo de plano. Com essas respostas o corretor já te manda as opções com preço."],
  "faq.operators": ["Trabalhamos com as principais operadoras da região. O corretor vai te mostrar as que melhor atendem o seu perfil."],
  "faq.waiting_period": ["As carências variam por operadora e por plano, e em alguns casos dá para reduzir. O corretor te explica certinho junto com as opções."],
  "faq.who": ["Sou a assistente virtual da corretora e estou preparando seu atendimento para um corretor especialista."],
  "opt_out.confirmed": ["Entendido. Registrei sua solicitação e o atendimento automático será interrompido."],
  "wrong_number.confirmed": ["Entendido. Vou interromper este atendimento e sinalizar o contato para a equipe."],
  "media.received": ["Recebi o arquivo. O corretor responsável foi avisado para verificar."],
  "message.unclear": ["Recebi sua mensagem. Se preferir, posso encaminhar seu atendimento para um corretor."],
  "callback.requested": ["Certo. Vou avisar o corretor para retornar o contato assim que possível."],
  "urgent.requested": ["Entendi a urgência. Vou sinalizar o corretor responsável agora."],
  "goodbye.confirmed": ["Tudo bem. Quando precisar, estaremos por aqui."],
  "thanks.confirmed": ["Por nada! O corretor continua à disposição."],
};

export function isRetiredDefaultBody(ruleKey: string, body: string) {
  return (RETIRED_DEFAULT_BODIES[ruleKey] ?? []).includes(body.trim());
}

export async function loadQuickReplyTemplates(tenantId: string) {
  const rows = await getDatabase().select({ ruleKey: schema.aiQuickReplyTemplates.ruleKey, templateKey: schema.aiQuickReplyTemplates.templateKey, body: schema.aiQuickReplyTemplates.body, active: schema.aiQuickReplyTemplates.active }).from(schema.aiQuickReplyTemplates).where(and(eq(schema.aiQuickReplyTemplates.tenantId, tenantId), eq(schema.aiQuickReplyTemplates.active, true)));
  const templates = getDefaultQuickReplyTemplates();
  for (const row of rows) {
    if (isRetiredDefaultBody(row.ruleKey, row.body)) continue;
    templates[row.ruleKey] = { ruleKey: row.ruleKey, templateKey: row.templateKey, body: row.body, active: row.active };
  }
  return templates;
}

import { z } from "zod";

import { MemoryUpdateSchema, type AiMemoryUpdate } from "./ai-response-schema";
import { redactQualificationContextText } from "./context-analysis";

/**
 * The LLM interpreter of a qualification turn (purpose "qualification_fallback").
 * It runs inside the customer's turn, so it goes through the AI gateway with the
 * fast "interpreter" profile: paid providers, at most five model attempts, 6 s each, then the rule engine
 * answers alone. Every attempt is logged by the gateway; giving up is logged with
 * status "fallback" and the reason, so failures do not hide behind a "success".
 */

export const INTERPRETER_TIMEOUT_MS = 6_000;
export const INTERPRETER_TOTAL_TIMEOUT_MS = 12_000;
export const INTERPRETER_MAX_ATTEMPTS = 5;
export const MAX_INTERPRETER_TURN_MESSAGES = 50;
export const MAX_INTERPRETER_TURN_CHARS = 12_000;
export const RULE_ENGINE_MODEL = "fallback-rule-engine";

/**
 * What the customer meant (qualification turbo, 21/10): an answer, an objection
 * ("já tenho", "tá caro", "agora não", "vou pensar"), a clear refusal, a question.
 * Read in context by the model, never by a word list, so every phrasing is covered.
 */
/** "wrong_place" (09/12/2026, caso Welliingn): a pessoa acha que falou com hospital, SUS, clínica ou a operadora. */
export const interpreterIntentValues = ["answer", "objection", "decline", "question", "recruitment", "wrong_place", "other"] as const;
export type InterpreterIntent = (typeof interpreterIntentValues)[number];

export const interpreterOutputSchema = z.object({
  memoryUpdates: z.array(MemoryUpdateSchema).max(8).default([]),
  confidence: z.number().min(0).max(1).optional(),
  intent: z.enum(interpreterIntentValues).optional().catch(undefined),
  objectionType: z.string().max(40).optional().catch(undefined),
  /** Only for objection/decline: the recovery message written for this customer. */
  reply: z.string().max(700).optional().catch(undefined),
});

const OUTPUT_INSTRUCTION = `
FORMATO DE RESPOSTA: responda APENAS com um JSON válido, sem markdown e sem texto fora dele:
{"memoryUpdates": [{"field": "planType", "value": "familiar", "confidence": 1}], "confidence": 0.9, "intent": "answer"}
"memoryUpdates" lista só fatos que o cliente informou; vazio quando não houver nenhum.
"intent": "answer" (respondeu ou deu dados), "objection" (hesitação ou objeção: já tem plano, preço, não é o momento, vai pensar, desconfiança, quer só informação), "decline" (recusa clara de continuar), "question" (fez uma pergunta), "recruitment" (a pessoa não quer plano: quer trabalhar com a corretora, ser corretor ou vendedor, vaga, parceria, revender ou se credenciar; cliente que só fala do próprio corretor NÃO é recruitment), "wrong_place" (a pessoa acha que está falando com outro tipo de lugar e não procura plano: hospital, posto, SUS, clínica, laboratório, marcar ou saber de exame ou consulta, resultado de exame, atendimento da própria operadora como segunda via, reembolso ou autorização), "other".
Quando "intent" for "objection" ou "decline", preencha "objectionType" (ja_tem_plano, preco, momento, pensar, desconfianca, sem_interesse, outro) e "reply": uma mensagem curta (até 3 frases, português do Brasil de WhatsApp, sem travessão, sem emojis). Primeiro acolha ("entendo", "faz sentido"), sem culpar o cliente e sem "infelizmente" nem "lamento". Depois pergunte o motivo com uma pergunta só e ofereça pelo menos dois caminhos concretos (comparar com o plano atual, cotar para outra pessoa da família, falar por ligação, voltar em outro momento). Não prometa preço, desconto, cobertura, privacidade nem prazo de retorno.
Quando "intent" for "wrong_place", preencha "reply": até 3 frases, português do Brasil de WhatsApp, sem travessão, sem emojis, sem "infelizmente" nem "lamento". Diga quem fala (a corretora de planos de saúde do contexto, que ajuda a escolher e contratar plano de saúde), diga com gentileza o que ela não faz no caso da pessoa (não é hospital nem clínica, não atende pelo SUS, não marca nem informa exame ou consulta; para o SUS, o caminho é a unidade de saúde ou a secretaria de saúde da cidade) e ofereça cotar um plano de saúde de baixo custo, com uma pergunta só no fim (ex.: "Quer que eu veja as opções mais em conta pra você?"). Não invente preço nem cobertura e não repita a pergunta pendente da qualificação.`;

export function buildInterpreterMessages(input: {
  prompt: string;
  memoryContext?: string;
  leadName?: string | null;
  leadType?: string | null;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
}) {
  const redact = (value: string) => redactQualificationContextText(value, input.leadName);
  const redactedName = input.leadName ? redactQualificationContextText(input.leadName, input.leadName) : null;
  const system = [
    redact(input.prompt),
    redact(input.memoryContext ?? ""),
    `Contexto do Lead: Nome: ${redactedName || "Não informado"}, Tipo: ${input.leadType || "Não definido"}.`,
    OUTPUT_INSTRUCTION,
  ].filter(Boolean).join("\n\n");
  const lastAssistantIndex = input.messages.reduce((lastIndex, message, index) => message.role === "assistant" ? index : lastIndex, -1);
  const currentTurn = input.messages.slice(lastAssistantIndex + 1, undefined).slice(-MAX_INTERPRETER_TURN_MESSAGES)
    .map((message) => ({ role: message.role, content: redact(message.content) }));
  let remainingTurnChars = MAX_INTERPRETER_TURN_CHARS;
  const boundedCurrentTurn: typeof currentTurn = [];
  for (let index = currentTurn.length - 1; index >= 0 && remainingTurnChars > 0; index -= 1) {
    const message = currentTurn[index]!;
    const content = message.content.slice(0, remainingTurnChars);
    boundedCurrentTurn.unshift({ ...message, content });
    remainingTurnChars -= content.length;
  }
  const priorContext = lastAssistantIndex >= 0
    ? input.messages.slice(0, lastAssistantIndex + 1).slice(-12).map((message) => ({ role: message.role, content: redact(message.content) }))
    : [];
  const turnContext = [...priorContext, ...boundedCurrentTurn];
  return [
    { role: "system" as const, content: system },
    ...turnContext,
  ];
}

export type InterpreterResult = {
  ok: boolean;
  memoryUpdates: AiMemoryUpdate[];
  intent?: InterpreterIntent;
  objectionType?: string;
  reply?: string;
  modelUsed: string;
  latencyMs: number;
  attempts: number;
  error?: string;
};

export async function interpretQualificationTurn(input: {
  tenantId: string;
  conversationId: string;
  leadId?: string | null;
  sourceMessageId?: string | null;
  prompt: string;
  memoryContext?: string;
  leadName?: string | null;
  leadType?: string | null;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
}): Promise<InterpreterResult> {
  const startedAt = Date.now();
  const [{ runGateway }, { logAiUsage }] = await Promise.all([
    import("@/features/ai-gateway/gateway"),
    import("./ai-usage-log"),
  ]);
  let result: Awaited<ReturnType<typeof runGateway<z.infer<typeof interpreterOutputSchema>>>> | null = null;
  let thrown: string | undefined;
  try {
    result = await runGateway({
      profile: "interpreter",
      purpose: "qualification_fallback",
      tenantId: input.tenantId,
      // One limiter bucket per conversation: the tenant-wide traffic must not be throttled.
      userId: `conversation:${input.conversationId}`,
      conversationId: input.conversationId,
      leadId: input.leadId ?? null,
      sourceMessageId: input.sourceMessageId ?? null,
      // The customer's conversation: only paid models that do not train on it (LGPD art. 11).
      sensitive: true,
      temperature: 0,
      maxTokens: 1_000,
      timeoutMs: INTERPRETER_TIMEOUT_MS,
      totalTimeoutMs: INTERPRETER_TOTAL_TIMEOUT_MS,
      maxAttempts: INTERPRETER_MAX_ATTEMPTS,
      retryAnthropicHaikuOnTransient: true,
      schema: interpreterOutputSchema,
      messages: buildInterpreterMessages(input),
    });
  } catch (error) {
    thrown = error instanceof Error ? error.message : "unknown_error";
  }

  const latencyMs = Date.now() - startedAt;
  if (result?.ok) {
    return {
      ok: true,
      memoryUpdates: result.value.memoryUpdates,
      intent: result.value.intent,
      objectionType: result.value.objectionType,
      reply: result.value.reply?.replace(/\s*[—–]\s*/g, ", ").trim() || undefined,
      modelUsed: `${result.model.provider}/${result.model.model}`,
      latencyMs,
      attempts: result.attempts,
    };
  }
  const error = thrown ?? (result ? [result.reason, result.lastError].filter(Boolean).join(": ") : "unknown_error");
  await logAiUsage({
    tenantId: input.tenantId,
    purpose: "qualification_fallback",
    model: RULE_ENGINE_MODEL,
    startedAt,
    success: false,
    status: "fallback",
    error,
    conversationId: input.conversationId,
    leadId: input.leadId ?? null,
    sourceMessageId: input.sourceMessageId ?? null,
  });
  return { ok: false, memoryUpdates: [], modelUsed: RULE_ENGINE_MODEL, latencyMs, attempts: result?.attempts ?? 0, error };
}

/**
 * Second opinion on what the rules read from a longer message (case Edivaldo, 21/10:
 * "tenho 63 anos ... tenho 63 anos" became "2 pessoas, 63 e 63"). The model only
 * confirms or corrects age, number of people and plan type; giving up keeps the rules.
 */
export const VERIFIABLE_FIELDS = ["age", "numberOfLives", "planType"] as const;
export type VerifiableField = (typeof VERIFIABLE_FIELDS)[number];

const verificationSchema = z.object({
  correct: z.boolean().catch(true),
  corrections: z.array(z.object({
    field: z.enum(VERIFIABLE_FIELDS),
    value: z.string().max(80).nullable(),
  })).max(3).catch([]),
});

/** Worth a check: a longer sentence, or more than one number. Short answers ("35") are trusted. */
export function shouldVerifyExtraction(message: string) {
  const numbers = message.match(/\d+/g)?.length ?? 0;
  return message.trim().length >= 25 || numbers >= 2;
}

export async function verifyExtractedFacts(input: {
  tenantId: string;
  conversationId: string;
  leadId?: string | null;
  sourceMessageId?: string | null;
  message: string;
  lastQuestion?: string | null;
  leadName?: string | null;
  facts: Partial<Record<VerifiableField, string>>;
}): Promise<{ ok: boolean; corrections: Array<{ field: VerifiableField; value: string | null }>; model: string }> {
  const { runGateway } = await import("@/features/ai-gateway/gateway");
  const system = [
    "Você confere fatos que regras automáticas leram da mensagem de um cliente numa qualificação de plano de saúde.",
    "Corrija só o que estiver errado e nada mais:",
    "- age: idades das pessoas do plano, separadas por vírgula, uma por pessoa. A mesma pessoa repetindo a própria idade conta uma vez.",
    "- numberOfLives: quantas pessoas entram no plano (número inteiro).",
    "- planType: individual, familiar ou empresarial.",
    "Use value null para remover um fato que a mensagem não informa. Não invente dados.",
    'Responda APENAS com JSON: {"correct": true, "corrections": []} ou {"correct": false, "corrections": [{"field": "numberOfLives", "value": "1"}]}',
  ].join("\n");
  const redact = (value: string) => redactQualificationContextText(value, input.leadName);
  const user = [
    input.lastQuestion ? `Pergunta feita ao cliente: "${redact(input.lastQuestion)}"` : "",
    `Mensagem do cliente: "${redact(input.message).slice(0, 600)}"`,
    `Fatos lidos pelas regras: ${redact(JSON.stringify(input.facts))}`,
  ].filter(Boolean).join("\n");
  try {
    const result = await runGateway({
      profile: "interpreter",
      purpose: "qualification_verification",
      tenantId: input.tenantId,
      userId: `conversation:${input.conversationId}`,
      conversationId: input.conversationId,
      leadId: input.leadId ?? null,
      sourceMessageId: input.sourceMessageId ?? null,
      // The customer's conversation: only paid models that do not train on it (LGPD art. 11).
      sensitive: true,
      temperature: 0,
      maxTokens: 200,
      timeoutMs: INTERPRETER_TIMEOUT_MS,
      totalTimeoutMs: INTERPRETER_TOTAL_TIMEOUT_MS,
      maxAttempts: INTERPRETER_MAX_ATTEMPTS,
      schema: verificationSchema,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    });
    if (!result.ok) return { ok: false, corrections: [], model: RULE_ENGINE_MODEL };
    return { ok: true, corrections: result.value.correct ? [] : result.value.corrections, model: `${result.model.provider}/${result.model.model}` };
  } catch {
    return { ok: false, corrections: [], model: RULE_ENGINE_MODEL };
  }
}

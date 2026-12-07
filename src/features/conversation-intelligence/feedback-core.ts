/**
 * Treinamento ativo da IA de atendimento, fase 1 (07/12/2026): cada vez que uma pessoa desfaz, recusa ou
 * aceita uma decisão da IA, fica guardado o que a IA disse, o que a pessoa decidiu e por quê. É a base dos
 * exemplos, da fila de revisão e dos testes das próximas fases.
 */
export const AI_FEEDBACK_REASONS = [
  { value: "current_plan_payment", label: "Era pagamento do plano atual" },
  { value: "current_plan_document", label: "Era contrato ou documento do plano atual" },
  { value: "price_question", label: "Só perguntou preço ou cotação" },
  { value: "not_closing_yet", label: "Ainda não está fechando" },
  { value: "wrong_stage", label: "Etapa errada por outro motivo" },
  { value: "other", label: "Outro motivo" },
] as const;

export type AiFeedbackReason = (typeof AI_FEEDBACK_REASONS)[number]["value"];
/** undone: desfez a mudança automática · rejected: recusou a sugestão · accepted: aceitou a sugestão. */
export type AiFeedbackDecision = "undone" | "rejected" | "accepted" | "reviewed_right" | "reviewed_wrong";

const REASON_VALUES = new Set<string>(AI_FEEDBACK_REASONS.map((reason) => reason.value));

/** Motivo vindo da tela: só os da lista; texto livre curto e sem quebra de linha. */
export function parseAiFeedbackInput(input: unknown): { reasonCode: AiFeedbackReason | null; note: string | null } {
  if (!input || typeof input !== "object") return { reasonCode: null, note: null };
  const raw = input as { reasonCode?: unknown; note?: unknown };
  const reasonCode = typeof raw.reasonCode === "string" && REASON_VALUES.has(raw.reasonCode) ? raw.reasonCode as AiFeedbackReason : null;
  const note = typeof raw.note === "string" ? raw.note.replace(/\s+/g, " ").trim().slice(0, 300) || null : null;
  return { reasonCode, note };
}

type Details = Record<string, any>;

/** O que a IA tinha decidido, tirado do lead no momento da correção (sem a conversa: ela é relida depois). */
export function aiDecisionSnapshot(details: Details, kind: "move" | "suggestion") {
  const assessment = details.aiIntelligence ?? {};
  const policy = details.aiPolicyResult ?? {};
  const move = details.aiLastAutoMove ?? {};
  const sale = details.aiSaleDetected ?? null;
  return {
    aiFromStatus: (kind === "move" ? move.fromStatus : policy.fromStatus) ?? null,
    aiTargetStatus: (kind === "move" ? move.toStatus : policy.targetStatus) ?? null,
    aiConfidence: typeof (kind === "move" ? move.confidence : policy.confidence) === "number" ? (kind === "move" ? move.confidence : policy.confidence) : null,
    aiReason: (assessment.statusReason || policy.reason || sale?.reason || null) as string | null,
    aiEvidence: [...(Array.isArray(assessment.evidence) ? assessment.evidence : []), ...(Array.isArray(sale?.evidence) ? sale.evidence : [])].filter((item) => typeof item === "string").slice(0, 8) as string[],
    aiStage: (assessment.conversationStage ?? null) as string | null,
    aiSummary: (assessment.summary ?? null) as string | null,
    aiAnalyzedAt: (details.aiLastAnalyzedAt ?? null) as string | null,
    secondOpinion: details.aiSecondOpinion ?? null,
  };
}

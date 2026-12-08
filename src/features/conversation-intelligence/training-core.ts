/**
 * Treinamento ativo da IA de atendimento, fase 2 (07/12/2026). Funções puras:
 * - que decisões da IA entram na fila de revisão (aprendizado ativo: onde ela mais pode errar);
 * - como as correções viram exemplos dentro da leitura da IA (aprendizado por exemplos).
 */
import { AI_FEEDBACK_REASONS } from "./feedback-core";

/** Etapas caras: um erro aqui avisa corretor e direção ("em fechamento", "venda"). */
export const HIGH_STAKES_TARGETS: ReadonlySet<string> = new Set(["documentation_pending", "under_analysis", "converted"]);
/** Fração das mudanças comuns que vai para auditoria, para achar erro mesmo quando a IA estava segura. */
export const ROUTINE_AUDIT_RATE = 0.05;

/** Quem revisa a IA: diretor (empresa) e gestor de unidade (os leads dele). Marketing e financeiro não. */
export function canReviewAi(role: string, jobTitle?: string | null) {
  if (role === "director") return true;
  return role === "manager" && !(jobTitle === "marketing" || jobTitle === "finance");
}

export type ReviewTrigger = "high_stakes_move" | "second_opinion_disagreed" | "routine_audit" | "conversation_request";

export const REVIEW_TRIGGER_LABEL: Record<ReviewTrigger, string> = {
  high_stakes_move: "A IA moveu para fechamento ou venda",
  second_opinion_disagreed: "As duas leituras da IA discordaram",
  routine_audit: "Conferência por amostra",
  conversation_request: "Aberto pela conversa",
};

/** Por que esta análise vai para revisão, ou null. A ordem é a da importância. */
export function decideReviewTrigger(input: {
  autoMovedTo: string | null;
  secondOpinion: { agree: boolean } | null;
  random: number;
}): ReviewTrigger | null {
  if (input.secondOpinion && !input.secondOpinion.agree) return "second_opinion_disagreed";
  if (input.autoMovedTo && HIGH_STAKES_TARGETS.has(input.autoMovedTo)) return "high_stakes_move";
  if (input.autoMovedTo && input.random < ROUTINE_AUDIT_RATE) return "routine_audit";
  return null;
}

export type TrainingExample = {
  decision: string;
  reasonCode: string | null;
  reasonNote: string | null;
  aiTargetStatus: string | null;
  aiReason: string | null;
  aiEvidence: readonly string[];
  correctStatus: string | null;
  createdAt: Date;
};

const REASON_LABEL = new Map<string, string>(AI_FEEDBACK_REASONS.map((reason) => [reason.value, reason.label]));
const MAX_EXAMPLES = 8;
const MAX_POSITIVE = 2;

/**
 * Escolhe os exemplos: primeiro os erros com motivo (um de cada motivo antes de repetir), depois poucos
 * acertos, sempre os mais recentes. Assim a IA vê a variedade de erros, não só o mais comum.
 */
export function pickTrainingExamples(rows: readonly TrainingExample[]): TrainingExample[] {
  const sorted = [...rows].sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
  const mistakes = sorted.filter((row) => row.decision !== "accepted" && row.decision !== "reviewed_right" && (row.reasonCode || row.reasonNote || row.correctStatus));
  const hits = sorted.filter((row) => row.decision === "accepted" || row.decision === "reviewed_right");
  const picked: TrainingExample[] = [];
  const seenReasons = new Set<string>();
  for (const row of mistakes) {
    const key = row.reasonCode ?? "sem_motivo";
    if (seenReasons.has(key)) continue;
    seenReasons.add(key);
    picked.push(row);
  }
  for (const row of mistakes) {
    if (picked.length >= MAX_EXAMPLES - MAX_POSITIVE) break;
    if (!picked.includes(row)) picked.push(row);
  }
  for (const row of hits.slice(0, MAX_POSITIVE)) picked.push(row);
  return picked.slice(0, MAX_EXAMPLES);
}

/** Bloco do prompt com os casos já corrigidos pela empresa. Trechos passam pela máscara antes. */
export function formatTrainingExamples(examples: readonly TrainingExample[], statusLabel: (status: string) => string, mask: (text: string) => string): string {
  if (!examples.length) return "";
  const lines = examples.map((example, index) => {
    const target = example.aiTargetStatus ? statusLabel(example.aiTargetStatus) : "outra etapa";
    const quotes = example.aiEvidence.slice(0, 2).map((quote) => `"${mask(quote).slice(0, 160)}"`).join(" · ");
    const why = example.aiReason ? ` porque "${mask(example.aiReason).slice(0, 160)}"` : "";
    const base = `${index + 1}. A IA marcou ${target}${why}${quotes ? `. Trechos: ${quotes}` : ""}.`;
    if (example.decision === "accepted" || example.decision === "reviewed_right") return `${base} A equipe confirmou: estava certo.`;
    const reason = example.reasonCode ? REASON_LABEL.get(example.reasonCode) ?? example.reasonCode : null;
    const note = example.reasonNote ? ` (${mask(example.reasonNote).slice(0, 160)})` : "";
    const fix = example.correctStatus ? ` A etapa certa era ${statusLabel(example.correctStatus)}.` : "";
    return `${base} A equipe corrigiu: ERRADO${reason ? `, ${reason.toLowerCase()}` : ""}${note}.${fix}`;
  });
  return `\n\nCasos já corrigidos pela equipe desta empresa (aprenda com eles; não repita os erros marcados como ERRADO):\n${lines.join("\n")}`;
}

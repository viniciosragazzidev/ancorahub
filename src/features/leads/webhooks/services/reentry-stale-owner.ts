/**
 * A contact who sends a new form while their broker left the lead stalled
 * (no progress for longer than the company's "lead parado" days) goes back to
 * the queue and is distributed again, instead of staying with that broker.
 */
export type ReentryOwnerState = {
  corretorId: string | null;
  status: string | null;
  stageEnteredAt: Date | null;
  assignedAt: Date | null;
};

const CLOSED_STATUSES = new Set(["converted", "lost"]);

export function parseStagnantDays(value: string | null | undefined): number {
  return Math.max(1, Number.parseInt(value ?? "", 10) || 3);
}

export function isStaleOwnerOnReentry(lead: ReentryOwnerState, now: Date, stagnantDays: number): boolean {
  if (!lead.corretorId) return false;
  if (CLOSED_STATUSES.has(lead.status ?? "")) return false;
  const since = lead.stageEnteredAt ?? lead.assignedAt;
  if (!since) return false;
  return now.getTime() - since.getTime() > stagnantDays * 24 * 60 * 60 * 1000;
}

/**
 * O que acontece com o lead que chega repetido (07/12/2026):
 * - post_sale_check: já está com um corretor (que não deixou o lead parado) e ainda em Distribuído ou
 *   Em atendimento: o pós-venda pergunta ao cliente se o corretor entrou em contato;
 * - requalify_same_queue: baixa aptidão e nunca distribuído: entra na qualificação de novo, na fila em que já estava;
 * - default: o de sempre (nota no lead, troca de fila enquanto não tem corretor, redistribuição do lead parado).
 * Quem volta escrevendo no WhatsApp não passa por aqui: a mensagem já segue a R0 ou a retomada do lead frio.
 */
export type ReentryPath = "post_sale_check" | "requalify_same_queue" | "default";

const POST_SALE_CHECK_STATUSES = new Set(["distributed", "in_contact"]);

export function decideReentryPath(input: {
  fromWhatsAppMessage: boolean;
  skipAi: boolean;
  corretorId: string | null;
  staleOwner: boolean;
  status: string | null;
  qualificationStatus: string | null;
  qualificationState: string | null;
}): ReentryPath {
  if (input.fromWhatsAppMessage) return "default";
  if (CLOSED_STATUSES.has(input.status ?? "")) return "default";
  if (input.corretorId) {
    return !input.staleOwner && POST_SALE_CHECK_STATUSES.has(input.status ?? "") ? "post_sale_check" : "default";
  }
  if (input.skipAi) return "default";
  return input.qualificationStatus === "cold" && input.qualificationState !== "IN_PROGRESS" ? "requalify_same_queue" : "default";
}

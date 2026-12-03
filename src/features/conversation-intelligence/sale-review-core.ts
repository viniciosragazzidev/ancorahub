/**
 * Reavaliação dos convertidos (03/12, pedido do Vinicios): a Christiane Moté virou Convertido porque disse "só paguei
 * uma mensalidade" do plano antigo. Cada lead Convertido sem venda registrada é relido por inteiro pela IA, que diz se
 * ESTA venda aconteceu e cita o trecho. Sem trecho real que prove, o que a IA converteu volta para a etapa anterior;
 * o que uma pessoa marcou fica e entra na lista para conferir. Regras puras, sem I/O.
 */
import { z } from "zod";

import { saleEvidenceProven, validateSaleEvidence, type SaleEvidenceMessage, type ValidatedEvidence } from "./sale-detection-core";

export const SaleReviewSchema = z.object({
  verdict: z.enum(["sold", "not_sold", "unclear"]).catch("unclear"),
  reason: z.string().trim().max(600).catch(""),
  evidence: z.array(z.string()).catch([]).transform((items) => items.map((item) => item.trim().slice(0, 300)).filter(Boolean).slice(0, 3)),
});
export type SaleReview = z.infer<typeof SaleReviewSchema>;

export const SALE_REVIEW_SYSTEM_PROMPT = `Você confere vendas de plano de saúde de uma corretora. O lead foi marcado como Convertido (venda fechada) e você decide, lendo a conversa INTEIRA do WhatsApp, se a venda do plano que o corretor está vendendo nesta conversa realmente aconteceu.

Conta como venda feita ("sold") só com prova explícita desta venda: o cliente diz que pagou a adesão, o boleto ou a primeira mensalidade DESTE plano novo (ou envia o comprovante logo depois de o corretor pedir esse pagamento); o corretor diz que a proposta foi transmitida ou implantada na operadora; entrevista médica APROVADA pela operadora (só ter feito a entrevista não basta); carteirinha ou número da proposta emitido.

NÃO conta, e a resposta é "not_sold":
- pagamento, boleto, mensalidade ou carteirinha de plano antigo ou atual do cliente, de outra operadora ou de outra corretora, carência, aproveitamento ou portabilidade (ex.: "não terei aproveitamento porque só paguei uma mensalidade" fala do plano antigo);
- palavra solta ("paguei", "boleto", "fechado") fora desse contexto, intenção ("quero fechar", "vou pagar"), cotação, proposta só preenchida ou documentos ainda sendo enviados;
- quando, depois da suposta prova, o cliente diz que vai esperar, desistiu, vai pensar ou ainda falta algo para fechar.

Use "unclear" quando a conversa não permite saber (ex.: áudios sem texto no momento decisivo).

Responda só JSON: {"verdict": "sold|not_sold|unclear", "reason": "uma ou duas frases em português", "evidence": ["Cliente: trecho copiado palavra por palavra" ou "Corretor: ..."]}. Em evidence copie no máximo 3 trechos LITERAIS da conversa que provam a venda; se não for "sold", deixe evidence vazio.`;

export type ReviewTranscriptMessage = { sender: "customer" | "broker" | "system"; text: string; at: Date };

const TRANSCRIPT_MESSAGES = 300;
const MESSAGE_CHARS = 500;

function stamp(value: Date) {
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(value);
}

/** A conversa em ordem, as últimas 300 mensagens, com a hora e quem falou; marca quando o lead virou Convertido. */
export function buildSaleReviewTranscript(input: { leadName: string; convertedAt: Date | null; messages: readonly ReviewTranscriptMessage[] }) {
  const messages = input.messages.filter((message) => message.text.trim() && message.text.trim() !== "[text]").slice(-TRANSCRIPT_MESSAGES);
  const lines: string[] = [];
  let marked = false;
  for (const message of messages) {
    if (!marked && input.convertedAt && message.at.getTime() > input.convertedAt.getTime()) {
      lines.push(`--- ${stamp(input.convertedAt)}: o lead foi marcado como Convertido aqui ---`);
      marked = true;
    }
    const who = message.sender === "customer" ? "Cliente" : message.sender === "broker" ? "Corretor" : "Sistema";
    const text = message.text.replace(/\s+/g, " ").trim();
    lines.push(`[${stamp(message.at)}] ${who}: ${text.length > MESSAGE_CHARS ? `${text.slice(0, MESSAGE_CHARS)}...` : text}`);
  }
  if (!marked && input.convertedAt) lines.push(`--- ${stamp(input.convertedAt)}: o lead foi marcado como Convertido aqui ---`);
  return `Lead: ${input.leadName}\n\nConversa:\n${lines.join("\n")}`;
}

export type SaleReviewOutcome = "confirmed" | "no_proof" | "error";
export type SaleReviewAction = "kept" | "reverted" | "would_revert" | "check_by_hand" | "skipped";

/**
 * Decide o que fazer: venda só fica confirmada quando a IA diz "sold" E o trecho citado existe na conversa e prova.
 * Sem prova: o que a IA converteu volta (ou voltaria, na prévia); o que uma pessoa marcou fica para conferir.
 */
export function decideSaleReview(input: {
  review: SaleReview | null;
  messages: readonly SaleEvidenceMessage[];
  convertedBy: "ai" | "person" | "system" | null;
  apply: boolean;
}): { outcome: SaleReviewOutcome; action: SaleReviewAction; validated: ValidatedEvidence[] } {
  if (!input.review) return { outcome: "error", action: "skipped", validated: [] };
  const validated = input.review.verdict === "sold" ? validateSaleEvidence(input.review.evidence, input.messages) : [];
  if (input.review.verdict === "sold" && saleEvidenceProven(validated)) return { outcome: "confirmed", action: "kept", validated };
  if (input.convertedBy === "ai") return { outcome: "no_proof", action: input.apply ? "reverted" : "would_revert", validated };
  return { outcome: "no_proof", action: "check_by_hand", validated };
}

/** Para onde volta o lead que a IA converteu sem prova: a etapa de antes da conversão; Negociação se não houver. */
export function revertTarget(fromStatus: string | null | undefined) {
  if (!fromStatus || fromStatus === "converted" || fromStatus === "lost") return "negotiation";
  return fromStatus;
}

// ─── Reavaliação do fechamento (03/12) ───────────────────────────────

/**
 * closing: está mesmo em fechamento. earlier: ainda cotando ou negociando. sold: a conversa já prova a venda.
 * gave_up: desistiu, vai esperar ou fechou com outro. unclear: não dá para saber.
 */
export const ClosingReviewSchema = z.object({
  verdict: z.enum(["closing", "earlier", "sold", "gave_up", "unclear"]).catch("unclear"),
  reason: z.string().trim().max(600).catch(""),
  evidence: z.array(z.string()).catch([]).transform((items) => items.map((item) => item.trim().slice(0, 300)).filter(Boolean).slice(0, 3)),
});
export type ClosingReview = z.infer<typeof ClosingReviewSchema>;

export const CLOSING_REVIEW_SYSTEM_PROMPT = `Você confere o funil de uma corretora de plano de saúde. O lead está numa etapa de fechamento (Documentação pendente ou Em análise) e você decide, lendo a conversa INTEIRA do WhatsApp, se ele está mesmo em fechamento.

Está em fechamento ("closing") quando o cliente já decidiu contratar o plano oferecido nesta conversa e o processo começou: está enviando ou já enviou os documentos pedidos, a proposta foi preenchida ou assinada, a proposta está em análise na operadora, ou a entrevista médica está marcada ou foi feita e aguarda resultado.

Responda:
- "earlier" quando ainda é cotação ou negociação: comparando planos, pedindo valores, tirando dúvidas, pedindo a lista de documentos sem decidir, ou palavras soltas ("documento", "fechar", "boleto") sem decisão real de contratar este plano. Falar do plano antigo ou atual do cliente não é fechamento.
- "sold" quando já há prova desta venda: pagamento da adesão ou do primeiro boleto deste plano, proposta transmitida ou implantada, entrevista aprovada pela operadora, carteirinha ou número da proposta emitido.
- "gave_up" quando o cliente desistiu, disse que vai esperar ou adiar, fechou com outra corretora ou operadora, ou parou de responder depois de dizer que não ia seguir.
- "unclear" quando a conversa não permite saber (ex.: áudios sem texto no momento decisivo).

Responda só JSON: {"verdict": "closing|earlier|sold|gave_up|unclear", "reason": "uma ou duas frases em português", "evidence": ["Cliente: trecho copiado palavra por palavra" ou "Corretor: ..."]}. Em evidence copie até 3 trechos LITERAIS que sustentam a decisão.`;

export type ClosingReviewAction = "kept" | "reverted" | "would_revert" | "check_by_hand" | "skipped";

/**
 * Fechamento confirmado fica. "earlier" no que a IA moveu volta para a etapa de antes; no que uma pessoa moveu, vai para
 * conferir. Venda ou desistência nunca mudam sozinhas: a pessoa registra a venda ou marca perdido.
 */
export function decideClosingReview(input: { review: ClosingReview | null; movedBy: "ai" | "person" | "system" | null; apply: boolean }): ClosingReviewAction {
  if (!input.review) return "skipped";
  if (input.review.verdict === "closing" || input.review.verdict === "unclear") return "kept";
  if (input.review.verdict === "earlier" && input.movedBy === "ai") return input.apply ? "reverted" : "would_revert";
  return "check_by_hand";
}

const CLOSING_STAGES = new Set(["documentation_pending", "under_analysis", "converted", "lost"]);

/** Para onde volta quem a IA pôs no fechamento cedo demais: a etapa de antes, se não for de fechamento; senão Negociação. */
export function closingRevertTarget(fromStatus: string | null | undefined) {
  if (!fromStatus || CLOSING_STAGES.has(fromStatus) || fromStatus === "new" || fromStatus === "distributed") return "negotiation";
  return fromStatus;
}

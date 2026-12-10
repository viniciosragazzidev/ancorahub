import type { AutoRuleKey } from "./auto-rules";
import type { PostSaleAnswers } from "./conversation-rules";
import { postSalePackTemplate, type PostSaleTouch } from "./template-pack";

/**
 * C1, confirmação de contato conforme a etapa (10/12/2026, plano 2026-12-10, seção 2). A mensagem nova já faz a
 * pergunta (sem "posso fazer duas perguntas?"), então a pesquisa nasce na etapa do roteiro que responde a ela e o
 * motor de conversa de sempre segue dali: opt-out, número errado, reclamação, troca de corretor, sem repetir pergunta.
 */

export type C1Touch = Extract<PostSaleTouch, "C1_contato" | "C1_cotacao" | "C1_negociacao">;
/** Toques que abrem a conversa já com a pergunta: C1 por etapa e C2 (fechamento). */
export type OpeningTouch = C1Touch | "C2";

/** Pergunta da decisão, igual na C1 de negociação e na C2: o roteiro é o mesmo. */
export const CLOSING_DECISION_QUESTION = "Como está a contratação: já contratou, ainda está em andamento ou desistiu?";

/** Etapas em fechamento: não recebem C1 (a confirmação de fechamento cuida delas). */
export const CLOSING_STATUSES = ["documentation_pending", "under_analysis"] as const;

export function c1TouchForStatus(status: string): C1Touch | null {
  if ((CLOSING_STATUSES as readonly string[]).includes(status)) return null;
  if (status === "quote_sent") return "C1_cotacao";
  if (status === "negotiation" || status === "awaiting_reply") return "C1_negociacao";
  return "C1_contato";
}

/** Onde a conversa começa: roteiro (R1 ou R2), etapa e a pergunta que a mensagem fez. */
export function touchOpeningState(touch: OpeningTouch, broker: string): { script: AutoRuleKey; step: number; question: string } {
  if (touch === "C1_cotacao") return { script: "R2", step: 1, question: `Você chegou a receber a cotação de ${broker}?` };
  // Negociação e fechamento perguntam a mesma coisa e seguem o roteiro da C2 (10/12/2026).
  if (touch === "C1_negociacao" || touch === "C2") return { script: "C2", step: 1, question: CLOSING_DECISION_QUESTION };
  return { script: "R1", step: 1, question: `Você conseguiu falar com ${broker}?` };
}

/** Texto da mensagem nos números WAHA (sem botão): o mesmo do modelo Meta, com as variáveis preenchidas. */
export function renderTouchText(touch: PostSaleTouch, values: { lead: string; company: string; broker: string }) {
  return postSalePackTemplate(touch).body
    .replace(/\{\{1\}\}/g, values.lead)
    .replace(/\{\{2\}\}/g, values.company)
    .replace(/\{\{3\}\}/g, values.broker);
}

function plain(text: string) {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[.!?]+$/g, "").trim();
}

/**
 * Toque num botão do modelo: resposta exata e sem ambiguidade, então vale direto (a IA não precisa adivinhar).
 * Texto livre devolve null e segue a leitura normal.
 */
export function touchButtonAnswer(touch: PostSaleTouch, text: string): PostSaleAnswers | null {
  const value = plain(text);
  const is = (label: string) => value === plain(label);
  // Botão "Agora não" do lembrete: encerra com educação, sem insistir e sem opt-out.
  if (is("Agora não")) return { contactStatus: "declined" };
  switch (touch) {
    case "C1_contato":
      if (is("Sim, já falaram")) return { contacted: true, contactStatus: "talked_ok" };
      if (is("Ainda não")) return { contacted: false, contactStatus: "no_contact" };
      if (is("Não preciso mais")) return { closed: "no", wantsHelp: false };
      return null;
    case "C1_cotacao":
      if (is("Recebi, está clara")) return { contacted: true, receivedQuote: true };
      if (is("Não recebi")) return { receivedQuote: false };
      if (is("Tenho uma dúvida")) return { contacted: true, receivedQuote: true, wantsHelp: true };
      return null;
    case "C1_negociacao":
    case "C2":
      if (is("Ainda decidindo") || is("Ainda em andamento")) return { contacted: true, closed: "deciding" };
      if (is("Já contratei")) return { contacted: true, closed: "yes" };
      if (is("Desisti")) return { contacted: true, closed: "no" };
      return null;
    default:
      return null;
  }
}

/** Lê o toque guardado na pesquisa (`answers.auto.touch`). */
export function readSurveyTouch(answers: unknown): { touch: PostSaleTouch; script: AutoRuleKey | null } | null {
  const auto = answers && typeof answers === "object" ? (answers as { auto?: { touch?: unknown; script?: unknown } }).auto : undefined;
  if (!auto || typeof auto.touch !== "string") return null;
  const script = auto.script === "R1" || auto.script === "R2" || auto.script === "C2" ? auto.script : null;
  return { touch: auto.touch as PostSaleTouch, script };
}

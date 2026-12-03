import { describe, expect, it } from "vitest";

import { SaleReviewSchema, buildSaleReviewTranscript, closingRevertTarget, decideClosingReview, decideSaleReview, revertTarget } from "./sale-review-core";

// Trecho real da Christiane Moté (03/12): "paguei" era do plano antigo e ela decidiu esperar o ano virar.
const christiane = [
  { sender: "customer" as const, text: "Então , cheguei a fazer o plano UNIMED mas muitos médicos e hospitais não estão mais credenciados ...", at: new Date("2026-11-18T20:54:00-03:00") },
  { sender: "broker" as const, text: "A promoção de desconto na Amil realmente encerra hoje", at: new Date("2026-11-30T15:59:00-03:00") },
  { sender: "customer" as const, text: "Não terei aproveitamento porque só paguei uma mensalidade.", at: new Date("2026-11-30T19:48:00-03:00") },
  { sender: "customer" as const, text: "Então , não vou fazer agora , vou esperar o ano virar ...", at: new Date("2026-12-01T17:50:00-03:00") },
];

describe("reavaliação dos convertidos", () => {
  it("IA converteu e a conversa não prova: volta na aplicação, só lista na prévia", () => {
    const review = { verdict: "not_sold" as const, reason: "Pagamento era do plano antigo da Unimed.", evidence: [] };
    expect(decideSaleReview({ review, messages: christiane, convertedBy: "ai", apply: false })).toMatchObject({ outcome: "no_proof", action: "would_revert" });
    expect(decideSaleReview({ review, messages: christiane, convertedBy: "ai", apply: true })).toMatchObject({ outcome: "no_proof", action: "reverted" });
  });

  it("'sold' com trecho que não está na conversa ou não prova não confirma", () => {
    const invented = { verdict: "sold" as const, reason: "", evidence: ["Cliente: paguei a adesão da Amil"] };
    expect(decideSaleReview({ review: invented, messages: christiane, convertedBy: "ai", apply: true }).outcome).toBe("no_proof");
    const oldPlan = { verdict: "sold" as const, reason: "", evidence: ["Cliente: Não terei aproveitamento porque só paguei uma mensalidade."] };
    expect(decideSaleReview({ review: oldPlan, messages: christiane, convertedBy: "ai", apply: true }).outcome).toBe("no_proof");
  });

  it("venda com trecho real fica; marcação de pessoa nunca muda; erro da IA não mexe", () => {
    const messages = [{ sender: "customer" as const, text: "Paguei o boleto da adesão agora", at: new Date() }];
    const sold = { verdict: "sold" as const, reason: "Pagou a adesão.", evidence: ["Cliente: Paguei o boleto da adesão agora"] };
    expect(decideSaleReview({ review: sold, messages, convertedBy: "ai", apply: true })).toMatchObject({ outcome: "confirmed", action: "kept" });
    const notSold = { verdict: "not_sold" as const, reason: "", evidence: [] };
    expect(decideSaleReview({ review: notSold, messages, convertedBy: "person", apply: true }).action).toBe("check_by_hand");
    expect(decideSaleReview({ review: null, messages, convertedBy: "ai", apply: true })).toMatchObject({ outcome: "error", action: "skipped" });
  });

  it("volta para a etapa de antes; sem ela, Negociação", () => {
    expect(revertTarget("awaiting_reply")).toBe("awaiting_reply");
    expect(revertTarget(null)).toBe("negotiation");
    expect(revertTarget("lost")).toBe("negotiation");
  });

  it("a conversa vai inteira em ordem, com o momento da conversão marcado", () => {
    const text = buildSaleReviewTranscript({ leadName: "Christiane", convertedAt: new Date("2026-11-30T19:49:00-03:00"), messages: christiane });
    const marker = text.indexOf("marcado como Convertido aqui");
    expect(text.indexOf("só paguei uma mensalidade")).toBeLessThan(marker);
    expect(text.indexOf("vou esperar o ano virar")).toBeGreaterThan(marker);
    expect(text).toContain("Cliente: Então , cheguei a fazer o plano UNIMED");
  });

  it("resposta fora do formato vira 'unclear', nunca venda", () => {
    expect(SaleReviewSchema.parse({ verdict: "talvez", evidence: "x" })).toEqual({ verdict: "unclear", reason: "", evidence: [] });
  });
});

describe("reavaliação do fechamento", () => {
  const review = (verdict: "closing" | "earlier" | "sold" | "gave_up" | "unclear") => ({ verdict, reason: "", evidence: [] });

  it("fechamento real fica; ainda negociando volta só se foi a IA que moveu", () => {
    expect(decideClosingReview({ review: review("closing"), movedBy: "ai", apply: true })).toBe("kept");
    expect(decideClosingReview({ review: review("earlier"), movedBy: "ai", apply: false })).toBe("would_revert");
    expect(decideClosingReview({ review: review("earlier"), movedBy: "ai", apply: true })).toBe("reverted");
    expect(decideClosingReview({ review: review("earlier"), movedBy: "person", apply: true })).toBe("check_by_hand");
    expect(decideClosingReview({ review: review("earlier"), movedBy: null, apply: true })).toBe("check_by_hand");
  });

  it("venda e desistência nunca mudam sozinhas; dúvida e erro não mexem", () => {
    expect(decideClosingReview({ review: review("sold"), movedBy: "ai", apply: true })).toBe("check_by_hand");
    expect(decideClosingReview({ review: review("gave_up"), movedBy: "ai", apply: true })).toBe("check_by_hand");
    expect(decideClosingReview({ review: review("unclear"), movedBy: "ai", apply: true })).toBe("kept");
    expect(decideClosingReview({ review: null, movedBy: "ai", apply: true })).toBe("skipped");
  });

  it("volta para a etapa de antes; se ela também era de fechamento, Negociação", () => {
    expect(closingRevertTarget("in_contact")).toBe("in_contact");
    expect(closingRevertTarget("under_analysis")).toBe("negotiation");
    expect(closingRevertTarget(null)).toBe("negotiation");
    expect(closingRevertTarget("distributed")).toBe("negotiation");
  });
});

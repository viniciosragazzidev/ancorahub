import { describe, expect, it } from "vitest";

import { decideReviewTrigger, formatTrainingExamples, pickTrainingExamples, type TrainingExample } from "./training-core";

const at = (day: number) => new Date(`2026-12-${String(day).padStart(2, "0")}T12:00:00.000Z`);
const example = (partial: Partial<TrainingExample>): TrainingExample => ({
  decision: "undone", reasonCode: null, reasonNote: null, aiTargetStatus: "documentation_pending", aiReason: null, aiEvidence: [], correctStatus: null, createdAt: at(1), ...partial,
});

describe("fila de revisão", () => {
  it("discordância e mudança para fechamento ou venda sempre entram; o resto por amostra", () => {
    expect(decideReviewTrigger({ autoMovedTo: null, secondOpinion: { agree: false }, random: 0.9 })).toBe("second_opinion_disagreed");
    expect(decideReviewTrigger({ autoMovedTo: "converted", secondOpinion: { agree: true }, random: 0.9 })).toBe("high_stakes_move");
    expect(decideReviewTrigger({ autoMovedTo: "quote_sent", secondOpinion: null, random: 0.01 })).toBe("routine_audit");
    expect(decideReviewTrigger({ autoMovedTo: "quote_sent", secondOpinion: null, random: 0.5 })).toBeNull();
    expect(decideReviewTrigger({ autoMovedTo: null, secondOpinion: null, random: 0 })).toBeNull();
  });
});

describe("exemplos na leitura", () => {
  it("um erro de cada motivo antes de repetir, mais recentes primeiro, poucos acertos", () => {
    const rows = [
      example({ reasonCode: "current_plan_payment", createdAt: at(5) }),
      example({ reasonCode: "current_plan_payment", createdAt: at(4) }),
      example({ reasonCode: "price_question", createdAt: at(3) }),
      example({ decision: "accepted", createdAt: at(6) }),
      example({ decision: "accepted", createdAt: at(2) }),
      example({ decision: "accepted", createdAt: at(1) }),
      example({ createdAt: at(7) }),
    ];
    const picked = pickTrainingExamples(rows);
    expect(picked.slice(0, 2).map((row) => row.reasonCode)).toEqual(["current_plan_payment", "price_question"]);
    expect(picked.filter((row) => row.decision === "accepted")).toHaveLength(2);
    // sem motivo nem etapa certa não ensina nada
    expect(picked.some((row) => row.createdAt.getTime() === at(7).getTime())).toBe(false);
  });

  it("monta o bloco com motivo, etapa certa e trecho mascarado", () => {
    const text = formatTrainingExamples(
      [example({ reasonCode: "current_plan_payment", aiReason: "Cliente pagou", aiEvidence: ["Cliente: paguei o boleto ontem 123.456.789-00"], correctStatus: "in_contact" })],
      (status) => ({ documentation_pending: "Documentação", in_contact: "Em contato" })[status] ?? status,
      (value) => value.replace(/\d{3}\.\d{3}\.\d{3}-\d{2}/g, "[cpf]"),
    );
    expect(text).toContain("A IA marcou Documentação");
    expect(text).toContain("ERRADO, era pagamento do plano atual");
    expect(text).toContain("A etapa certa era Em contato.");
    expect(text).toContain("[cpf]");
    expect(text).not.toContain("123.456");
    expect(formatTrainingExamples([], String, String)).toBe("");
  });
});

import { describe, expect, it } from "vitest";

import { aiDecisionSnapshot, parseAiFeedbackInput } from "./feedback-core";
import { secondOpinionBlocks, SecondOpinionSchema } from "./second-opinion-core";

describe("motivo da correção", () => {
  it("aceita só motivos da lista e limpa o texto", () => {
    expect(parseAiFeedbackInput({ reasonCode: "current_plan_payment", note: "  pagou   o plano atual \n ontem " })).toEqual({ reasonCode: "current_plan_payment", note: "pagou o plano atual ontem" });
    expect(parseAiFeedbackInput({ reasonCode: "inventado" })).toEqual({ reasonCode: null, note: null });
    expect(parseAiFeedbackInput(undefined)).toEqual({ reasonCode: null, note: null });
  });
});

describe("retrato da decisão da IA", () => {
  it("desfazer usa a mudança automática; recusar usa a sugestão", () => {
    const details = {
      aiIntelligence: { statusReason: "Enviou o contrato", evidence: ["Cliente: segue meu contrato"], conversationStage: "DOCUMENT_COLLECTION", summary: "Resumo" },
      aiPolicyResult: { fromStatus: "in_contact", targetStatus: "negotiation", confidence: 0.8 },
      aiLastAutoMove: { fromStatus: "quote_sent", toStatus: "documentation_pending", confidence: 0.92 },
      aiLastAnalyzedAt: "2026-12-07T12:00:00.000Z",
    };
    expect(aiDecisionSnapshot(details, "move")).toMatchObject({ aiFromStatus: "quote_sent", aiTargetStatus: "documentation_pending", aiConfidence: 0.92, aiReason: "Enviou o contrato", aiEvidence: ["Cliente: segue meu contrato"] });
    expect(aiDecisionSnapshot(details, "suggestion")).toMatchObject({ aiFromStatus: "in_contact", aiTargetStatus: "negotiation", aiConfidence: 0.8 });
  });
});

describe("segunda leitura", () => {
  it("só deixa mover quando concorda; sem resposta, bloqueia", () => {
    expect(secondOpinionBlocks(null)).toBe(true);
    expect(secondOpinionBlocks(SecondOpinionSchema.parse({ agree: false, aboutCurrentPlan: true, reason: "Boleto do plano atual" }))).toBe(true);
    expect(secondOpinionBlocks(SecondOpinionSchema.parse({ agree: true }))).toBe(false);
  });
});

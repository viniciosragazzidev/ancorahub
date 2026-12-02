import { describe, expect, it } from "vitest";

import { createEmptyMemory, type ConversationMemory } from "./memory";
import { applyAiMemoryUpdates, isRefusalIntent } from "./qualification-fallback";
import { qualificationTimeoutOutcome, type QualificationTimeoutMessage } from "./qualification-timeout-policy";

/**
 * Caso Roberto Cavalcante (02/12/2026): "No momento não tenho interesse ok". O intérprete anotou interesse "decline",
 * isso contava como resposta, a recusa não fechava a conversa e o lead virou morno e foi para corretor.
 */
describe("recusa do cliente na qualificação", () => {
  it("reconhece a recusa anotada pelo intérprete", () => {
    for (const value of ["decline", "declined", "objection", "no_interest", "sem interesse", "Não tem interesse", "recusou", "opt-out"]) {
      expect(isRefusalIntent(value)).toBe(true);
    }
    for (const value of ["cotacao empresarial SulAmerica", "quero plano para minha mae", "comparar operadoras"]) {
      expect(isRefusalIntent(value)).toBe(false);
    }
  });

  it("a recusa não vira dado guardado nem conta como resposta", () => {
    const applied = applyAiMemoryUpdates(createEmptyMemory(), [{ field: "interesse", value: "decline", confidence: 0.95 }], "m1", "No momento não tenho interesse ok");
    expect(applied.applied).toEqual([]);
    expect(applied.memory.intent).toBeUndefined();
  });

  it("um interesse 'decline' já guardado não deixa o lead morno no tempo esgotado", () => {
    const at = (value: string) => new Date(value);
    const memory: ConversationMemory = {
      collectedFields: ["planType", "intent"],
      planType: { value: "individual", confidence: 1, sourceMessageId: "intake" },
      intent: { value: "decline", confidence: 1, sourceMessageId: "refusal" },
    };
    const messages: QualificationTimeoutMessage[] = [
      { id: "intake", messageId: "intake", senderRole: null, direction: "incoming", body: "Quero cotação", sentAt: at("2026-11-27T22:00:00Z") },
      { id: "q", messageId: null, senderRole: "assistant", direction: "outbound", body: "Posso encerrar seu pedido ou ainda quer receber as opções?", sentAt: at("2026-11-27T22:10:00Z") },
      { id: "refusal", messageId: "refusal", senderRole: null, direction: "incoming", body: "No momento não tenho interesse ok", sentAt: at("2026-11-27T23:15:00Z") },
    ];
    expect(qualificationTimeoutOutcome(memory, messages).qualificationStatus).not.toBe("warm");
  });
});

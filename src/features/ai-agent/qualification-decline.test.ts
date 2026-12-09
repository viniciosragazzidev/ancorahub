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

/** Caso Cleonice (08/12/2026): "Não quero mas não" foi lido como outra coisa e o lead foi para corretor. */
describe("recusa clara do cliente", () => {
  it("lê a recusa que é a mensagem inteira", async () => {
    const { parseClearDecline } = await import("./quick-reply");
    for (const value of ["Não  quero mas não", "não quero mais", "Não quero, obrigada", "nao tenho interesse", "Sem interesse no momento", "Não, obrigado", "desisti", "n quero"]) {
      expect(parseClearDecline(value), value).toBe(true);
    }
    for (const value of ["não quero gastar muito", "Não quero plano empresarial, é pra mim", "não", "quero sim", "não sei ainda", "não quero coparticipação"]) {
      expect(parseClearDecline(value), value).toBe(false);
    }
  });

  it("no tempo esgotado, a recusa como última fala encerra sem distribuir", async () => {
    const { qualificationTimeoutDeclined } = await import("./qualification-timeout-policy");
    const at = (value: string) => new Date(value);
    const messages: QualificationTimeoutMessage[] = [
      { id: "intake", messageId: "intake", senderRole: null, direction: "incoming", body: "Gostaria de receber uma cotação do plano de Saúde Assim", sentAt: at("2026-12-08T18:26:00Z") },
      { id: "q1", messageId: null, senderRole: "assistant", direction: "outbound", body: "Você procura um plano individual ou para sua empresa?", sentAt: at("2026-12-08T18:26:30Z") },
      { id: "no", messageId: "no", senderRole: null, direction: "incoming", body: "Não  quero mas não", sentAt: at("2026-12-08T18:40:00Z") },
      { id: "q2", messageId: null, senderRole: "assistant", direction: "outbound", body: "Me conta, o plano é pra você, pra sua família ou pela empresa (CNPJ)?", sentAt: at("2026-12-08T18:40:30Z") },
    ];
    expect(qualificationTimeoutDeclined(createEmptyMemory(), messages)).toBe(true);
    // Recusa mais branda só encerra depois de a IA já ter perguntado o porquê.
    const soft = messages.map((message) => message.id === "no" ? { ...message, body: "agora não, já tenho" } : message);
    expect(qualificationTimeoutDeclined(createEmptyMemory(), soft)).toBe(false);
    expect(qualificationTimeoutDeclined({ ...createEmptyMemory(), objectionAttempts: 1 }, soft)).toBe(true);
    // Respondeu depois da recusa: segue o caminho normal.
    const answered = [...messages, { id: "ok", messageId: "ok", senderRole: null, direction: "incoming", body: "pra mim", sentAt: at("2026-12-08T18:45:00Z") }];
    expect(qualificationTimeoutDeclined(createEmptyMemory(), answered)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";

import { createEmptyMemory, type ConversationMemory } from "./memory";
import { interpreterIntentValues } from "./qualification-interpreter";
import { qualificationTimeoutDeclined, type QualificationTimeoutMessage } from "./qualification-timeout-policy";
import { defaultWrongPlaceReply, parseWrongPlace } from "./quick-reply";

/** Caso Welliingn (09/12/2026): achou que a Âncora era hospital do SUS e a IA repetia a pergunta da idade. */
describe("lugar errado: hospital, SUS, exame", () => {
  it("reconhece as falas da conversa", () => {
    for (const value of [
      "Aí é o hospital público pelo SUS eu tô com uma dúvida sobre um exame aqui",
      "Eu não tô atrás de plano eu tô atrás de hospital pelo SUS para mim saber se faz o exame pôrno-sonografia com",
      "Se eu quisesse pagar eu procurava a clínica particular e eu tô procurando o hospital pelo SUS",
      "queria marcar uma consulta",
      "quero saber o resultado do meu exame",
      "é do posto de saúde?",
    ]) expect(parseWrongPlace(value), value).toBe(true);
  });

  it("pergunta sobre plano não é lugar errado", () => {
    for (const value of ["quero um plano barato", "o plano cobre exame de sangue?", "tem coparticipação?", "Sou de Nova Iguaçu", "não tenho empresa"]) {
      expect(parseWrongPlace(value), value).toBe(false);
    }
  });

  it("o intérprete tem a intenção wrong_place", () => {
    expect(interpreterIntentValues).toContain("wrong_place");
  });

  it("a resposta padrão apresenta a corretora, fala do SUS e oferece plano mais em conta", () => {
    const reply = defaultWrongPlaceReply("Âncora Saúde", "Welliingn");
    expect(reply).toContain("Âncora Saúde, uma corretora de planos de saúde");
    expect(reply).toMatch(/não atendemos pelo SUS/);
    expect(reply).toMatch(/mais em conta/);
    expect(reply.trim().endsWith("?")).toBe(true);
    expect(reply).not.toMatch(/[—–]/);
  });

  it("no tempo esgotado, depois da explicação, sem resposta ou com '???' não vai para corretor", () => {
    const at = (value: string) => new Date(value);
    const offer = defaultWrongPlaceReply("Âncora Saúde", "Welliingn");
    const memory: ConversationMemory = { ...createEmptyMemory(), wrongPlaceAttempts: 1, lastQuestionAsked: offer };
    const base: QualificationTimeoutMessage[] = [
      { id: "1", messageId: "1", senderRole: null, direction: "incoming", body: "Aí é o hospital público pelo SUS", sentAt: at("2026-12-09T14:29:00Z") },
      { id: "2", messageId: null, senderRole: "assistant", direction: "outbound", body: offer, sentAt: at("2026-12-09T14:30:00Z") },
    ];
    expect(qualificationTimeoutDeclined(memory, base)).toBe(true);
    expect(qualificationTimeoutDeclined(memory, [...base, { id: "3", messageId: "3", senderRole: null, direction: "incoming", body: "???", sentAt: at("2026-12-09T14:39:00Z") }])).toBe(true);
    // Aceitou a oferta: segue o caminho normal da qualificação.
    expect(qualificationTimeoutDeclined(memory, [...base, { id: "3", messageId: "3", senderRole: null, direction: "incoming", body: "quero sim, tenho 34 anos", sentAt: at("2026-12-09T14:39:00Z") }])).toBe(false);
  });
});

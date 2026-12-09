import { describe, expect, it } from "vitest";

import { createEmptyMemory, type ConversationMemory } from "@/features/ai-agent/memory";
import type { AgentBehaviorPolicy } from "@/features/agent-training/service";

import { STALLED_HANDOFF_TEXT, stalledQuestionReply } from "./reply-composer";
import { resolveDeterministicQualificationTurn } from "./service";

/** Caso Welliingn (09/12/2026): a IA repetia "quantos anos tem quem vai usar o plano?" sem mudar nada. */
const policy = {
  assistantName: "Luciana", tone: "friendly", formOfAddress: "voce", objective: "qualify_and_handoff",
  requiredFields: ["customerName", "planType", "numberOfLives", "age", "city", "email"], maxQuestions: 6, businessDays: "", handoffMessage: "Encaminho.", quickReplyTemplates: {}, knowledgePolicy: { enabled: false, requireSourceForCommercialClaims: true },
  qualification: { profileKey: "pf", fieldWeights: {}, entryRules: { origins: [], campaigns: [], leadTypes: [], branchIds: [], tags: [] } },
} satisfies AgentBehaviorPolicy;

describe("pergunta sem resposta", () => {
  const memory: ConversationMemory = {
    ...createEmptyMemory(),
    customerName: { value: "Welliingn Antônimo", confidence: 1 },
    customerFirstName: { value: "Welliingn", confidence: 1 },
    planType: { value: "individual", confidence: 1 },
    numberOfLives: { value: "1", confidence: 1 },
    collectedFields: ["customerName", "planType", "numberOfLives"],
  };

  it("o turno diz quando a pergunta pendente já foi feita e não teve resposta", () => {
    const first = resolveDeterministicQualificationTurn({ memory, policy, answered: [], seed: "w:1" });
    expect(first.repeated).toBe(false);
    const asked = { ...memory, lastQuestionAsked: first.reply };
    const again = resolveDeterministicQualificationTurn({ memory: asked, policy, answeredNow: false, pastOutboundTexts: new Set([first.reply]), seed: "w:2" });
    expect(again.repeated).toBe(true);
  });

  it("na terceira vez não repete a pergunta: explica por que precisa e abre caminhos", () => {
    const reply = stalledQuestionReply("age", "Welliingn");
    expect(reply).toContain("Welliingn");
    expect(reply).toMatch(/corretora de planos de saúde/);
    expect(reply).toMatch(/faixa de idade/);
    expect(reply).toMatch(/corretor/);
    expect(reply).not.toMatch(/quantos anos/i);
    expect(reply.match(/\?/g)).toHaveLength(1);
    expect(reply).not.toMatch(/[—–]/);
    expect(stalledQuestionReply("campoNovo")).toMatch(/esse dado/);
  });

  it("o texto da passagem para corretor não tem travessão", () => {
    expect(STALLED_HANDOFF_TEXT).not.toMatch(/[—–]/);
  });
});

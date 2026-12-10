import { describe, expect, it } from "vitest";

import { autoRuleConversationSkip, brokerPromisedReturn, decideAutoRuleCandidate, defaultAutoRuleSettings, stageAdvancedSince } from "./auto-rules";

const now = new Date("2026-12-01T15:00:00-03:00");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
const msg = (direction: string, days: number, body: string | null = "ok", senderRole: string | null = "user") => ({ direction, senderRole, sentAt: daysAgo(days), body });

describe("C1 (R1) para todo lead aceito; R2 só para quem não avançou", () => {
  const lead = (status: string) => ({ status, queueId: null, branchId: null, tipo: "PF", brokerId: "b1", ownerRole: "broker", distributionStatus: "assigned", assignmentSource: "accepted_offer", lossTexts: [] });
  const settings = { ...defaultAutoRuleSettings("R1"), enabled: true };
  const r2 = { ...defaultAutoRuleSettings("R2"), enabled: true };
  it.each(["contacted", "awaiting_reply", "quote_sent", "negotiation"])("%s recebe a C1 (10/12/2026)", (status) => {
    const decision = decideAutoRuleCandidate({ settings, lead: lead(status), milestoneAt: daysAgo(1), sendDay: "2026-12-01", now });
    expect(decision.ok === false && (decision.skip === "advanced_stage" || decision.skip === "closing_stage")).toBe(false);
  });
  it.each(["documentation_pending", "under_analysis"])("%s fica para a confirmação de fechamento", (status) => {
    const decision = decideAutoRuleCandidate({ settings, lead: lead(status), milestoneAt: daysAgo(1), sendDay: "2026-12-01", now });
    expect(decision).toEqual({ ok: false, skip: "closing_stage" });
  });
  it.each(["contacted", "quote_sent", "negotiation"])("%s fica de fora da R2", (status) => {
    const decision = decideAutoRuleCandidate({ settings: r2, lead: lead(status), milestoneAt: daysAgo(5), sendDay: "2026-12-01", now });
    expect(decision).toEqual({ ok: false, skip: "advanced_stage" });
  });
  it("em atendimento segue para as outras regras", () => {
    const decision = decideAutoRuleCandidate({ settings, lead: lead("in_contact"), milestoneAt: daysAgo(1), sendDay: "2026-12-01", now });
    expect(decision.ok === false && decision.skip === "advanced_stage").toBe(false);
  });
});

describe("histórico de etapas", () => {
  const assigned = daysAgo(5);
  it("passou por Entrei em contato depois de cair para o corretor, mesmo tendo voltado", () => {
    expect(stageAdvancedSince([{ toStatus: "contacted", changedAt: daysAgo(3) }], assigned)).toBe(true);
  });
  it("avanço de antes da distribuição atual não conta", () => {
    expect(stageAdvancedSince([{ toStatus: "quote_sent", changedAt: daysAgo(20) }], assigned)).toBe(false);
  });
  it("só Distribuído e Em atendimento não é avanço", () => {
    expect(stageAdvancedSince([{ toStatus: "in_contact", changedAt: daysAgo(2) }, { toStatus: "distributed", changedAt: daysAgo(4) }], assigned)).toBe(false);
  });
});

describe("conversa do lead", () => {
  it("cliente e corretor conversaram nos últimos 7 dias", () => {
    expect(autoRuleConversationSkip({ messages: [msg("incoming", 2), msg("outgoing", 3)], openFollowUpAt: null, now })).toBe("conversation_ongoing");
  });
  it("só a IA falou com o cliente não conta como conversa", () => {
    expect(autoRuleConversationSkip({ messages: [msg("incoming", 2), msg("outgoing", 2, "oi", "assistant")], openFollowUpAt: null, now })).toBeNull();
  });
  it("conversa antiga (mais de 7 dias) não segura", () => {
    expect(autoRuleConversationSkip({ messages: [msg("incoming", 9), msg("outgoing", 10)], openFollowUpAt: null, now })).toBeNull();
  });
  it("retorno agendado pelo corretor", () => {
    expect(autoRuleConversationSkip({ messages: [], openFollowUpAt: new Date(now.getTime() + 3 * 86_400_000), now })).toBe("follow_up_scheduled");
  });
  it("corretor combinou falar depois (o caso do print)", () => {
    expect(autoRuleConversationSkip({ messages: [msg("outgoing", 10, "Semana que vem falamos sobre")], openFollowUpAt: null, now })).toBe("broker_promised_return");
  });
  it("combinado antigo (mais de 14 dias) não segura", () => {
    expect(autoRuleConversationSkip({ messages: [msg("outgoing", 20, "amanhã te chamo")], openFollowUpAt: null, now })).toBeNull();
  });
  it("reconhece os jeitos comuns de combinar depois", () => {
    for (const text of ["Semana que vem falamos sobre", "amanhã te ligo", "segunda eu te chamo", "Vou te mandar a cotação", "entro em contato na próxima semana"]) expect(brokerPromisedReturn(text)).toBe(true);
    for (const text of ["Bom dia!", "Segue a cotação", "Qual a idade de vocês?"]) expect(brokerPromisedReturn(text)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";

import { describeConversationNote } from "./guard-notes";

describe("describeConversationNote", () => {
  it("names the broker on the vigia stages", () => {
    expect(describeConversationNote({ action: "lead.customer_waiting.stage", metadata: { stage: "acknowledge" }, brokerName: "Viviani Silva" })).toBe("Avisamos Viviani Silva: cliente esperando resposta");
    expect(describeConversationNote({ action: "lead.customer_waiting.stage", metadata: { stage: "second_charge" }, brokerName: "Viviani Silva" })).toBe("Avisamos Viviani Silva, o supervisor e o gestor");
    expect(describeConversationNote({ action: "lead.customer_waiting.stage", metadata: { stage: "director" }, brokerName: null })).toBe("Avisamos a direção: cliente esperando resposta");
    expect(describeConversationNote({ action: "lead.customer_waiting.stage", metadata: { stage: "reassign", redistribute: true }, brokerName: "Viviani Silva" })).toBe("Sem resposta de Viviani Silva: lead voltou para a fila");
    expect(describeConversationNote({ action: "lead.customer_waiting.stage", metadata: { stage: "reassign", redistribute: false }, brokerName: null })).toBe("Avisamos o corretor, o gestor e a direção");
  });

  it("shows the question about the broker", () => {
    expect(describeConversationNote({ action: "post_sale.r0.started", metadata: { trigger: "inbound" }, brokerName: "Viviani" })).toBe("Perguntamos ao cliente se o corretor entrou em contato");
    expect(describeConversationNote({ action: "post_sale.r0.started", metadata: { trigger: "no_reply" }, brokerName: null })).toBe("Perguntamos ao cliente como está o atendimento");
  });

  it("only shows the after-hours reply that went out", () => {
    expect(describeConversationNote({ action: "lead.customer_waiting.after_hours_reply", metadata: { sent: true }, brokerName: null })).toContain("fora do horário");
    expect(describeConversationNote({ action: "lead.customer_waiting.after_hours_reply", metadata: { sent: false }, brokerName: null })).toBeNull();
  });

  it("ignores unknown records", () => {
    expect(describeConversationNote({ action: "lead.customer_waiting.stage", metadata: { stage: "watching" }, brokerName: null })).toBeNull();
    expect(describeConversationNote({ action: "lead.updated", metadata: null, brokerName: null })).toBeNull();
  });
});

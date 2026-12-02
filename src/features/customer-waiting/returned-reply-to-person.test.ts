import { describe, expect, it } from "vitest";

import { analyzeLeadPeriod } from "./attention-rules";
import { brokerWhatsappKind } from "./broker-whatsapp-rules";
import { assessCustomerWaiting, type CustomerWaitingMessage } from "./domain";

/** 02/12/2026: "Cliente voltou a chamar" é o cliente procurando a empresa de novo, nunca respondendo o corretor. */
const at = (hhmm: string, day = "2026-12-02") => `${day}T${hhmm}:00-03:00`;
const incoming = (sentAt: string, body: string): CustomerWaitingMessage => ({ direction: "incoming", senderRole: null, body, mediaKind: null, sentAt, viaCompanyNumber: true });
const broker = (sentAt: string, body: string): CustomerWaitingMessage => ({ direction: "outgoing", senderRole: null, body, mediaKind: null, sentAt, viaCompanyNumber: true });
const ai = (sentAt: string, body: string): CustomerWaitingMessage => ({ direction: "outbound", senderRole: "assistant", body, mediaKind: null, sentAt, viaCompanyNumber: true });
const period = { since: new Date(at("00:00")), until: new Date(at("18:00")), thresholdMinutes: 120 };
const assigned = at("09:00", "2026-11-25");

describe("respondeu o corretor não é \"voltou a chamar\"", () => {
  it("na área Sem resposta: a resposta ao corretor, dias depois, não conta", () => {
    const reply = analyzeLeadPeriod({ ...period, assignedAt: assigned, messages: [broker(at("10:00", "2026-11-28"), "Boa tarde, o que decidiu sobre o plano?"), incoming(at("09:00"), "Ainda estou vendo os valores com a minha esposa, qual a carência?")] });
    expect(reply.returnedAt).toBeNull();
    const back = analyzeLeadPeriod({ ...period, assignedAt: assigned, messages: [ai(at("10:00", "2026-11-25"), "Seu pedido continua aberto."), incoming(at("09:00"), "Oi, quero retomar a cotação do plano")] });
    expect(back.returnedAt).toBe(new Date(at("09:00")).toISOString());
  });

  it("na vigia: a espera que responde uma pessoa vira aviso de espera, não de \"voltou a chamar\"", () => {
    const now = new Date(at("10:30"));
    const reply = assessCustomerWaiting({ now, assignedAt: assigned, messages: [broker(at("10:00", "2026-11-28"), "O que decidiu?"), incoming(at("09:00"), "Qual a carência do plano?")] });
    expect(reply?.repliesToPerson).toBe(true);
    expect(brokerWhatsappKind({ cycleStartedAt: reply!.cycleStartedAt, assignedAt: assigned, stage: reply!.stage, repliesToPerson: reply!.repliesToPerson })).toBe("waiting");

    const back = assessCustomerWaiting({ now, assignedAt: assigned, messages: [incoming(at("09:00"), "Oi, quero retomar a cotação do plano")] });
    expect(back?.repliesToPerson).toBe(false);
    expect(brokerWhatsappKind({ cycleStartedAt: back!.cycleStartedAt, assignedAt: assigned, stage: back!.stage, repliesToPerson: back!.repliesToPerson })).toBe("returned");
  });
});

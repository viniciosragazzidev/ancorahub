import { describe, expect, it } from "vitest";

import { ASK_CLIENT_STAGES, decideConfirmedRedistribution, finalNotice, guardNotice } from "./guard-rules";

// Terça, 02/12/2026, horário comercial de São Paulo.
const at = (hhmm: string) => new Date(`2026-12-02T${hhmm}:00-03:00`);
const base = { stage: "reassign" as const, clientSaidNotAttendedAt: at("11:00"), brokerActivityAt: null, finalNoticeAt: null, now: at("14:00"), withinBusinessHours: true };

describe("o lead só sai do corretor com a confirmação do cliente (02/12/2026)", () => {
  it("nunca redistribui só pelo tempo", () => {
    expect(decideConfirmedRedistribution({ ...base, clientSaidNotAttendedAt: null })).toEqual({ action: "wait", reason: "client_not_confirmed" });
    expect(decideConfirmedRedistribution({ ...base, stage: "director" })).toEqual({ action: "wait", reason: "not_due" });
  });

  it("o corretor mexeu no lead depois que a espera começou: fica com ele", () => {
    expect(decideConfirmedRedistribution({ ...base, brokerActivityAt: at("12:30") })).toEqual({ action: "wait", reason: "broker_activity" });
  });

  it("com a confirmação, primeiro o último aviso ao corretor; 30 minutos úteis depois, redistribui", () => {
    expect(decideConfirmedRedistribution(base)).toEqual({ action: "final_notice" });
    expect(decideConfirmedRedistribution({ ...base, finalNoticeAt: at("13:45") })).toEqual({ action: "wait", reason: "final_notice_pending" });
    expect(decideConfirmedRedistribution({ ...base, finalNoticeAt: at("13:30") })).toEqual({ action: "redistribute" });
  });

  it("fora do horário comercial não avisa nem tira o lead", () => {
    expect(decideConfirmedRedistribution({ ...base, withinBusinessHours: false, finalNoticeAt: at("08:00") })).toEqual({ action: "wait", reason: "outside_business_hours" });
  });

  it("a IA também pergunta ao cliente no degrau de redistribuição, se ainda não perguntou", () => {
    expect(ASK_CLIENT_STAGES).toContain("reassign");
  });

  it("os avisos dizem que o lead continua com o corretor até o cliente confirmar", () => {
    const notice = guardNotice({ stage: "reassign", audience: "director", leadName: "Fernando Paizão", brokerName: "Edinaldo Luiz", minutes: 240, redistributed: false, skip: "awaiting_client" });
    expect(notice.message).toContain("só vai para outro se o cliente confirmar");
    expect(finalNotice("Fernando Paizão").message).toBe("Responda Fernando Paizão em até 30 minutos. Sem resposta, o lead vai para outro corretor.");
  });
});

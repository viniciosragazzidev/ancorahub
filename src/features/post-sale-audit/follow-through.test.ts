import { describe, expect, it } from "vitest";
import { decideFollowThroughNudge, followThroughTask, parseFollowThroughSettings } from "./follow-through";
import { touchButtonAnswer } from "./touches";

const sentAt = new Date("2026-12-07T13:00:00Z");
const base = { sentAt, lastReplyAt: null, reminderSentAt: null, channelType: "meta", closing: false, reminderEnabled: true, reminderTemplateApproved: true, businessHours: true };
const at = (hours: number) => new Date(sentAt.getTime() + hours * 3_600_000);

describe("lembrete da confirmação", () => {
  it("um lembrete só, 48 h depois, em horário comercial", () => {
    expect(decideFollowThroughNudge({ ...base, now: at(47) }).action).toBe("none");
    expect(decideFollowThroughNudge({ ...base, now: at(49) }).action).toBe("remind_opening");
    expect(decideFollowThroughNudge({ ...base, now: at(49), businessHours: false }).action).toBe("none");
  });

  it("depois do lembrete, fecha sem resposta em 24 h", () => {
    const reminderSentAt = at(49);
    expect(decideFollowThroughNudge({ ...base, reminderSentAt, now: at(60) }).action).toBe("none");
    expect(decideFollowThroughNudge({ ...base, reminderSentAt, now: at(74) }).action).toBe("close_no_reply");
  });

  it("sem lembrete (desligado ou modelo não aprovado), só fecha em 72 h", () => {
    expect(decideFollowThroughNudge({ ...base, reminderEnabled: false, now: at(49) }).action).toBe("none");
    expect(decideFollowThroughNudge({ ...base, reminderTemplateApproved: false, now: at(73) }).action).toBe("close_no_reply");
    expect(decideFollowThroughNudge({ ...base, channelType: "waha", reminderTemplateApproved: false, now: at(49) }).action).toBe("remind_opening");
  });

  it("C2 respondida pela metade não recebe lembrete", () => {
    const lastReplyAt = at(1);
    expect(decideFollowThroughNudge({ ...base, closing: true, lastReplyAt, now: at(30) }).action).toBe("none");
    expect(decideFollowThroughNudge({ ...base, closing: true, lastReplyAt, now: at(74) }).action).toBe("close_no_reply");
  });

  it("no meio da conversa, no número oficial, lembra antes de a janela de 24 h fechar", () => {
    const lastReplyAt = at(1);
    expect(decideFollowThroughNudge({ ...base, lastReplyAt, now: at(22) }).action).toBe("remind_question");
  });

  it("'Agora não' do lembrete encerra sem opt-out", () => {
    expect(touchButtonAnswer("C1_contato", "Agora não")).toEqual({ contactStatus: "declined" });
  });
});

describe("tarefa e configuração", () => {
  it("tarefa diz o que confirmar", () => {
    expect(followThroughTask({ ruleKey: "R1", closing: false, leadName: "Maria" }).title).toBe("Confirme o contato com Maria");
    expect(followThroughTask({ ruleKey: "C2", closing: true, leadName: "Maria" }).title).toBe("Confirme se a venda de Maria saiu");
  });
  it("padrão ligado; JSON quebrado volta ao padrão", () => {
    expect(parseFollowThroughSettings(null)).toEqual({ reminder: true, brokerTask: true });
    expect(parseFollowThroughSettings('{"reminder":false}')).toEqual({ reminder: false, brokerTask: true });
    expect(parseFollowThroughSettings("{")).toEqual({ reminder: true, brokerTask: true });
  });
});

import { describe, expect, it } from "vitest";

import { assessCustomerWaiting, customerWaitingPolicyFrom, type CustomerWaitingMessage } from "./domain";
import {
  afterHoursMessageId,
  afterHoursReplyText,
  decideAfterHoursReply,
  decideGuardRedistribution,
  effectiveWaiting,
  formatWaitMinutes,
  guardCycleKey,
  guardNotice,
  queueNoBrokerKey,
  stageToFire,
  type GuardStage,
} from "./guard-rules";
import { DEFAULT_RESPONSE_GUARD_SETTINGS } from "./response-guard-settings";

const incoming = (sentAt: string, body: string): CustomerWaitingMessage => ({ direction: "incoming", senderRole: "user", body, mediaKind: null, sentAt });
const human = (sentAt: string, body: string): CustomerWaitingMessage => ({ direction: "outgoing", senderRole: "user", body, mediaKind: null, sentAt });
const policy = customerWaitingPolicyFrom(DEFAULT_RESPONSE_GUARD_SETTINGS);
const assignedAt = "2026-11-25T11:00:00Z"; // quarta, 08:00 em São Paulo
const jane = [incoming("2026-11-25T12:00:00Z", "Oi, e a cotação?")]; // 09:00 local

/** Roda o vigia a cada 5 min de `from` a `to`, como o job, e devolve os degraus disparados por ciclo. */
function simulate(messages: CustomerWaitingMessage[], from: string, to: string) {
  const fired = new Map<string, Set<string>>();
  const log: Array<{ at: string; stage: GuardStage; cycle: string }> = [];
  for (let at = new Date(from).getTime(); at <= new Date(to).getTime(); at += 5 * 60_000) {
    const now = new Date(at);
    const visible = messages.filter((message) => new Date(message.sentAt).getTime() <= at);
    const assessment = assessCustomerWaiting({ messages: visible, assignedAt, now, policy });
    if (!assessment) continue;
    const waiting = effectiveWaiting({ assessment, afterHoursReplyAt: null, now, policy });
    const cycle = guardCycleKey("lead-1", waiting.clockStartedAt);
    const set = fired.get(cycle) ?? new Set<string>();
    const stage = stageToFire(waiting.stage, set);
    if (!stage) continue;
    set.add(stage);
    fired.set(cycle, set);
    log.push({ at: now.toISOString(), stage, cycle });
  }
  return log;
}

describe("escada do vigia", () => {
  it("cada degrau dispara uma vez por ciclo, aos 15, 45, 120 e 240 min úteis", () => {
    const log = simulate(jane, "2026-11-25T12:00:00Z", "2026-11-25T20:30:00Z");
    expect(log.map((entry) => [entry.stage, entry.at])).toEqual([
      ["acknowledge", "2026-11-25T12:15:00.000Z"],
      ["second_charge", "2026-11-25T12:45:00.000Z"],
      ["director", "2026-11-25T14:00:00.000Z"],
      ["reassign", "2026-11-25T16:00:00.000Z"],
    ]);
    expect(new Set(log.map((entry) => entry.cycle)).size).toBe(1);
  });

  it("a resposta humana zera: o próximo ciclo começa do 15 min de novo", () => {
    const messages = [...jane, human("2026-11-25T12:20:00Z", "Oi! Já te mando."), incoming("2026-11-25T13:00:00Z", "E o valor para 2 pessoas?")];
    const log = simulate(messages, "2026-11-25T12:00:00Z", "2026-11-25T13:30:00Z");
    expect(log.map((entry) => [entry.stage, entry.at])).toEqual([
      ["acknowledge", "2026-11-25T12:15:00.000Z"],
      ["acknowledge", "2026-11-25T13:15:00.000Z"],
    ]);
    expect(log[0].cycle).not.toBe(log[1].cycle);
  });

  it("job parado: dispara só o degrau mais alto, nunca os de baixo depois", () => {
    expect(stageToFire("director", new Set())).toBe("director");
    expect(stageToFire("second_charge", new Set(["director"]))).toBeNull();
    expect(stageToFire("reassign", new Set(["acknowledge", "second_charge", "director"]))).toBe("reassign");
    expect(stageToFire("watching", new Set())).toBeNull();
  });

  it("depois da resposta da noite, a escada conta do zero a partir das 8h", () => {
    const assessment = assessCustomerWaiting({ messages: [incoming("2026-11-25T23:00:00Z", "Qual o valor?")], assignedAt, now: new Date("2026-11-26T11:20:00Z"), policy })!;
    const waiting = effectiveWaiting({ assessment, afterHoursReplyAt: "2026-11-25T23:05:00Z", now: new Date("2026-11-26T11:20:00Z"), policy });
    expect(waiting).toMatchObject({ waitingMinutes: 20, stage: "acknowledge", clockStartedAt: "2026-11-25T23:05:00.000Z" });
  });

  it("os tempos vêm da configuração", () => {
    const custom = customerWaitingPolicyFrom({ ...DEFAULT_RESPONSE_GUARD_SETTINGS, brokerMinutes: 10, teamMinutes: 30, directorMinutes: 60, redistributeMinutes: 90 });
    const assessment = assessCustomerWaiting({ messages: jane, assignedAt, now: new Date("2026-11-25T13:00:00Z"), policy: custom })!;
    expect(effectiveWaiting({ assessment, afterHoursReplyAt: null, now: new Date("2026-11-25T13:00:00Z"), policy: custom }).stage).toBe("director");
  });
});

describe("redistribuição aos 240 min", () => {
  const settings = DEFAULT_RESPONSE_GUARD_SETTINGS;
  it("redistribui lead aberto de corretor", () => {
    expect(decideGuardRedistribution({ settings, status: "quote_sent", ownerRole: "broker", inAutoSale: false })).toEqual({ redistribute: true });
  });
  it("exceções só avisam", () => {
    expect(decideGuardRedistribution({ settings: { autoRedistribute: false }, status: "quote_sent", ownerRole: "broker", inAutoSale: false })).toEqual({ redistribute: false, skip: "disabled" });
    expect(decideGuardRedistribution({ settings, status: "quote_sent", ownerRole: "director", inAutoSale: false })).toEqual({ redistribute: false, skip: "director_owner" });
    expect(decideGuardRedistribution({ settings, status: "negotiation", ownerRole: "broker", inAutoSale: true })).toEqual({ redistribute: false, skip: "auto_sale" });
    for (const status of ["documentation_pending", "under_analysis", "converted", "lost"]) {
      expect(decideGuardRedistribution({ settings, status, ownerRole: "broker", inAutoSale: false })).toEqual({ redistribute: false, skip: "status" });
    }
  });
  it("o aviso diz por que não redistribuiu", () => {
    const notice = guardNotice({ stage: "reassign", audience: "manager", leadName: "Jane Lidia", brokerName: "Luiz Souza", minutes: 240, skip: "director_owner" });
    expect(notice.title).toBe("Jane Lidia está esperando resposta há 4 h");
    expect(notice.message).toContain("lead de diretor");
  });
});

describe("avisos", () => {
  it("texto do degrau do corretor", () => {
    expect(guardNotice({ stage: "acknowledge", audience: "broker", leadName: "Jane Lidia", brokerName: "Luiz", minutes: 15 }).title).toBe("Jane Lidia está esperando resposta há 15 min");
    expect(formatWaitMinutes(90)).toBe("1 h 30 min");
  });
  it("sem travessão em nenhum texto", () => {
    const texts = (["acknowledge", "second_charge", "director", "reassign"] as const).flatMap((stage) => (["broker", "manager", "director"] as const).map((audience) => guardNotice({ stage, audience, leadName: "Jane", brokerName: "Luiz", minutes: 45, redistributed: stage === "reassign" })));
    for (const notice of texts) expect(Object.values(notice).join(" ")).not.toContain("—");
  });
});

describe("resposta fora do horário", () => {
  const settings = DEFAULT_RESPONSE_GUARD_SETTINGS;
  const assessment = { aiRepliedLast: false, metaWindowOpen: true };
  const meta = { type: "meta" as const, ref: "ch-1" };
  it("responde uma vez por ciclo, no canal da conversa", () => {
    expect(decideAfterHoursReply({ settings, withinBusinessHours: false, assessment, alreadySent: false, channel: meta })).toEqual({ send: true });
    expect(decideAfterHoursReply({ settings, withinBusinessHours: false, assessment, alreadySent: true, channel: meta })).toEqual({ send: false, skip: "already_sent" });
    expect(afterHoursMessageId("lead-1", "2026-11-25T23:00:00.000Z")).toBe(afterHoursMessageId("lead-1", "2026-11-25T23:00:00.000Z"));
    expect(afterHoursMessageId("lead-1", "2026-11-25T23:00:00.000Z")).not.toBe(afterHoursMessageId("lead-1", "2026-11-26T23:00:00.000Z"));
  });
  it("não manda no horário, desligado, sem canal ou com a janela da Meta fechada", () => {
    expect(decideAfterHoursReply({ settings, withinBusinessHours: true, assessment, alreadySent: false, channel: meta })).toMatchObject({ skip: "business_hours" });
    expect(decideAfterHoursReply({ settings: { afterHoursReply: false }, withinBusinessHours: false, assessment, alreadySent: false, channel: meta })).toMatchObject({ skip: "disabled" });
    expect(decideAfterHoursReply({ settings, withinBusinessHours: false, assessment, alreadySent: false, channel: null })).toMatchObject({ skip: "no_channel" });
    expect(decideAfterHoursReply({ settings, withinBusinessHours: false, assessment: { ...assessment, metaWindowOpen: false }, alreadySent: false, channel: meta })).toMatchObject({ skip: "meta_window_closed" });
    expect(decideAfterHoursReply({ settings, withinBusinessHours: false, assessment: { ...assessment, metaWindowOpen: false }, alreadySent: false, channel: { type: "waha", ref: "run-1" } })).toEqual({ send: true });
    expect(decideAfterHoursReply({ settings, withinBusinessHours: false, assessment: { ...assessment, aiRepliedLast: true }, alreadySent: false, channel: meta })).toMatchObject({ skip: "ai_replied" });
  });
  it("texto com o primeiro nome", () => {
    expect(afterHoursReplyText("Jane Lidia Souza")).toBe("Oi, Jane! Recebemos sua mensagem e seu corretor vai te chamar em breve pelo WhatsApp.");
    expect(afterHoursReplyText("")).toBe("Oi! Recebemos sua mensagem e seu corretor vai te chamar em breve pelo WhatsApp.");
  });
});

describe("lead sem corretor", () => {
  it("um aviso por lead e pessoa por dia (fuso de São Paulo)", () => {
    const morning = queueNoBrokerKey("lead-1", "u-1", new Date("2026-11-27T11:30:00Z"));
    expect(queueNoBrokerKey("lead-1", "u-1", new Date("2026-11-27T20:55:00Z"))).toBe(morning);
    expect(queueNoBrokerKey("lead-1", "u-1", new Date("2026-11-28T11:30:00Z"))).not.toBe(morning);
    // 23h30 de São Paulo ainda é o mesmo dia, embora já seja 28 em UTC.
    expect(queueNoBrokerKey("lead-1", "u-1", new Date("2026-11-28T02:30:00Z"))).toBe(morning);
  });
});

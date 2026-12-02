import { describe, expect, it } from "vitest";

import {
  aggregateByBroker,
  analyzeLeadPeriod,
  attentionRedistributeHint,
  attentionStep,
  bucketWaiting,
  canOpenAttention,
  countByReason,
  formatWhen,
  medianMinutes,
  mergeCases,
  noticeLabel,
  noticeReadLabel,
  resolveAttentionPeriod,
  worstLabel,
} from "./attention-rules";
import type { CustomerWaitingMessage } from "./domain";
import type { ResponseGuardSettings } from "./response-guard-settings";

const settings = {
  enabled: true,
  autoRedistribute: true,
  brokerMinutes: 15,
  teamMinutes: 45,
  directorMinutes: 120,
  redistributeMinutes: 240,
} as ResponseGuardSettings;

/** Segunda-feira, 30/11/2026, horário de São Paulo. */
const at = (hhmm: string, day = "2026-11-30") => `${day}T${hhmm}:00-03:00`;
const incoming = (sentAt: string, body: string): CustomerWaitingMessage => ({ direction: "incoming", senderRole: null, body, mediaKind: null, sentAt });
const human = (sentAt: string): CustomerWaitingMessage => ({ direction: "outgoing", senderRole: "broker", body: "Oi!", mediaKind: null, sentAt });
const ai = (sentAt: string): CustomerWaitingMessage => ({ direction: "outbound", senderRole: "assistant", body: "Sou a assistente", mediaKind: null, sentAt });

describe("resolveAttentionPeriod", () => {
  const now = new Date(at("15:00"));

  it("sem nada é 7 dias, do começo do dia em São Paulo até agora", () => {
    const period = resolveAttentionPeriod({}, now);
    expect(period.key).toBe("7d");
    expect(period.since.toISOString()).toBe(new Date("2026-11-24T00:00:00-03:00").toISOString());
    expect(period.until).toBe(now);
    expect(period.error).toBeNull();
  });

  it("hoje começa à meia-noite de hoje", () => {
    expect(resolveAttentionPeriod({ periodo: "hoje" }, now).since.toISOString()).toBe(new Date(at("00:00")).toISOString());
  });

  it("personalizado vai do começo do dia inicial ao fim do final", () => {
    const period = resolveAttentionPeriod({ periodo: "custom", de: "2026-11-02", ate: "2026-11-05" }, now);
    expect(period.key).toBe("custom");
    expect(period.since.toISOString()).toBe(new Date("2026-11-02T00:00:00-03:00").toISOString());
    expect(period.until.toISOString()).toBe(new Date("2026-11-06T00:00:00-03:00").toISOString());
  });

  it("personalizado inválido cai em 7 dias e diz o motivo", () => {
    expect(resolveAttentionPeriod({ periodo: "custom", de: "2026-11-10", ate: "2026-11-05" }, now)).toMatchObject({ key: "7d", error: "A data inicial vem depois da final." });
    expect(resolveAttentionPeriod({ periodo: "custom", de: "2026-09-01", ate: "2026-11-05" }, now).error).toBe("O período vai até 31 dias.");
    expect(resolveAttentionPeriod({ periodo: "custom", de: "" }, now).error).toBe("Escolha as duas datas do período.");
  });
});

describe("analyzeLeadPeriod", () => {
  const window = { since: new Date(at("00:00")), until: new Date(at("14:00")), thresholdMinutes: 120 };

  it("mede a 1ª resposta, a pior espera e o voltou a chamar", () => {
    const result = analyzeLeadPeriod({
      ...window,
      assignedAt: at("10:00", "2026-11-27"),
      messages: [
        incoming(at("10:00"), "Quero a cotação para 2 vidas"),
        human(at("10:40")),
        incoming(at("11:00"), "E o valor com coparticipação?"),
      ],
    });
    expect(result.returnedAt).toBe(new Date(at("10:00")).toISOString());
    expect(result.replyMinutes).toEqual([40]);
    expect(result.worstMinutes).toBe(180);
    expect(result.waitedOver).toBe(true);
  });

  it("antes da atribuição a IA responde e a espera não é do corretor", () => {
    const result = analyzeLeadPeriod({
      ...window,
      assignedAt: at("12:00"),
      messages: [incoming(at("09:00"), "Oi, quero um plano"), ai(at("09:01")), incoming(at("12:30"), "Alguém aí?"), human(at("12:50"))],
    });
    expect(result.replyMinutes).toEqual([20]);
    expect(result.returnedAt).toBeNull();
    expect(result.waitedOver).toBe(false);
  });

  it("agradecimento não abre espera", () => {
    const result = analyzeLeadPeriod({ ...window, assignedAt: at("08:00"), messages: [incoming(at("09:00"), "obrigado")] });
    expect(result).toEqual({ returnedAt: null, replyMinutes: [], waitedOver: false, worstMinutes: 0 });
  });
});

describe("medianMinutes", () => {
  it("meio da lista, média dos dois do meio no par", () => {
    expect(medianMinutes([])).toBeNull();
    expect(medianMinutes([5])).toBe(5);
    expect(medianMinutes([30, 10, 20])).toBe(20);
    expect(medianMinutes([10, 25])).toBe(17);
  });
});

describe("degraus", () => {
  it("separa no prazo, avisos e passou do tempo de redistribuir", () => {
    expect([0, 15, 50, 130, 300].map((minutes) => attentionStep(minutes, settings))).toEqual([0, 1, 2, 3, 4]);
    const buckets = bucketWaiting([5, 20, 30, 200, 260, 400], settings);
    expect(buckets.map((bucket) => bucket.count)).toEqual([1, 2, 0, 1, 2]);
    expect(buckets.map((bucket) => bucket.label)).toEqual(["Até 15 min", "Mais de 15 min", "Mais de 45 min", "Mais de 2 h", "Mais de 4 h"]);
    expect(buckets[4]!.hint).toBe("Vai para a fila");
    expect(bucketWaiting([], { ...settings, autoRedistribute: false })[4]!.hint).toBe("Redistribuição desligada");
  });

  it("dica de redistribuição", () => {
    expect(attentionRedistributeHint({ waitingMinutes: 160, status: "in_contact" }, settings)).toBe("Confere com o cliente em 1 h 20 min");
    expect(attentionRedistributeHint({ waitingMinutes: 300, status: "in_contact" }, settings)).toBe("Confere com o cliente no próximo ciclo");
    expect(attentionRedistributeHint({ waitingMinutes: 300, status: "under_analysis" }, settings)).toBe("Não redistribui nesta etapa");
    expect(attentionRedistributeHint({ waitingMinutes: 30, status: "in_contact" }, { ...settings, autoRedistribute: false })).toBeNull();
    expect(worstLabel(310, settings)).toBe("Mais de 4 h · 5 h 10 min");
  });
});

describe("aggregateByBroker", () => {
  it("junta por corretor e põe quem deixa mais gente esperando primeiro", () => {
    const rows = aggregateByBroker({
      waiting: [
        { brokerId: "b1", brokerName: "Bruno", waitingMinutes: 20 },
        { brokerId: "a1", brokerName: "Ana", waitingMinutes: 300 },
        { brokerId: "a1", brokerName: "Ana", waitingMinutes: 50 },
        { brokerId: null, brokerName: null, waitingMinutes: 999 },
      ],
      period: [
        { brokerId: "c1", brokerName: "Caio", team: "Equipe de Rita", waitedOver: true, returned: true, worstMinutes: 400 },
        { brokerId: "b1", brokerName: "Bruno", waitedOver: false, returned: false, worstMinutes: 900 },
      ],
      redistributed: [{ brokerId: "c1", brokerName: "Caio" }],
      notAttended: [{ brokerId: "b1", brokerName: "Bruno" }],
      unread: [{ brokerId: "a1", count: 3 }, { brokerId: "zz", count: 9 }],
    });
    expect(rows.map((row) => row.brokerId)).toEqual(["a1", "b1", "c1"]);
    expect(rows[0]).toMatchObject({ waitingNow: 2, worstMinutes: 300, unreadNotices: 3 });
    expect(rows[1]).toMatchObject({ waitingNow: 1, notAttended: 1, worstMinutes: 20 });
    expect(rows[2]).toMatchObject({ waitingNow: 0, overThreshold: 1, returned: 1, redistributed: 1, worstMinutes: 400, team: "Equipe de Rita" });
  });
});

describe("mergeCases", () => {
  const base = { leadName: "Lead", phone: "", status: "in_contact", brokerId: "b1", brokerName: "Bruno", brokerSub: null, accountableBrokerId: "b1", waitingMinutes: null, unansweredCount: null, redistributedAfterMinutes: null, notice: null, brokerReadAt: undefined, quote: null };

  it("uma linha por lead, motivo principal pela ordem e esperando primeiro", () => {
    const cases = mergeCases([
      { ...base, leadId: "l1", reason: "returned", at: at("09:00"), quote: "Voltei" },
      { ...base, leadId: "l2", reason: "redistributed", at: at("11:00") },
      { ...base, leadId: "l1", reason: "waiting", at: at("09:05"), waitingMinutes: 30 },
      { ...base, leadId: "l3", reason: "waiting", at: at("08:00"), waitingMinutes: 200 },
      { ...base, leadId: "l4", reason: "not_attended", at: at("12:00") },
    ]);
    expect(cases.map((item) => item.leadId)).toEqual(["l3", "l1", "l4", "l2"]);
    expect(cases[1]).toMatchObject({ reasons: ["waiting", "returned"], waitingMinutes: 30, quote: "Voltei", at: at("09:05") });
    expect(countByReason(cases)).toEqual({ all: 4, waiting: 2, returned: 1, not_attended: 1, redistributed: 1 });
  });
});

describe("canOpenAttention", () => {
  it("diretor, gestor e supervisor; corretor, marketing e financeiro não", () => {
    expect(canOpenAttention({ role: "director" })).toBe(true);
    expect(canOpenAttention({ role: "manager", jobTitle: "manager" })).toBe(true);
    expect(canOpenAttention({ role: "supervisor" })).toBe(true);
    expect(canOpenAttention({ role: "broker" })).toBe(false);
    expect(canOpenAttention({ role: "manager", jobTitle: "marketing" })).toBe(false);
    expect(canOpenAttention({ role: "manager", jobTitle: "finance" })).toBe(false);
  });
});

describe("textos", () => {
  const now = new Date(at("15:00"));
  it("hora relativa e aviso", () => {
    expect(formatWhen(at("09:20"), now)).toBe("Hoje, 09:20");
    expect(formatWhen(at("16:40", "2026-11-29"), now)).toBe("Ontem, 16:40");
    expect(formatWhen(at("10:15", "2026-11-28"), now)).toBe("28/11, 10:15");
    expect(noticeLabel({ stage: "second_charge", at: at("12:10") }, now)).toBe("2º aviso às 12:10");
    expect(noticeLabel(null, now)).toBe("Sem aviso");
    expect(noticeReadLabel(null, now)).toBe("Não lido pelo corretor");
    expect(noticeReadLabel(at("12:31"), now)).toBe("Lido às 12:31");
    expect(noticeReadLabel(undefined, now)).toBe("");
  });
});

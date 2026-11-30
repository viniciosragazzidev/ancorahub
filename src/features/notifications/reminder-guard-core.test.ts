import { describe, expect, it } from "vitest";

import {
  applyCap,
  isFreshReason,
  oldestBornAt,
  parseSince,
  planFeedbackNotices,
  REMINDER_MAX_AGE_HOURS,
  taskOverdueKey,
  type FeedbackHistory,
  type FeedbackLead,
  type FeedbackNotice,
} from "./reminder-guard-core";

const MIN = 60_000;
const HOUR = 60 * MIN;
const settings = { intervalMinutes: 30, maxAttempts: 5, firstContactIntervalMinutes: 7, firstContactMaxAttempts: 2, slaFirstContactMinutes: 15 };

function lead(partial: Partial<FeedbackLead> & { startedAt: Date }): FeedbackLead {
  return { id: partial.id ?? "lead-1", nome: partial.nome ?? "Maria", corretorId: partial.corretorId ?? "broker-1", status: partial.status ?? "in_contact", startedAt: partial.startedAt };
}

/** Grava o que saiu, como o banco faria, para a próxima rodada. */
function record(notices: readonly FeedbackNotice[], history: Map<string, FeedbackHistory>, keys: Set<string>, at: Date) {
  for (const notice of notices) {
    keys.add(notice.idempotencyKey);
    const key = `${notice.leadId}:${notice.recipientUserId}`;
    const current = history.get(key) ?? { count: 0, lastSentAt: null };
    history.set(key, { count: current.count + 1, lastSentAt: at });
  }
}

describe("trava dos lembretes (30/11/2026)", () => {
  const now = new Date("2026-11-30T19:00:00.000Z");
  const since = new Date("2026-11-30T18:00:00.000Z");

  it("lead de 30 dias atrás nunca gera lembrete, nem com a marca antiga", () => {
    const old = lead({ startedAt: new Date(now.getTime() - 30 * 24 * HOUR) });
    const plan = planFeedbackNotices({ leads: [old], history: new Map(), existingKeys: new Set(), settings, since: new Date(0), now });
    expect(plan.notices).toEqual([]);
    expect(plan.counts.tooOld).toBe(1);
  });

  it("primeira rodada: marca = agora, nada do acumulado sai", () => {
    const recent = lead({ startedAt: new Date(now.getTime() - 2 * HOUR) });
    const plan = planFeedbackNotices({ leads: [recent], history: new Map(), existingKeys: new Set(), settings, since: now, now });
    expect(plan.notices).toEqual([]);
    expect(plan.counts.tooOld).toBe(1);
  });

  it("motivo nascido depois da marca sai uma vez; a rodada seguinte (5 min) não manda de novo", () => {
    const fresh = lead({ startedAt: new Date(since.getTime() + 10 * MIN) });
    const history = new Map<string, FeedbackHistory>();
    const keys = new Set<string>();
    const first = planFeedbackNotices({ leads: [fresh], history, existingKeys: keys, settings, since, now });
    expect(first.notices).toHaveLength(1);
    expect(first.notices[0]!.kind).toBe("feedback");
    record(first.notices, history, keys, now);
    const second = planFeedbackNotices({ leads: [fresh], history, existingKeys: keys, settings, since, now: new Date(now.getTime() + 5 * MIN) });
    expect(second.notices).toEqual([]);
    expect(second.counts.alreadySent).toBe(1);
  });

  it("escala uma vez só: depois do máximo, as rodadas seguintes não repetem o urgente", () => {
    const stuck = lead({ startedAt: new Date(since.getTime() + 5 * MIN) });
    const history = new Map<string, FeedbackHistory>([["lead-1:broker-1", { count: 5, lastSentAt: new Date(now.getTime() - 40 * MIN) }]]);
    const keys = new Set<string>();
    const first = planFeedbackNotices({ leads: [stuck], history, existingKeys: keys, settings, since, now });
    expect(first.notices.map((notice) => notice.kind)).toEqual(["feedback_urgent"]);
    record(first.notices, history, keys, now);
    for (let round = 1; round <= 12; round += 1) {
      const later = new Date(now.getTime() + round * 5 * MIN);
      expect(planFeedbackNotices({ leads: [stuck], history, existingKeys: keys, settings, since, now: later }).notices).toEqual([]);
    }
  });

  it("primeiro contato: só nas 2 h depois da entrega", () => {
    const delivered = lead({ status: "distributed", startedAt: new Date(now.getTime() - 3 * HOUR) });
    expect(planFeedbackNotices({ leads: [delivered], history: new Map(), existingKeys: new Set(), settings, since: new Date(0), now }).notices).toEqual([]);
    const fresh = lead({ status: "distributed", startedAt: new Date(now.getTime() - 20 * MIN) });
    expect(planFeedbackNotices({ leads: [fresh], history: new Map(), existingKeys: new Set(), settings, since, now }).notices[0]!.kind).toBe("first_contact");
  });

  it("idade máxima em horas e marca", () => {
    expect(isFreshReason({ bornAt: new Date(now.getTime() - 11 * HOUR), since: new Date(0), now, maxAgeHours: REMINDER_MAX_AGE_HOURS.feedback })).toBe(true);
    expect(isFreshReason({ bornAt: new Date(now.getTime() - 13 * HOUR), since: new Date(0), now, maxAgeHours: REMINDER_MAX_AGE_HOURS.feedback })).toBe(false);
    expect(isFreshReason({ bornAt: new Date(since.getTime() - MIN), since, now, maxAgeHours: 24 })).toBe(false);
    expect(isFreshReason({ bornAt: null, since, now, maxAgeHours: 24 })).toBe(false);
    expect(oldestBornAt(since, now, 24).toISOString()).toBe(since.toISOString());
    expect(oldestBornAt(new Date(0), now, 2).getTime()).toBe(now.getTime() - 2 * HOUR);
  });

  it("marca guardada inválida conta como ausente", () => {
    expect(parseSince("2026-11-30T18:00:00.000Z")?.toISOString()).toBe("2026-11-30T18:00:00.000Z");
    expect(parseSince("lixo")).toBeNull();
    expect(parseSince(null)).toBeNull();
  });

  it("teto por rodada: o excedente espera", () => {
    const capped = applyCap(Array.from({ length: 75 }, (_, index) => index), 60);
    expect(capped.now).toHaveLength(60);
    expect(capped.deferred).toBe(15);
  });

  it("chave da tarefa vencida é por tarefa e responsável", () => {
    expect(taskOverdueKey("t1", "u1")).toBe("task-overdue:t1:u1");
  });
});

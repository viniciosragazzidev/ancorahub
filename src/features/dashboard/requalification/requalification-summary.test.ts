import { describe, expect, it } from "vitest";

import {
  countRequalification,
  nextRequalification,
  summarizeRequalification,
  type PeriodColdLeadRow,
} from "./requalification-summary";

const HOUR = 3_600_000;
const now = new Date("2026-11-30T15:00:00.000Z"); // 12:00 em São Paulo
const ago = (hours: number) => new Date(now.getTime() - hours * HOUR);
const row = (over: Partial<PeriodColdLeadRow>): PeriodColdLeadRow => ({
  queueId: "q1", coldNow: true, coldSince: ago(1), attempts: 0, responded: false, recovered: null, ...over,
});

describe("countRequalification", () => {
  it("separa requalificados, recuperados e o que falta", () => {
    const counts = countRequalification([
      row({ attempts: 0, coldSince: ago(2) }), // esperando as 3 h
      row({ attempts: 0, coldSince: ago(30) }), // fora da janela de 24 h
      row({ attempts: 1, responded: false }), // tentado, sem resposta
      row({ attempts: 1, coldNow: false, responded: true, recovered: "hot" }),
      row({ attempts: 2, coldNow: false, responded: true, recovered: "warm" }),
      row({ attempts: 1, coldNow: true, responded: true }), // respondeu e continuou frio
    ], now);
    expect(counts).toEqual({
      cold: 6, coldNow: 4, requalified: 4, once: 3, twicePlus: 1, responded: 3, recovered: 2, hot: 1, warm: 1,
      waiting: 1, outsideWindow: 1, noAnswer: 1,
    });
  });

  it("recuperado só conta quem recebeu tentativa", () => {
    const counts = countRequalification([row({ attempts: 0, coldNow: false, recovered: "hot", responded: true })], now);
    expect(counts.recovered).toBe(0);
    expect(counts.requalified).toBe(0);
  });

  it("frio que saiu da régua (ganhou corretor) não entra no que falta", () => {
    const counts = countRequalification([row({ attempts: 0, coldNow: false })], now);
    expect(counts).toMatchObject({ cold: 1, coldNow: 0, waiting: 0, outsideWindow: 0 });
  });
});

describe("nextRequalification", () => {
  it("desligada e régua turbo não marcam horário", () => {
    expect(nextRequalification({ rows: [], now, automaticEnabled: false, turboCovers: false })).toEqual({ state: "off" });
    expect(nextRequalification({ rows: [{ queueId: "q1", coldSince: ago(1), attempts: 0 }], now, automaticEnabled: true, turboCovers: true })).toEqual({ state: "turbo" });
  });

  it("sem frio esperando dentro das 24 h, nada agendado", () => {
    const rows = [{ queueId: "q1", coldSince: ago(30), attempts: 0 }, { queueId: "q1", coldSince: ago(1), attempts: 1 }];
    expect(nextRequalification({ rows, now, automaticEnabled: true, turboCovers: false })).toEqual({ state: "none" });
  });

  it("sai 3 h depois de esfriar, no passo do robô, e conta quem já estará pronto", () => {
    const rows = [
      { queueId: "q1", coldSince: ago(2), attempts: 0 }, // pronto às 13:00 SP
      { queueId: "q1", coldSince: ago(1), attempts: 0 }, // pronto às 14:00 SP
    ];
    const next = nextRequalification({ rows, now, automaticEnabled: true, turboCovers: false });
    expect(next.state).toBe("scheduled");
    if (next.state !== "scheduled") return;
    const due = now.getTime() + HOUR;
    expect(next.at.getTime()).toBeGreaterThanOrEqual(due);
    expect(next.at.getTime() - due).toBeLessThan(5 * 60_000);
    expect(next.recipients).toBe(1);
    expect(next.waiting).toBe(2);
  });

  it("pronto depois das 20 h sai às 8 h do dia seguinte", () => {
    const late = new Date("2026-11-30T22:00:00.000Z"); // 19:00 SP
    const next = nextRequalification({ rows: [{ queueId: "q1", coldSince: new Date(late.getTime() - HOUR), attempts: 0 }], now: late, automaticEnabled: true, turboCovers: false });
    expect(next.state).toBe("scheduled");
    if (next.state !== "scheduled") return;
    const local = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(next.at);
    expect(local.startsWith("01")).toBe(true);
    expect(local.slice(-5, -3)).toBe("08");
  });
});

describe("summarizeRequalification", () => {
  it("agrupa por fila e a próxima rodada segue o filtro de fila", () => {
    const summary = summarizeRequalification({
      rows: [row({ queueId: "q1", attempts: 1 }), row({ queueId: "q2" }), row({ queueId: "q2", attempts: 1 }), row({ queueId: null })],
      live: { rows: [{ queueId: "q1", coldSince: ago(1), attempts: 0 }, { queueId: "q2", coldSince: ago(30), attempts: 0 }], automaticEnabled: true, turboCovers: false },
      now,
      queueId: "q2",
      queueNames: new Map([["q1", "Fila A"], ["q2", "Fila B"]]),
    });
    expect(summary.totals.cold).toBe(4);
    expect(summary.byQueue.map((queue) => [queue.name, queue.counts.cold])).toEqual([["Fila B", 2], ["Fila A", 1], ["Sem fila", 1]]);
    expect(summary.next).toEqual({ state: "none" });
    expect(summary.byQueue.find((queue) => queue.queueId === "q1")?.next.state).toBe("scheduled");
  });
});

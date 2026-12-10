import { describe, expect, it } from "vitest";
import { frequencyBlock } from "./frequency-guard";

// Quarta, 10/12/2026, 11h em São Paulo.
const now = new Date("2026-12-10T14:00:00Z");
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

describe("frequencyBlock", () => {
  it("libera lead sem mensagem de pós-venda", () => {
    expect(frequencyBlock({ now, openings: [] })).toBeNull();
  });

  it("espera enquanto outra conversa está aberta", () => {
    expect(frequencyBlock({ now, openings: [{ at: hoursAgo(200), status: "answering" }] })).toBe("open_conversation");
    expect(frequencyBlock({ now, openings: [{ at: hoursAgo(10), status: "sent" }] })).toBe("open_conversation");
  });

  it("pede 3 dias úteis desde a última mensagem, contando o lembrete", () => {
    // Abertura na segunda 07/12, concluída: libera na quinta 10/12.
    expect(frequencyBlock({ now, openings: [{ at: new Date("2026-12-07T14:00:00Z"), status: "completed" }] })).toBeNull();
    // Abertura na terça 08/12: só na sexta 11/12.
    expect(frequencyBlock({ now, openings: [{ at: new Date("2026-12-08T14:00:00Z"), status: "completed" }] })).toBe("min_interval");
    // Lembrete ontem conta como mensagem.
    expect(frequencyBlock({ now, openings: [{ at: new Date("2026-12-01T14:00:00Z"), status: "no_reply", reminderAt: hoursAgo(24) }] })).toBe("min_interval");
  });

  it("não conta abertura que falhou", () => {
    expect(frequencyBlock({ now, openings: [{ at: hoursAgo(5), status: "failed" }, { at: hoursAgo(6), status: "skipped" }] })).toBeNull();
  });

  it("no máximo 3 mensagens em 30 dias", () => {
    const openings = [
      { at: new Date("2026-11-20T14:00:00Z"), status: "completed" },
      { at: new Date("2026-11-26T14:00:00Z"), status: "no_reply", reminderAt: new Date("2026-11-27T14:00:00Z") },
    ];
    expect(frequencyBlock({ now, openings })).toBe("monthly_cap");
    expect(frequencyBlock({ now, openings: openings.slice(0, 1) })).toBeNull();
  });

  it("espera a conversa com o corretor e outra cadência automática", () => {
    expect(frequencyBlock({ now, openings: [], lastExchangeAt: hoursAgo(2) })).toBe("broker_talking");
    expect(frequencyBlock({ now, openings: [], lastExchangeAt: hoursAgo(5) })).toBeNull();
    expect(frequencyBlock({ now, openings: [], lastOtherAutomationAt: hoursAgo(20) })).toBe("other_cadence");
    expect(frequencyBlock({ now, openings: [], lastOtherAutomationAt: hoursAgo(25) })).toBeNull();
  });
});

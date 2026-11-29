import { describe, expect, it } from "vitest";

import { brokersInConversationNow, medianResponseMs, splitDuration, waitingSince } from "./conversation-pulse";

const at = (minute: number) => new Date(Date.UTC(2026, 10, 29, 14, minute)).toISOString();
const NOW = Date.UTC(2026, 10, 29, 15, 0);

describe("pulso do /conversas", () => {
  it("lista quem teve conversa nos últimos 15 minutos, sem repetir, do mais recente ao mais antigo", () => {
    const names = brokersInConversationNow([
      { corretorNome: "Ana Souza", latestMessage: { sentAt: at(50) } },
      { corretorNome: "Carla Dias", latestMessage: { sentAt: at(58) } },
      { corretorNome: "Ana Souza", latestMessage: { sentAt: at(55) } },
      { corretorNome: "Bruno Lima", latestMessage: { sentAt: at(30) } },
      { corretorNome: null, latestMessage: { sentAt: at(59) } },
    ], NOW);
    expect(names).toEqual(["Carla Dias", "Ana Souza"]);
  });

  it("conta a espera desde a primeira mensagem seguida do cliente", () => {
    expect(waitingSince([
      { direction: "outgoing", sentAt: at(10) },
      { direction: "incoming", sentAt: at(20) },
      { direction: "transition", sentAt: at(22), transition: "Ana assumiu" },
      { direction: "incoming", sentAt: at(25) },
    ])).toBe(new Date(at(20)).getTime());
    expect(waitingSince([{ direction: "incoming", sentAt: at(5) }, { direction: "outbound", sentAt: at(9) }])).toBeNull();
    expect(waitingSince([])).toBeNull();
  });

  it("tira a mediana entre a pergunta do cliente e a resposta seguinte", () => {
    expect(medianResponseMs([
      { direction: "incoming", sentAt: at(0) },
      { direction: "incoming", sentAt: at(1) },
      { direction: "outgoing", sentAt: at(4) },
      { direction: "incoming", sentAt: at(10) },
      { direction: "outbound", sentAt: at(12) },
      { direction: "incoming", sentAt: at(20) },
      { direction: "outgoing", sentAt: at(30) },
    ])).toBe(4 * 60_000);
    expect(medianResponseMs([{ direction: "outgoing", sentAt: at(0) }])).toBeNull();
  });

  it("separa número e unidade da duração", () => {
    expect(splitDuration(20_000)).toEqual({ value: "<1", unit: "min" });
    expect(splitDuration(12 * 60_000)).toEqual({ value: "12", unit: "min" });
    expect(splitDuration(3 * 3_600_000)).toEqual({ value: "3", unit: "h" });
    expect(splitDuration(26 * 3_600_000)).toEqual({ value: "1", unit: "dia" });
  });
});

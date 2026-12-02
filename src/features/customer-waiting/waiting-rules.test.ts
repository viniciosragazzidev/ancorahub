import { describe, expect, it } from "vitest";

import { DEFAULT_RESPONSE_GUARD_SETTINGS } from "./response-guard-settings";
import {
  formatBusinessMinutes,
  redistributeHint,
  shortQuote,
  waitingStep,
  waitingStepLabel,
  waitingStepTone,
} from "./waiting-list-rules";
import { buildWaitedLine, groupWaitedByBroker, waitedOverThreshold } from "./waiting-report-rules";

const settings = DEFAULT_RESPONSE_GUARD_SETTINGS;

describe("selo por degrau", () => {
  it("15, 45 e 120 minutos úteis", () => {
    expect(waitingStep(10, settings)).toBe(0);
    expect(waitingStep(15, settings)).toBe(1);
    expect(waitingStep(45, settings)).toBe(2);
    expect(waitingStep(120, settings)).toBe(3);
    expect(waitingStepLabel(1, settings)).toBe("Mais de 15 min");
    expect(waitingStepLabel(3, settings)).toBe("Mais de 2 h");
    expect(waitingStepLabel(0, settings)).toBe("Aguardando");
    expect(waitingStepTone(3)).toBe("danger");
    expect(waitingStepTone(2)).toBe("warning");
  });

  it("tempo em horário comercial", () => {
    expect(formatBusinessMinutes(0)).toBe("1 min");
    expect(formatBusinessMinutes(90)).toBe("1 h 30 min");
    expect(formatBusinessMinutes(120)).toBe("2 h");
    expect(formatBusinessMinutes(1200)).toBe("2 dias úteis");
  });

  it("Redistribui em X só com o vigia redistribuindo e na etapa que permite", () => {
    expect(redistributeHint({ waitingMinutes: 160, status: "quote_sent" }, settings)).toBe("Confere com o cliente em 1 h 20 min");
    expect(redistributeHint({ waitingMinutes: 160, status: "documentation_pending" }, settings)).toBeNull();
    expect(redistributeHint({ waitingMinutes: 160, status: "quote_sent" }, { ...settings, autoRedistribute: false })).toBeNull();
    expect(redistributeHint({ waitingMinutes: 160, status: "quote_sent" }, { ...settings, enabled: false })).toBeNull();
    expect(redistributeHint({ waitingMinutes: 300, status: "quote_sent" }, settings)).toBeNull();
  });

  it("fala curta do cliente", () => {
    expect(shortQuote("  oi   tudo bem ")).toBe("oi tudo bem");
    expect(shortQuote("a".repeat(100))!.endsWith("…")).toBe(true);
    expect(shortQuote(null)).toBeNull();
  });
});

// Quarta 25/11/2026. 8h SP = 11h UTC.
const at = (iso: string) => new Date(iso);
const since = at("2026-11-24T22:00:00.000Z");
const until = at("2026-11-25T22:00:00.000Z");

describe("clientes que esperaram mais de 2 h", () => {
  it("cliente sem resposta por mais de 2 h úteis dentro da janela conta", () => {
    expect(waitedOverThreshold({
      messages: [{ direction: "incoming", senderRole: null, body: "Quero a cotação", mediaKind: null, sentAt: "2026-11-25T12:00:00.000Z" }],
      assignedAt: "2026-11-24T12:00:00.000Z",
      thresholdMinutes: 120,
      since,
      until,
    })).toBe(true);
  });

  it("respondido antes das 2 h não conta", () => {
    expect(waitedOverThreshold({
      messages: [
        { direction: "incoming", senderRole: null, body: "Quero a cotação", mediaKind: null, sentAt: "2026-11-25T12:00:00.000Z" },
        { direction: "outgoing", senderRole: "user", body: "Oi!", mediaKind: null, sentAt: "2026-11-25T13:00:00.000Z" },
      ],
      assignedAt: "2026-11-24T12:00:00.000Z",
      thresholdMinutes: 120,
      since,
      until,
    })).toBe(false);
  });

  it("resposta só da IA depois da atribuição não salva o corretor", () => {
    expect(waitedOverThreshold({
      messages: [
        { direction: "incoming", senderRole: null, body: "Quero a cotação", mediaKind: null, sentAt: "2026-11-25T12:00:00.000Z" },
        { direction: "outbound", senderRole: "assistant", body: "Recebemos", mediaKind: null, sentAt: "2026-11-25T12:01:00.000Z" },
      ],
      assignedAt: "2026-11-24T12:00:00.000Z",
      thresholdMinutes: 120,
      since,
      until,
    })).toBe(true);
  });

  it("linha por corretor, com o total", () => {
    const lines = groupWaitedByBroker([{ brokerName: "Bruno" }, { brokerName: "Ana" }, { brokerName: "Ana" }]);
    expect(lines).toEqual([{ name: "Ana", count: 2 }, { name: "Bruno", count: 1 }]);
    expect(buildWaitedLine(lines, 120)).toBe("⏳ Clientes que esperaram mais de 2 h: 3 (Ana 2 · Bruno 1)");
    expect(buildWaitedLine([], 120)).toBe("⏳ Clientes que esperaram mais de 2 h: nenhum");
  });

  it("sem espaço, os corretores que não cabem viram +N", () => {
    const lines = [{ name: "Ana Paula", count: 3 }, { name: "Bruno Lima", count: 2 }, { name: "Carla", count: 1 }];
    const text = buildWaitedLine(lines, 120, 58);
    expect(text.length).toBeLessThanOrEqual(58);
    expect(text).toContain("+");
  });
});

import { describe, expect, it } from "vitest";

import {
  decideChannelWatch,
  formatSilence,
  isChannelSilent,
  parseChannelWatchMemory,
  saoPauloHour,
  silenceAlertText,
  silenceLimitMinutes,
} from "./channel-watch-core";

// 30/11/2026 12:00 em São Paulo = 15:00 UTC.
const noonSp = new Date("2026-11-30T15:00:00Z");
// 01/12/2026 03:00 em São Paulo = 06:00 UTC.
const nightSp = new Date("2026-12-01T06:00:00Z");
const minutesAgo = (now: Date, minutes: number) => new Date(now.getTime() - minutes * 60_000);

describe("vigia dos números do WhatsApp", () => {
  it("usa 3 h no horário comercial e 8 h à noite", () => {
    expect(saoPauloHour(noonSp)).toBe(12);
    expect(silenceLimitMinutes(noonSp)).toBe(180);
    expect(saoPauloHour(nightSp)).toBe(3);
    expect(silenceLimitMinutes(nightSp)).toBe(480);
  });

  it("avisa uma vez quando o silêncio passa do limite", () => {
    expect(decideChannelWatch({ lastEventAt: minutesAgo(noonSp, 179), now: noonSp, memory: null })).toBe("none");
    expect(decideChannelWatch({ lastEventAt: minutesAgo(noonSp, 181), now: noonSp, memory: null })).toBe("alert");
    expect(decideChannelWatch({ lastEventAt: minutesAgo(nightSp, 300), now: nightSp, memory: null })).toBe("none");
    // Já avisado e ainda mudo: não repete.
    const memory = { alertedAt: minutesAgo(noonSp, 60).toISOString(), silentSince: minutesAgo(noonSp, 300).toISOString() };
    expect(decideChannelWatch({ lastEventAt: minutesAgo(noonSp, 300), now: noonSp, memory })).toBe("none");
  });

  it("avisa que voltou quando chega evento depois do aviso", () => {
    const memory = { alertedAt: minutesAgo(noonSp, 60).toISOString(), silentSince: minutesAgo(noonSp, 600).toISOString() };
    expect(decideChannelWatch({ lastEventAt: minutesAgo(noonSp, 5), now: noonSp, memory })).toBe("recovered");
  });

  it("não vigia número que nunca mandou evento", () => {
    expect(decideChannelWatch({ lastEventAt: null, now: noonSp, memory: null })).toBe("none");
    expect(isChannelSilent(null, noonSp)).toBe(false);
  });

  it("lê a memória com segurança", () => {
    expect(parseChannelWatchMemory(null)).toBeNull();
    expect(parseChannelWatchMemory("x")).toBeNull();
    expect(parseChannelWatchMemory(JSON.stringify({ alertedAt: "2026-11-30T15:00:00.000Z", silentSince: null }))).toEqual({ alertedAt: "2026-11-30T15:00:00.000Z", silentSince: null });
  });

  it("escreve o tempo e o aviso", () => {
    expect(formatSilence(45)).toBe("45 min");
    expect(formatSilence(300)).toBe("5 h");
    expect(formatSilence(60 * 60)).toBe("2 dias");
    const text = silenceAlertText({ phone: "+55 21 97350-7276", queueName: "FILA TATIANA", lastEventAt: new Date("2026-11-28T04:38:00Z"), baseUrl: "https://crm.exemplo.test" });
    expect(text.title).toBe("WhatsApp +55 21 97350-7276 sem sinal");
    expect(text.message).toContain("(FILA TATIANA)");
    expect(text.message).toContain("28/11 às 01:38");
    expect(text.whatsapp).toContain("https://crm.exemplo.test/integrations/whatsapp");
  });
});

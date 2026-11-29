import { describe, expect, it } from "vitest";

import { toHours } from "@/features/dashboard/essential/pulse-core";

import { hotWindow, hourRangeLabel, turnHourIndex } from "./turn-hours";

const hours = (pairs: Array<[number, number, number]>) =>
  toHours(pairs.flatMap(([hour, form, whatsapp]) => [{ hour, channel: "form", total: form }, { hour, channel: "whatsapp", total: whatsapp }]));

describe("horário quente das entradas do turno (Leads vivo)", () => {
  it("acha as 3 horas seguidas com mais entradas", () => {
    const window = hotWindow(hours([[9, 1, 0], [10, 5, 3], [11, 7, 4], [12, 4, 3], [15, 2, 2]]));
    expect(window).toEqual({ from: 4, to: 6, total: 26 });
    expect(hourRangeLabel(window!.from, window!.to)).toBe("10h às 13h");
  });

  it("no empate fica a janela mais cedo", () => {
    expect(hotWindow(hours([[6, 2, 0], [10, 2, 0]]), 1)).toEqual({ from: 0, to: 0, total: 2 });
  });

  it("sem entradas não há horário quente", () => {
    expect(hotWindow(hours([]))).toBeNull();
  });

  it("antes das 06h nada chegou; depois das 19h fica na última coluna", () => {
    expect(turnHourIndex(new Date("2026-11-30T08:00:00Z"), 14)).toBe(-1); // 05h em São Paulo
    expect(turnHourIndex(new Date("2026-11-30T18:30:00Z"), 14)).toBe(9); // 15h30
    expect(turnHourIndex(new Date("2026-12-01T01:00:00Z"), 14)).toBe(13); // 22h
  });
});

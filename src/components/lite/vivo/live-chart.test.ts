import { describe, expect, it } from "vitest";

import { liveChart, niceCeil } from "./live-chart";

describe("niceCeil", () => {
  it("arredonda o topo da escala para um número redondo", () => {
    expect(niceCeil(0)).toBe(1);
    expect(niceCeil(4.2)).toBe(5);
    expect(niceCeil(7)).toBe(10);
    expect(niceCeil(13)).toBe(20);
    expect(niceCeil(24)).toBe(25);
    expect(niceCeil(380)).toBe(500);
  });
});

describe("liveChart", () => {
  it("não desenha nada sem série", () => {
    expect(liveChart([])).toBeNull();
  });

  it("para no ponto de agora e projeta o resto do dia na média", () => {
    const hours = [1, 2, 3, 4, 5, 5, 7, 5, 4, 0, 0, 0, 0, 0];
    const chart = liveChart(hours, { nowIndex: 8, project: true })!;
    expect(chart.upto).toBe(8);
    expect(chart.avg).toBe(4);
    expect(chart.peak).toMatchObject({ index: 6, value: 7 });
    expect(chart.marker.x).toBeCloseTo(chart.x(8));
    expect(chart.projection).toMatch(/^M/);
    // A projeção termina na última coluna, na altura da média.
    expect(chart.projection!.endsWith(`${chart.x(13).toFixed(1)} ${chart.avgY.toFixed(1)}`)).toBe(true);
  });

  it("sem futuro, o ponto de agora é o último e não há projeção", () => {
    const chart = liveChart([0, 1, 1, 2], { project: true })!;
    expect(chart.upto).toBe(3);
    expect(chart.projection).toBeNull();
  });

  it("a curva nunca passa da linha de base nem do topo do quadro", () => {
    const chart = liveChart([0, 9, 0, 9, 0, 9]);
    const ys = [...chart!.line.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0])).filter((_, index) => index % 2 === 1);
    for (const y of ys) {
      expect(y).toBeLessThanOrEqual(chart!.bounds.y1);
      expect(y).toBeGreaterThanOrEqual(chart!.bounds.y0 - 4);
    }
  });

  it("série toda em zero fica na base, com topo 1", () => {
    const chart = liveChart([0, 0, 0])!;
    expect(chart.top).toBe(1);
    expect(chart.marker.y).toBe(chart.bounds.y1);
  });
});

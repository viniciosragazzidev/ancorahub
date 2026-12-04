import { describe, expect, it } from "vitest";

import { advanceRangeError, advanceRangeLabel, advanceRangeOptions, parseAdvanceRange } from "./contracts";

describe("parcelas do adiantamento (04/12/2026)", () => {
  it("opções começam na próxima parcela livre e vão até a última da regra", () => {
    expect(advanceRangeOptions({ next: 1, total: 3, installmentsCents: [] }).map((range) => advanceRangeLabel(range, 3))).toEqual(["1ª parcela", "1ª e 2ª parcelas", "1ª a 3ª parcelas (todas)"]);
    expect(advanceRangeOptions({ next: 2, total: 3, installmentsCents: [] }).map((range) => advanceRangeLabel(range, 3))).toEqual(["2ª parcela", "2ª e 3ª parcelas"]);
    expect(advanceRangeOptions({ next: 1, total: null, installmentsCents: [] })).toEqual([{ from: 1, to: 1 }]);
  });

  it("não pula parcela, não passa do total e avisa quando tudo já foi adiantado", () => {
    expect(advanceRangeError({ next: 2, total: 3, installmentsCents: [] }, { from: 1, to: 2 })).toMatch(/2ª parcela/);
    expect(advanceRangeError({ next: 1, total: 2, installmentsCents: [] }, { from: 1, to: 3 })).toMatch(/2 parcelas/);
    expect(advanceRangeError({ next: 3, total: 2, installmentsCents: [] }, { from: 3, to: 3 })).toMatch(/já foram adiantadas/);
    expect(advanceRangeError({ next: 1, total: 2, installmentsCents: [] }, null)).toMatch(/Escolha/);
    expect(advanceRangeError({ next: 2, total: 4, installmentsCents: [] }, { from: 2, to: 4 })).toBeNull();
    expect(advanceRangeError({ next: 2, total: 3, installmentsCents: [] }, { from: 1, to: 1 }, "commission")).toMatch(/A comissão começa na 2ª parcela/);
    expect(advanceRangeError({ next: 4, total: 3, installmentsCents: [] }, null, "commission")).toMatch(/já foram pedidas/);
  });

  it("lê a escolha guardada, inclusive o formato do primeiro dia", () => {
    expect(parseAdvanceRange("parcelas:2-3")).toEqual({ from: 2, to: 3 });
    expect(parseAdvanceRange("primeira")).toEqual({ from: 1, to: 1 });
    expect(parseAdvanceRange("total", 4)).toEqual({ from: 1, to: 4 });
    expect(parseAdvanceRange("wrong_proof")).toBeNull();
  });
});

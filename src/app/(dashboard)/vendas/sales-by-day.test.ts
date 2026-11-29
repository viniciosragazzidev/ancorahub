import { describe, expect, it } from "vitest";

import { salesByDay } from "./sales-workspace-lite";

const NOW = new Date(2026, 10, 29, 15, 0);

describe("salesByDay (Vendas por dia)", () => {
  it("uma coluna por dia, a última é hoje, ativas e canceladas separadas", () => {
    const columns = salesByDay([
      { saleDate: "2026-11-29", status: "active" },
      { saleDate: "2026-11-29", status: "cancelled" },
      { saleDate: "2026-11-28", status: "active" },
      { saleDate: "2026-10-01", status: "active" },
    ], 7, NOW);
    expect(columns).toHaveLength(7);
    expect(columns.at(-1)).toMatchObject({ key: "2026-11-29", label: "29", primary: 1, secondary: 1, hideLabel: false });
    expect(columns.at(-2)).toMatchObject({ key: "2026-11-28", primary: 1, secondary: 0 });
    expect(columns.reduce((sum, column) => sum + column.primary + column.secondary, 0)).toBe(3);
  });

  it("com 30 dias, rótulos de 5 em 5 e chaves únicas entre meses", () => {
    const columns = salesByDay([], 30, NOW);
    expect(columns).toHaveLength(30);
    expect(new Set(columns.map((column) => column.key)).size).toBe(30);
    expect(columns.filter((column) => !column.hideLabel).length).toBe(7);
  });

  it("acima de 31 dias agrupa por semana", () => {
    const columns = salesByDay([{ saleDate: "2026-11-25", status: "active" }], 90, NOW);
    expect(columns).toHaveLength(13);
    expect(columns.at(-1)?.primary).toBe(1);
  });
});

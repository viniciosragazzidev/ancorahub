import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { encodeProductionDutyPdf } from "./production-duty-pdf";
import { mergeProductionWithDuty, sortAndFilterDutyRows, summarizeDutyProduction } from "./production-import";

const entries = Array.from({ length: 40 }, (_, index) => ({ brokerId: `b${index}`, monthlyCents: (40 - index) * 10_000, contracts: 1 + (index % 4), lives: 2 + index }));
const duty = Array.from({ length: 40 }, (_, index) => ({ brokerId: `b${index}`, brokerName: `Corretor ${index + 1} Ção`, branchName: index % 2 ? "Barra da Tijuca" : "Matriz", worked: index % 7 === 6 ? 0 : 1 + (index % 5), scheduled: 2 + (index % 5), absent: index % 3 === 0 ? 1 : 0, leadsReceived: 3 + (index % 7) }));

describe("Produção x plantões: ordem, filtro e PDF", () => {
  const merged = mergeProductionWithDuty(entries, duty);

  it("ordena e filtra igual à tela", () => {
    expect(sortAndFilterDutyRows(merged, { sort: "shifts" })[0]!.worked).toBe(5);
    expect(sortAndFilterDutyRows(merged, { sort: "production", query: "corretor 40" }).map((row) => row.brokerName)).toEqual(["Corretor 40 Ção"]);
    const perShift = sortAndFilterDutyRows(merged, { sort: "perShift" });
    expect(perShift[perShift.length - 1]!.perShiftCents).toBeNull();
    expect(sortAndFilterDutyRows(merged, { sort: "production", onlyZero: true })).toEqual([]);
  });

  it("gera o PDF em A4 deitado, com várias páginas quando a lista é longa", async () => {
    const summary = summarizeDutyProduction(merged, 9_000_000);
    const bytes = await encodeProductionDutyPdf({
      rows: sortAndFilterDutyRows(merged, { sort: "production" }),
      summary,
      totalMonthlyCents: 9_000_000,
      monthLabel: "novembro de 2026",
      filterLabel: "Maior produção",
      tenantName: "Âncora Saúde",
      tenantLogoUrl: null,
      generatedAt: new Date("2026-12-02T18:00:00Z"),
    });
    if (process.env.DUTY_PDF_OUT) (await import("node:fs")).writeFileSync(process.env.DUTY_PDF_OUT, bytes);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2);
    const [page] = pdf.getPages();
    expect(Math.round(page!.getWidth())).toBe(842);
  });
});

import { describe, expect, it } from "vitest";

import { buildWaitedLine } from "@/features/customer-waiting/waiting-report-rules";

import { TEMPLATE_VARIABLE_MAX, fitDailyTemplateText } from "./daily-template-text";
import { buildPlantaoReportText, calculatePlantaoMetrics, DEFAULT_PLANTAO_REPORT_CONFIG } from "./plantao-report-core";

const now = new Date("2026-11-25T22:00:00Z");
const metrics = calculatePlantaoMetrics([
  { queueName: "FILA TATIANA", kind: "whatsapp", count: 10 },
  { queueName: "FILA PF - RENAN", kind: "form", count: 5 },
], [], DEFAULT_PLANTAO_REPORT_CONFIG);

describe("linha 'Clientes que esperaram mais de 2 h' no relatório", () => {
  it("fecha o texto do plantão, com cada corretor e a quantidade", () => {
    const line = buildWaitedLine([{ name: "Ana", count: 2 }, { name: "Bruno", count: 1 }], 120);
    const text = buildPlantaoReportText(metrics, now, line);
    expect(text.endsWith("\n\n⏳ Clientes que esperaram mais de 2 h: 3 (Ana 2 · Bruno 1)")).toBe(true);
    expect(buildPlantaoReportText(metrics, now)).not.toContain("esperaram");
  });

  it("no template das 19h cabe em 512: corta corretores com +N e nunca passa do limite", () => {
    const lines = Array.from({ length: 40 }, (_, index) => ({ name: `Corretor Nome Longo ${index}`, count: 40 - index }));
    const full = buildPlantaoReportText(metrics, now, buildWaitedLine(lines, 120));
    expect(full.length).toBeGreaterThan(TEMPLATE_VARIABLE_MAX);
    const fitted = fitDailyTemplateText({ metrics, text: full, waited: { thresholdMinutes: 120, lines } }, now);
    expect(fitted.length).toBeLessThanOrEqual(TEMPLATE_VARIABLE_MAX);
    expect(fitted).toContain("Clientes que esperaram mais de 2 h");
    expect(fitted).toMatch(/\+\d+\)$/);
  });

  it("texto que já cabe fica igual", () => {
    const text = buildPlantaoReportText(metrics, now, buildWaitedLine([], 120));
    expect(fitDailyTemplateText({ metrics, text, waited: { thresholdMinutes: 120, lines: [] } }, now)).toBe(text);
  });
});

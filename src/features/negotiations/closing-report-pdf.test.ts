import { writeFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { encodeClosingReportPdf } from "./closing-report-pdf";
import { summarizeClosingReport, type ClosingReportRow } from "./closing-report-model";
import { filterClosingReportRows } from "./closing-report-filter";

const rows: ClosingReportRow[] = Array.from({ length: 36 }, (_, index) => ({
  id: `l${index}`,
  name: `Cliente ${index + 1} Ção`,
  phone: "(21) 99812-4410",
  type: "PF",
  situation: index < 14 ? "closing" : "converted",
  stage: index < 14 ? (index % 2 ? "under_analysis" : "documentation_pending") : "converted",
  brokerId: `b${index % 3}`,
  brokerName: ["Ana Lima", "Bruno Reis", "Carla Souza"][index % 3]!,
  branchName: index % 2 ? "Barra da Tijuca" : "Matriz",
  planName: "Amil · S380 Enfermaria",
  lives: 1 + (index % 4),
  monthlyValue: 600 + index * 35,
  since: new Date(`2026-11-${String(1 + (index % 28)).padStart(2, "0")}T12:00:00-03:00`),
  proposalNumber: index % 4 ? `AM-${9000 + index}` : null,
  registrationPending: index % 4 === 0,
  summary: null,
  marking: index % 5 === 0 ? { by: index % 10 ? "person" as const : null, name: "Ana Lima", at: new Date("2026-11-19T13:22:00-03:00"), hasConversation: index % 3 !== 0 } : null,
  proof: index % 5 === 0 ? null : index % 7 === 0 ? { quote: "Sim filha", sender: "customer" as const, at: new Date("2026-11-12T10:00:00-03:00"), kind: "cited" as const, source: "marking" as const, reason: "O corretor enviou a lista de documentos e a cliente confirmou que a filha tem identidade e CPF." } : { quote: index < 14 ? "Segue o RG, o comprovante de residência e a carteirinha da Amil antiga 😊" : "Paguei o boleto agora, segue o comprovante. Muito obrigada pela paciência com tudo, de verdade, vocês foram ótimos do começo ao fim", sender: index % 2 ? "customer" : "broker", at: new Date("2026-11-28T10:00:00-03:00"), kind: index < 14 ? "documents" : "payment" },
}));

describe("PDF de Fechamento e convertidos", () => {
  it("filtra igual à tela", () => {
    expect(filterClosingReportRows(rows, { situation: "f" })).toHaveLength(14);
    expect(filterClosingReportRows(rows, { situation: "c", brokerId: "b1" }).every((row) => row.brokerId === "b1" && row.situation === "converted")).toBe(true);
    expect(filterClosingReportRows(rows, { query: "cliente 36" })).toHaveLength(1);
  });

  it("gera A4 deitado, com as duas seções e várias páginas", async () => {
    const bytes = await encodeClosingReportPdf({
      rows,
      summary: summarizeClosingReport(rows, { left: 30, closed: 22 }),
      periodLabel: "Novembro de 2026",
      scopeLabel: "Todas as unidades",
      filterLabel: null,
      generatedBy: "Keila",
      tenantName: "Âncora Saúde",
      tenantLogoUrl: null,
      generatedAt: new Date("2026-12-02T17:30:00Z"),
    });
    if (process.env.CLOSING_PDF_OUT) writeFileSync(process.env.CLOSING_PDF_OUT, bytes);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(Math.round(pdf.getPages()[0]!.getWidth())).toBe(842);
  });

  it("sem ninguém, sai o PDF com os avisos de vazio", async () => {
    const bytes = await encodeClosingReportPdf({ rows: [], summary: summarizeClosingReport([], { left: 0, closed: 0 }), periodLabel: "Hoje", scopeLabel: "Sua equipe", filterLabel: null, generatedBy: null, tenantName: "Âncora Saúde" });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});

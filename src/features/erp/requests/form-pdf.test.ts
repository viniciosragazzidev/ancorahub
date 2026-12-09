import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/ai-gateway/gateway", () => ({ runGateway: vi.fn() }));
vi.mock("@/features/ai/vision", () => ({ aiExtractPdfText: vi.fn(async () => ({ text: "" })) }));

import { piecesToText, readPdfText } from "./extract";

/** Caso "helo samoc contrato.pdf" (08/12/2026): valores digitados em campos do formulário PDF. */
async function formPdf() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([600, 400]);
  page.drawText("Proposta de adesao - Resumo de Valores", { x: 40, y: 360, size: 12, font });
  page.drawText("Operadora:", { x: 40, y: 320, size: 11, font });
  page.drawText("Plano medico", { x: 40, y: 280, size: 11, font });
  page.drawText("Valor total geral R$", { x: 40, y: 240, size: 11, font });
  const form = pdf.getForm();
  const carrier = form.createTextField("operadora");
  carrier.setText("Amil");
  carrier.addToPage(page, { x: 200, y: 316, width: 200, height: 18 });
  const plan = form.createTextField("plano");
  plan.setText("1.000,22");
  plan.addToPage(page, { x: 200, y: 276, width: 200, height: 18 });
  const total = form.createTextField("total");
  total.setText("1.000,22");
  total.addToPage(page, { x: 200, y: 236, width: 200, height: 18 });
  return new Uint8Array(await pdf.save());
}

describe("proposta em formulário PDF", () => {
  it("os valores digitados nos campos entram no texto ao lado do rótulo", async () => {
    const [text] = await readPdfText(await formPdf());
    expect(text).toContain("Operadora: Amil");
    expect(text).toContain("Valor total geral R$ 1.000,22");
  });

  it("junta pedaços da mesma linha pela posição", () => {
    expect(piecesToText([
      { text: "R$ 10,00", x: 200, y: 101 },
      { text: "Total", x: 40, y: 100 },
      { text: "Título", x: 40, y: 200 },
    ])).toBe("Título\nTotal R$ 10,00");
  });
});

import "server-only";

import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";

import { REPORT_PAGE, dateTimeLabel, drawCell, drawReportFooters, drawReportLogo, embedTenantLogo, printable, reportColors as colors } from "@/features/lead-distribution/report-pdf-kit";

import { formatCents } from "./contracts";
import type { DutyProductionRow, summarizeDutyProduction } from "./production-import";

/**
 * PDF de Produção x plantões (02/12/2026): A4 deitado, no mesmo modelo dos relatórios de distribuição. Cabeçalho com a
 * empresa e o mês, faixa de resumo (quem fez plantão, plantões, fatia do mês, médias) e a tabela na ordem e com o
 * filtro da tela.
 */
export async function encodeProductionDutyPdf(input: {
  rows: DutyProductionRow[];
  summary: ReturnType<typeof summarizeDutyProduction>;
  totalMonthlyCents: number;
  monthLabel: string;
  filterLabel: string;
  tenantName: string;
  tenantLogoUrl?: string | null;
  generatedAt?: Date;
}) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await embedTenantLogo(pdf, input.tenantLogoUrl);
  const { width: pageWidth, height: pageHeight, margin } = REPORT_PAGE;

  const columns: Array<{ label: string; width: number; align: "left" | "right" }> = [
    { label: "#", width: 30, align: "right" },
    { label: "Corretor", width: 130, align: "left" },
    { label: "Unidade", width: 90, align: "left" },
    { label: "Plantões feitos", width: 80, align: "right" },
    { label: "Leads recebidos", width: 82, align: "right" },
    { label: "Faltas", width: 50, align: "right" },
    { label: "Mensalidades", width: 105, align: "right" },
    { label: "Contratos", width: 62, align: "right" },
    { label: "Vidas", width: 52, align: "right" },
    { label: "Por plantão", width: pageWidth - margin * 2 - 681, align: "right" },
  ];
  const tableWidth = columns.reduce((sum, column) => sum + column.width, 0);
  const rowHeight = 22;
  const headerHeight = 24;
  const footerHeight = 24;
  const logoBoxHeight = 34;

  let page!: PDFPage;
  let y = 0;

  const cell = (text: string, x: number, rowY: number, width: number, font: PDFFont, align: "left" | "right", color = colors.ink, size = 8) => {
    if (align === "left") {
      drawCell(page, text, x, rowY, width, font, size, color);
      return;
    }
    const value = printable(text, 40);
    page.drawText(value, { x: x + width - 7 - font.widthOfTextAtSize(value, size), y: rowY + 8, size, font, color });
  };

  const drawHeader = () => {
    const headerY = y - headerHeight;
    page.drawRectangle({ x: margin, y: headerY, width: tableWidth, height: headerHeight, color: colors.header });
    let x = margin;
    for (const column of columns) {
      cell(column.label, x, headerY, column.width, bold, column.align, colors.headerText);
      x += column.width;
    }
    y = headerY;
  };

  const drawSummary = () => {
    const s = input.summary;
    const boxes: Array<[string, string]> = [
      ["Fizeram plantão", `${s.brokers.toLocaleString("pt-BR")} corretores`],
      ["Plantões feitos", s.worked.toLocaleString("pt-BR")],
      ["Fatia da produção do mês", s.sharePercent === null ? "Sem dado" : `${s.sharePercent}% de ${formatCents(input.totalMonthlyCents)}`],
      ["Média por plantão", s.perShiftCents === null ? "Sem dado" : formatCents(s.perShiftCents)],
      ["Leads recebidos no plantão", s.leadsReceived.toLocaleString("pt-BR")],
      ["Plantão sem produção", s.withoutProduction.toLocaleString("pt-BR")],
    ];
    const boxWidth = tableWidth / boxes.length;
    const boxHeight = 40;
    boxes.forEach(([label, value], index) => {
      const x = margin + index * boxWidth;
      page.drawRectangle({ x, y: y - boxHeight, width: boxWidth - 6, height: boxHeight, color: colors.stripe, borderColor: colors.border, borderWidth: 0.45 });
      page.drawText(printable(label, 40), { x: x + 8, y: y - 14, size: 7, font: regular, color: colors.muted });
      page.drawText(printable(value, 40), { x: x + 8, y: y - 31, size: 11, font: bold, color: colors.ink });
    });
    y -= boxHeight + 14;
  };

  const addPage = (first: boolean) => {
    page = pdf.addPage([pageWidth, pageHeight]);
    y = pageHeight - margin;
    const titleX = drawReportLogo(page, logo, y, logoBoxHeight);
    page.drawText(printable(input.tenantName, 80), { x: titleX, y: y - 12, size: 11, font: bold, color: colors.ink });
    page.drawText("Produção x plantões", { x: titleX, y: y - 27, size: 15, font: bold, color: colors.ink });
    page.drawText(printable(`${input.monthLabel} · ${input.filterLabel} · Exportado em ${dateTimeLabel(input.generatedAt ?? new Date())}`, 160), { x: titleX, y: y - 41, size: 8, font: regular, color: colors.muted });
    const total = printable(formatCents(input.summary.monthlyCents), 40);
    page.drawText(total, { x: pageWidth - margin - bold.widthOfTextAtSize(total, 13), y: y - 14, size: 13, font: bold, color: colors.accent });
    const totalHint = "gerado por quem fez plantão";
    page.drawText(totalHint, { x: pageWidth - margin - regular.widthOfTextAtSize(totalHint, 8), y: y - 27, size: 8, font: regular, color: colors.muted });
    y -= logoBoxHeight + 12;
    page.drawLine({ start: { x: margin, y }, end: { x: pageWidth - margin, y }, thickness: 0.7, color: colors.border });
    y -= 12;
    if (first) drawSummary();
    drawHeader();
  };

  addPage(true);

  input.rows.forEach((row, index) => {
    if (y - rowHeight < margin + footerHeight) addPage(false);
    const rowY = y - rowHeight;
    if (index % 2 === 1) page.drawRectangle({ x: margin, y: rowY, width: tableWidth, height: rowHeight, color: colors.stripe });
    page.drawRectangle({ x: margin, y: rowY, width: tableWidth, height: rowHeight, borderColor: colors.border, borderWidth: 0.4 });
    const values = [
      String(index + 1),
      row.brokerName,
      row.branchName ?? "-",
      row.worked.toLocaleString("pt-BR"),
      row.leadsReceived.toLocaleString("pt-BR"),
      row.absent ? row.absent.toLocaleString("pt-BR") : "-",
      formatCents(row.monthlyCents),
      row.contracts.toLocaleString("pt-BR"),
      row.lives.toLocaleString("pt-BR"),
      row.perShiftCents === null ? "Sem plantão feito" : formatCents(row.perShiftCents),
    ];
    let x = margin;
    columns.forEach((column, position) => {
      const muted = position === 0 || (position === 2 && !row.branchName) || (position === 9 && row.perShiftCents === null) || (position === 6 && row.monthlyCents === 0);
      cell(values[position]!, x, rowY, column.width, position === 1 || position === 6 ? bold : regular, column.align, muted ? colors.muted : colors.ink);
      x += column.width;
    });
    y = rowY;
  });

  if (!input.rows.length) {
    const emptyY = y - rowHeight;
    page.drawRectangle({ x: margin, y: emptyY, width: tableWidth, height: rowHeight, borderColor: colors.border, borderWidth: 0.45 });
    drawCell(page, "Nenhum corretor com plantão neste filtro.", margin, emptyY, tableWidth, regular, 8, colors.muted);
  }

  drawReportFooters(pdf, `${input.tenantName} · Financeiro · Produção x plantões`, regular);
  return new Uint8Array(await pdf.save());
}

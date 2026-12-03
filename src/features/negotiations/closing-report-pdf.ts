import "server-only";

import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";

import { REPORT_PAGE, dateTimeLabel, drawCell, drawReportFooters, drawReportLogo, embedTenantLogo, printable, reportColors as colors } from "@/features/lead-distribution/report-pdf-kit";

import { CLOSING_STAGE_LABELS, PROOF_SENDER_LABELS, exitRateLabel, formatBrl, type ClosingReportRow, type ClosingReportSummary } from "./closing-report-model";

type Column = { label: string; width: number; align: "left" | "right" };

function shortDate(value: Date | null) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "America/Sao_Paulo" }).format(value);
}

/** Fonte padrão do PDF só tem WinAnsi: emoji e símbolos saem, em vez de virar "?". */
function pdfText(value: string | null | undefined) {
  return (value ?? "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, "\"").replace(/[\u2013\u2014]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF\s]/g, "").replace(/\s+/g, " ").trim();
}

/** Quebra o texto em linhas que cabem na largura (fonte padrão do PDF, só WinAnsi). */
function wrap(text: string, font: PDFFont, size: number, width: number, maxLines: number) {
  const words = printable(pdfText(text), 400).split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width) { current = next; continue; }
    if (current) lines.push(current);
    current = word;
    if (lines.length === maxLines) break;
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    let last = lines[maxLines - 1]!;
    while (last.length > 1 && font.widthOfTextAtSize(`${last}...`, size) > width) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last.trimEnd()}...`;
  }
  return lines;
}

/**
 * PDF de Fechamento e convertidos (02/12/2026, pedido da Keila): A4 deitado no modelo dos relatórios. Resumo, quem
 * está em fechamento e os convertidos do período; embaixo de cada cliente, a frase da conversa que comprova.
 */
export async function encodeClosingReportPdf(input: {
  rows: ClosingReportRow[];
  summary: ClosingReportSummary;
  periodLabel: string;
  scopeLabel: string;
  filterLabel: string | null;
  generatedBy: string | null;
  tenantName: string;
  tenantLogoUrl?: string | null;
  generatedAt?: Date;
}) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const logo = await embedTenantLogo(pdf, input.tenantLogoUrl);
  const { width: pageWidth, height: pageHeight, margin } = REPORT_PAGE;
  const tableWidth = pageWidth - margin * 2;
  const rowHeight = 20;
  const headerHeight = 22;
  const footerSpace = 30;
  const logoBoxHeight = 34;
  const generatedAt = input.generatedAt ?? new Date();

  const columnsFor = (closing: boolean): Column[] => [
    { label: "Cliente", width: 122, align: "left" },
    { label: "Telefone", width: 80, align: "left" },
    { label: closing ? "Etapa" : "Nº da proposta", width: 112, align: "left" },
    { label: "Corretor", width: 100, align: "left" },
    { label: "Unidade", width: 80, align: "left" },
    { label: "Plano", width: tableWidth - 122 - 80 - 112 - 100 - 80 - 36 - 74 - 72, align: "left" },
    { label: "Vidas", width: 36, align: "right" },
    { label: "Valor mensal", width: 74, align: "right" },
    { label: closing ? "Desde" : "Convertido", width: 72, align: "right" },
  ];

  let page!: PDFPage;
  let y = 0;

  const cell = (text: string, x: number, rowY: number, width: number, font: PDFFont, align: "left" | "right", color = colors.ink, size = 8) => {
    if (align === "left") { drawCell(page, text, x, rowY, width, font, size, color); return; }
    const value = printable(text, 40);
    page.drawText(value, { x: x + width - 7 - font.widthOfTextAtSize(value, size), y: rowY + 7, size, font, color });
  };

  const addPage = () => {
    page = pdf.addPage([pageWidth, pageHeight]);
    y = pageHeight - margin;
    const titleX = drawReportLogo(page, logo, y, logoBoxHeight);
    page.drawText(printable(input.tenantName, 80), { x: titleX, y: y - 12, size: 11, font: bold, color: colors.ink });
    page.drawText("Fechamento e convertidos", { x: titleX, y: y - 27, size: 15, font: bold, color: colors.ink });
    const meta = [input.periodLabel, input.scopeLabel, input.filterLabel].filter(Boolean).join(" · ");
    page.drawText(printable(meta, 160), { x: titleX, y: y - 41, size: 8, font: regular, color: colors.muted });
    const generated = printable(`Gerado em ${dateTimeLabel(generatedAt)}${input.generatedBy ? ` por ${input.generatedBy}` : ""}`, 90);
    page.drawText(generated, { x: pageWidth - margin - regular.widthOfTextAtSize(generated, 8), y: y - 14, size: 8, font: regular, color: colors.muted });
    y -= logoBoxHeight + 12;
    page.drawLine({ start: { x: margin, y }, end: { x: pageWidth - margin, y }, thickness: 0.7, color: colors.border });
    y -= 12;
  };

  const drawSummary = () => {
    const s = input.summary;
    const boxes: Array<[string, string]> = [
      ["Em fechamento agora", `${s.closingCount.toLocaleString("pt-BR")} · ${formatBrl(s.closingValue)}`],
      ["Convertidos no período", `${s.convertedCount.toLocaleString("pt-BR")} · ${formatBrl(s.convertedValue)}`],
      ["Vidas convertidas", s.convertedLives.toLocaleString("pt-BR")],
      ["Saída do fechamento", s.leftClosing ? `${exitRateLabel(s)} (${s.closedFromClosing} de ${s.leftClosing})` : "Sem saídas"],
    ];
    const boxWidth = tableWidth / boxes.length;
    const boxHeight = 40;
    boxes.forEach(([label, value], index) => {
      const x = margin + index * boxWidth;
      page.drawRectangle({ x, y: y - boxHeight, width: boxWidth - 6, height: boxHeight, color: colors.stripe, borderColor: colors.border, borderWidth: 0.45 });
      page.drawText(printable(label, 40), { x: x + 8, y: y - 14, size: 7, font: regular, color: colors.muted });
      page.drawText(printable(value, 40), { x: x + 8, y: y - 31, size: 11, font: bold, color: colors.ink });
    });
    y -= boxHeight + 16;
  };

  const drawTableHeader = (columns: Column[]) => {
    const headerY = y - headerHeight;
    page.drawRectangle({ x: margin, y: headerY, width: tableWidth, height: headerHeight, color: colors.header });
    let x = margin;
    for (const column of columns) {
      cell(column.label, x, headerY, column.width, bold, column.align, colors.headerText);
      x += column.width;
    }
    y = headerY;
  };

  const drawSection = (title: string, rows: ClosingReportRow[], closing: boolean, empty: string) => {
    const columns = columnsFor(closing);
    if (y - 18 - headerHeight - rowHeight * 2 < margin + footerSpace) addPage();
    const total = rows.reduce((sum, row) => sum + (row.monthlyValue ?? 0), 0);
    page.drawText(printable(`${title} (${rows.length})`, 80), { x: margin, y: y - 12, size: 11, font: bold, color: colors.ink });
    const totalLabel = printable(`${formatBrl(total)} por mês`, 40);
    page.drawText(totalLabel, { x: pageWidth - margin - bold.widthOfTextAtSize(totalLabel, 10), y: y - 12, size: 10, font: bold, color: colors.ink });
    y -= 20;
    drawTableHeader(columns);

    if (!rows.length) {
      const emptyY = y - rowHeight;
      page.drawRectangle({ x: margin, y: emptyY, width: tableWidth, height: rowHeight, borderColor: colors.border, borderWidth: 0.45 });
      drawCell(page, empty, margin, emptyY, tableWidth, regular, 8, colors.muted);
      y = emptyY - 18;
      return;
    }

    for (const row of rows) {
      const proofText = row.proof
        ? `${PROOF_SENDER_LABELS[row.proof.sender]}, ${shortDate(row.proof.at)}: "${pdfText(row.proof.quote)}"`
        : "Sem trecho na conversa que comprove.";
      const proofLines = wrap(proofText, italic, 7.5, tableWidth - 14, 2);
      const blockHeight = rowHeight + proofLines.length * 10 + 6;
      if (y - blockHeight < margin + footerSpace) {
        addPage();
        drawTableHeader(columns);
      }
      const rowY = y - rowHeight;
      page.drawRectangle({ x: margin, y: y - blockHeight, width: tableWidth, height: blockHeight, borderColor: colors.border, borderWidth: 0.4 });
      const stageCell = closing
        ? CLOSING_STAGE_LABELS[row.stage]
        : row.proposalNumber ?? (row.registrationPending ? "Venda a registrar" : "-");
      const values = [
        row.name,
        row.phone ?? "-",
        stageCell,
        row.brokerName ?? "-",
        row.branchName ?? "-",
        row.planName ?? "-",
        row.lives ? row.lives.toLocaleString("pt-BR") : "-",
        row.monthlyValue ? formatBrl(row.monthlyValue) : "-",
        shortDate(row.since),
      ];
      let x = margin;
      columns.forEach((column, position) => {
        const missing = values[position] === "-" || (!closing && position === 2 && row.registrationPending && !row.proposalNumber);
        cell(pdfText(values[position]) || "-", x, rowY, column.width, position === 0 || position === 7 ? bold : regular, column.align, missing ? colors.muted : colors.ink);
        x += column.width;
      });
      proofLines.forEach((line, index) => {
        page.drawText(line, { x: margin + 7, y: rowY - 6 - index * 10, size: 7.5, font: italic, color: row.proof ? colors.ink : colors.muted });
      });
      y -= blockHeight;
    }
    y -= 18;
  };

  addPage();
  drawSummary();
  const closingRows = input.rows.filter((row) => row.situation === "closing");
  const convertedRows = input.rows.filter((row) => row.situation === "converted");
  drawSection("Em fechamento", closingRows, true, "Ninguém em Documentação pendente ou Em análise neste filtro.");
  drawSection("Convertidos no período", convertedRows, false, "Nenhuma venda convertida neste período e filtro.");

  const legend = "Em fechamento: Documentação pendente ou Em análise agora. Convertido: virou Convertido no período e continua assim. A frase vem do WhatsApp do lead.";
  if (y - 14 < margin + footerSpace) addPage();
  page.drawText(printable(legend, 200), { x: margin, y: y - 4, size: 7, font: regular, color: colors.muted });

  drawReportFooters(pdf, `${input.tenantName} · Negociações · Fechamento e convertidos`, regular);
  return new Uint8Array(await pdf.save());
}

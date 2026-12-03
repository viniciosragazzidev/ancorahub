import "server-only";

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import * as XLSX from "xlsx";

import { KIND_LABEL, type RequestKind } from "./contracts";
import { formatCents, formatDate } from "./format";

export type PaymentReportRow = {
  brokerName: string;
  brokerCode: string | null;
  brokerCpf: string | null;
  clientName: string;
  kind: RequestKind;
  carrier: string;
  amountCents: number;
  paymentDueDate: string;
};

const HEADERS = ["Corretor", "Código", "CPF do corretor", "Cliente", "Tipo", "Operadora", "Valor (R$)", "Data prevista"];

function cpf(value: string | null) {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits.length === 11 ? `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}` : "";
}

/** Planilha para a empresa de pagamento: uma linha por pagamento e o total no fim. */
export function buildPaymentsXlsx(rows: PaymentReportRow[], day: string): Buffer {
  const total = rows.reduce((sum, row) => sum + row.amountCents, 0);
  const data = [
    HEADERS,
    ...rows.map((row) => [row.brokerName, row.brokerCode ?? "", cpf(row.brokerCpf), row.clientName, KIND_LABEL[row.kind], row.carrier, row.amountCents / 100, formatDate(row.paymentDueDate)]),
    [],
    ["Total", "", "", "", "", "", total / 100, formatDate(day)],
  ];
  const sheet = XLSX.utils.aoa_to_sheet(data);
  sheet["!cols"] = [{ wch: 30 }, { wch: 10 }, { wch: 16 }, { wch: 36 }, { wch: 14 }, { wch: 18 }, { wch: 14 }, { wch: 14 }];
  for (let index = 1; index <= rows.length + 2; index += 1) {
    const cell = sheet[XLSX.utils.encode_cell({ r: index, c: 6 })];
    if (cell && typeof cell.v === "number") cell.z = "#,##0.00";
  }
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Pagamentos");
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

/** PDF pronto para anexar: título com a data, tabela e total. Helvetica cobre os acentos do português. */
export async function buildPaymentsPdf(rows: PaymentReportRow[], day: string, companyName: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.043, 0.043, 0.07);
  const muted = rgb(0.4, 0.4, 0.45);
  const line = rgb(0.9, 0.9, 0.92);
  const width = 842;
  const height = 595;
  const margin = 36;
  const columns = [
    { label: "Corretor", x: margin, w: 170 },
    { label: "Código", x: margin + 172, w: 50 },
    { label: "CPF", x: margin + 224, w: 90 },
    { label: "Cliente", x: margin + 316, w: 190 },
    { label: "Tipo", x: margin + 508, w: 80 },
    { label: "Operadora", x: margin + 590, w: 100 },
    { label: "Valor", x: margin + 692, w: 78, right: true },
  ];
  const fit = (text: string, size: number, max: number) => {
    let value = text;
    while (value.length > 1 && font.widthOfTextAtSize(value, size) > max) value = value.slice(0, -1);
    return value === text ? text : `${value.slice(0, -1)}…`;
  };
  let page = pdf.addPage([width, height]);
  let y = height - margin;
  const header = () => {
    page.drawText(`Pagamentos de ${formatDate(day)}`, { x: margin, y: y - 18, size: 18, font: bold, color: ink });
    page.drawText(`${companyName} · ${rows.length} ${rows.length === 1 ? "pagamento" : "pagamentos"}`, { x: margin, y: y - 36, size: 10, font, color: muted });
    y -= 64;
    for (const column of columns) {
      const text = column.label;
      const x = column.right ? column.x + column.w - font.widthOfTextAtSize(text, 9) : column.x;
      page.drawText(text, { x, y, size: 9, font, color: muted });
    }
    y -= 8;
    page.drawLine({ start: { x: margin, y }, end: { x: width - margin, y }, thickness: 0.6, color: line });
    y -= 16;
  };
  header();
  for (const row of rows) {
    if (y < margin + 40) {
      page = pdf.addPage([width, height]);
      y = height - margin;
      header();
    }
    const values = [row.brokerName, row.brokerCode ?? "", cpf(row.brokerCpf), row.clientName, KIND_LABEL[row.kind], row.carrier, formatCents(row.amountCents)];
    columns.forEach((column, index) => {
      const text = fit(values[index] ?? "", 9.5, column.w);
      const x = column.right ? column.x + column.w - font.widthOfTextAtSize(text, 9.5) : column.x;
      page.drawText(text, { x, y, size: 9.5, font, color: ink });
    });
    y -= 6;
    page.drawLine({ start: { x: margin, y }, end: { x: width - margin, y }, thickness: 0.4, color: line });
    y -= 14;
  }
  const total = formatCents(rows.reduce((sum, row) => sum + row.amountCents, 0));
  y -= 6;
  page.drawText("Total", { x: margin, y, size: 11, font: bold, color: ink });
  page.drawText(total, { x: width - margin - bold.widthOfTextAtSize(total, 11), y, size: 11, font: bold, color: ink });
  return pdf.save();
}

"use client";
import { useState } from "react";
import { formatCents } from "../contracts";
import type { ProofRow } from "../proofs";
import { ErpCell, ErpList, type ErpColumn } from "../ui/erp-kit";
import { formatDay } from "./payout-parts";
import { PdfViewer, proofDocument, type PdfDocument } from "./pdf-viewer";

/** Pagamentos confirmados do mês; a linha abre o comprovante em tela cheia (04/12/2026). */
export function ProofList({ rows, title, emptyText }: { rows: ProofRow[]; title: string; emptyText: string }) {
  const [doc, setDoc] = useState<PdfDocument | null>(null);
  const columns: ErpColumn<ProofRow>[] = [
    { id: "who", label: "Pagamento", primary: true, render: (row) => <ErpCell title={row.beneficiaryName ?? row.description} sub={`${row.kindLabel} · ${row.reference}`} /> },
    { id: "number", label: "Comprovante", nowrap: true, render: (row) => row.number },
    { id: "paidOn", label: "Data", nowrap: true, secondary: true, render: (row) => formatDay(row.paidOn) },
    { id: "amount", label: "Valor", numeric: true, render: (row) => `${row.incoming ? "+" : "−"} ${formatCents(row.amountCents)}` },
  ];
  return <>
    <ErpList title={title} count={rows.length} countLabel={["comprovante", "comprovantes"]} columns={columns} rows={rows} rowKey={(row) => row.id}
      onRowOpen={(row) => setDoc(proofDocument(row, row.beneficiaryName ?? row.reference))} emptyTitle="Nenhum pagamento neste mês" emptyText={emptyText} />
    <PdfViewer doc={doc} onClose={() => setDoc(null)} />
  </>;
}

import { NextResponse } from "next/server";
import { renderPayoutReceiptPdf } from "@/features/erp/pdf/payment-documents-pdf";
import { getReceiptForPdf } from "@/features/erp/proofs";

/** Recibo de repasse em PDF. `?baixar=1` faz o navegador salvar; sem ele, abre no visualizador. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const data = await getReceiptForPdf(id);
    const pdf = await renderPayoutReceiptPdf({ receipt: data.receipt, company: data.company, beneficiaryCpf: data.beneficiaryCpf, digest: data.digest, reversedCents: data.reversedCents });
    const download = new URL(request.url).searchParams.get("baixar") === "1";
    return new NextResponse(Buffer.from(pdf), { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="recibo-${data.receipt.number}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    console.error("erp.receipt_pdf_failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Recibo indisponível ou sem acesso." }, { status: 404 });
  }
}

import { NextResponse } from "next/server";
import { renderPaymentProofPdf } from "@/features/erp/pdf/payment-documents-pdf";
import { getPaymentProof } from "@/features/erp/proofs";

/** Comprovante de pagamento em PDF. `?baixar=1` faz o navegador salvar; sem ele, abre no visualizador. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const proof = await getPaymentProof(id);
    const pdf = await renderPaymentProofPdf(proof);
    const download = new URL(request.url).searchParams.get("baixar") === "1";
    return new NextResponse(Buffer.from(pdf), { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="comprovante-${proof.number}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    console.error("erp.payment_proof_failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Comprovante indisponível ou sem acesso." }, { status: 404 });
  }
}

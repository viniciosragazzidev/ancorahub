import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { requestFailure, requestViewer } from "@/features/erp/requests/errors";
import { uploadRequestPdf } from "@/features/erp/requests/service";

export const runtime = "nodejs";

const LABEL = { proposal: "a proposta", proof: "o comprovante de pagamento", boleto: "o boleto" } as const;

/**
 * Sobe um PDF da solicitação por pedido (o proxy guarda só 10 MB do corpo, então dois PDFs grandes não cabem juntos).
 * FormData: which (proposal | proof | boleto), file. Devolve { key, name } para a criação ou o reenvio.
 */
export async function POST(request: NextRequest) {
  try {
    const form = await request.formData();
    const which = z.enum(["proposal", "proof", "boleto"]).parse(form.get("which"));
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: `Suba ${LABEL[which]} em PDF.` }, { status: 400 });
    return NextResponse.json(await uploadRequestPdf(await requestViewer(), file, LABEL[which]));
  } catch (error) {
    return NextResponse.json({ error: requestFailure(error, "Não consegui guardar o PDF agora. O PDF continua escolhido.") }, { status: 400 });
  }
}

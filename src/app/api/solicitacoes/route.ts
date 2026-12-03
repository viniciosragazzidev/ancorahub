import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { REQUEST_KINDS } from "@/features/erp/requests/contracts";
import { requestFailure, requestViewer } from "@/features/erp/requests/errors";
import { createDraft } from "@/features/erp/requests/service";

export const runtime = "nodejs";

/**
 * Etapa 2 da Nova Solicitação: sobe a proposta e o comprovante (até 10 MB cada) e a Sasá lê.
 * Rota e não ação de servidor porque as ações aceitam só 1 MB. FormData: kind, leadId?, proposal, proof.
 */
export async function POST(request: NextRequest) {
  try {
    const form = await request.formData();
    const kind = z.enum(REQUEST_KINDS).parse(form.get("kind"));
    const leadIdRaw = form.get("leadId");
    const proposal = form.get("proposal");
    const proof = form.get("proof");
    if (!(proposal instanceof File) || !(proof instanceof File)) return NextResponse.json({ error: "Suba a proposta e o comprovante em PDF." }, { status: 400 });
    const result = await createDraft(await requestViewer(), { kind, leadId: typeof leadIdRaw === "string" && leadIdRaw ? leadIdRaw : null, proposal, proof });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: requestFailure(error, "Não consegui guardar os PDFs agora. Os PDFs continuam escolhidos.") }, { status: 400 });
  }
}


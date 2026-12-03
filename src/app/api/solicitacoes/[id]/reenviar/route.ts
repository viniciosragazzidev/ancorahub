import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";

import { requestFailure, requestViewer } from "@/features/erp/requests/errors";
import { resubmitRequest } from "@/features/erp/requests/service";

export const runtime = "nodejs";

/** Tela 06: troca a proposta e/ou o comprovante e a solicitação volta para quem devolveu. FormData: proposal?, proof?. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const form = await request.formData();
    const proof = form.get("proof");
    const proposal = form.get("proposal");
    const result = await resubmitRequest(await requestViewer(), {
      id,
      proof: proof instanceof File && proof.size ? proof : null,
      proposal: proposal instanceof File && proposal.size ? proposal : null,
    });
    for (const path of ["/solicitacoes", "/equipe/solicitacoes", "/financeiro/solicitacoes", "/autorizacoes"]) revalidatePath(path);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: requestFailure(error, "Não consegui reenviar agora. A solicitação continua devolvida.") }, { status: 400 });
  }
}

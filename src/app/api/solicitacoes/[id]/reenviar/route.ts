import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { requestFailure, requestViewer } from "@/features/erp/requests/errors";
import { resubmitRequest } from "@/features/erp/requests/service";

export const runtime = "nodejs";

const stored = z.object({ key: z.string().min(1).max(400), name: z.string().max(180) }).nullable().optional();
const body = z.object({ proof: stored, proposal: stored });

/** Tela 06: com o PDF novo já guardado por /api/solicitacoes/arquivo, a solicitação volta para quem devolveu. JSON: proof?, proposal?. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const input = body.parse(await request.json());
    const result = await resubmitRequest(await requestViewer(), { id, proof: input.proof ?? null, proposal: input.proposal ?? null });
    for (const path of ["/solicitacoes", "/equipe/solicitacoes", "/financeiro/solicitacoes", "/autorizacoes"]) revalidatePath(path);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: requestFailure(error, "Não consegui reenviar agora. A solicitação continua devolvida.") }, { status: 400 });
  }
}

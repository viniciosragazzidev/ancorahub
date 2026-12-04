import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { REQUEST_KINDS } from "@/features/erp/requests/contracts";
import { requestFailure, requestViewer } from "@/features/erp/requests/errors";
import { createDraft } from "@/features/erp/requests/service";

export const runtime = "nodejs";

const stored = z.object({ key: z.string().min(1).max(400), name: z.string().max(180) });
const body = z.object({ kind: z.enum(REQUEST_KINDS), leadId: z.string().max(64).nullable().optional(), proposal: stored, proof: stored, boleto: stored.nullable().optional() });

/**
 * Etapa 2 da Nova Solicitação: os PDFs já subiram um a um por /api/solicitacoes/arquivo; aqui a Sasá lê e o rascunho nasce.
 * JSON: kind, leadId?, proposal {key,name}, proof {key,name}, boleto? {key,name}.
 */
export async function POST(request: NextRequest) {
  try {
    const input = body.parse(await request.json());
    const result = await createDraft(await requestViewer(), { kind: input.kind, leadId: input.leadId || null, proposal: input.proposal, proof: input.proof, boleto: input.boleto ?? null });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: requestFailure(error, "Não consegui ler os PDFs agora. Os PDFs continuam escolhidos.") }, { status: 400 });
  }
}

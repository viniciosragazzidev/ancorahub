import { NextResponse, type NextRequest } from "next/server";

import { fileKeyFor, RequestError } from "@/features/erp/requests/service";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { downloadR2Object } from "@/shared/storage/r2-storage";

/** Proposta, comprovante ou boleto de uma solicitação; o acesso é o mesmo da solicitação (canViewRequest). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tipo = request.nextUrl.searchParams.get("tipo");
  const which = tipo === "comprovante" ? "comprovante" : tipo === "boleto" ? "boleto" : "proposta";
  try {
    const context = await getRequiredTenantContext();
    const file = await fileKeyFor({ tenantId: context.tenantId, userId: context.userId, role: context.role, jobTitle: context.jobTitle, branchId: context.branchId, branchIds: context.branchIds }, id, which);
    const blob = await downloadR2Object(file.key);
    return new NextResponse(blob, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if (error instanceof RequestError) return NextResponse.json({ error: error.message }, { status: 404 });
    console.error("[erp-requests] download falhou", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Não consegui abrir o arquivo agora." }, { status: 502 });
  }
}

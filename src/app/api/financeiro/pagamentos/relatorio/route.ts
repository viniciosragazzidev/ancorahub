import { NextResponse, type NextRequest } from "next/server";

import { buildPaymentsPdf, buildPaymentsXlsx } from "@/features/erp/requests/report";
import { paymentsForDay, RequestError } from "@/features/erp/requests/service";
import { todayIso } from "@/features/erp/requests/format";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

/** Relatório dos pagamentos de um dia para a empresa de pagamento: ?data=yyyy-mm-dd&formato=xlsx|pdf. */
export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("data");
  const day = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : todayIso();
  const format = request.nextUrl.searchParams.get("formato") === "pdf" ? "pdf" : "xlsx";
  try {
    const context = await getRequiredTenantContext();
    const { rows, companyName } = await paymentsForDay({ tenantId: context.tenantId, userId: context.userId, role: context.role, jobTitle: context.jobTitle, branchId: context.branchId, branchIds: context.branchIds }, day);
    const name = `pagamentos-${day}.${format}`;
    if (format === "pdf") {
      const bytes = await buildPaymentsPdf(rows, day, companyName);
      return new NextResponse(Buffer.from(bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
    }
    const buffer = buildPaymentsXlsx(rows, day);
    return new NextResponse(new Uint8Array(buffer), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof RequestError) return NextResponse.json({ error: error.message }, { status: 403 });
    console.error("[erp-requests] relatório falhou", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Não consegui gerar o relatório agora." }, { status: 502 });
  }
}

import { isOutsideManagerScope } from "@/features/manager-scope/manager-routes";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import { hasCapability } from "@/shared/auth/permissions";
import { fetchDistributionLog } from "@/features/lead-distribution/broker-summary-service";
import { encodeDistributionLogPdf } from "@/features/lead-distribution/distribution-log-pdf";
import { isContextUnit } from "@/shared/auth/unit-scope";

export const dynamic = "force-dynamic";
const querySchema = z.object({ start: z.coerce.date(), end: z.coerce.date(), branchId: z.string().optional() });

export async function GET(request: Request) {
  try {
    const context = await getRequiredTenantContext();
    // Relatório da distribuição e dos plantões: fora do gestor desde 10/11 (os plantões misturam unidades).
    // Gestor de unidade (28/11): exporta o Resumo só da própria unidade; sem unidade, nada (fail closed).
    if (isOutsideManagerScope(context.role, context.jobTitle) && !context.branchId) return NextResponse.json({ error: "Relatório indisponível para o gestor sem unidade." }, { status: 403 });
    if ((context.role !== "director" && context.role !== "manager") || !hasCapability(context.role, "exportar_relatorios_operacionais", context.jobTitle)) {
      return NextResponse.json({ error: "Sem permissão para exportar este resumo." }, { status: 403 });
    }
    const parsed = querySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    if (parsed.end < parsed.start || (parsed.end.getTime() - parsed.start.getTime()) / 86_400_000 > 366) throw new Error("Escolha um período de até 366 dias.");
    const branchId = context.role === "manager" ? context.branchId : parsed.branchId;
    if (context.role === "manager" && parsed.branchId && !isContextUnit(context, parsed.branchId)) return NextResponse.json({ error: "Unidade fora do seu escopo." }, { status: 403 });
    const db = getDatabase();
    const [rows, branchRow, tenantRow] = await Promise.all([
      fetchDistributionLog(context.tenantId, { startDate: parsed.start, endDate: parsed.end, branchId }),
      branchId ? db.select({ name: schema.branches.name }).from(schema.branches).where(eq(schema.branches.id, branchId)).limit(1) : Promise.resolve([]),
      db.select({ name: schema.tenants.name, logoUrl: schema.tenants.logoUrl }).from(schema.tenants).where(eq(schema.tenants.id, context.tenantId)).limit(1),
    ]);
    const branchLabel = branchId ? (branchRow[0]?.name ?? "Unidade selecionada") : "Todas as unidades";
    const tenant = tenantRow[0];
    const body = await encodeDistributionLogPdf({
      rows,
      startDate: parsed.start,
      endDate: parsed.end,
      branchLabel,
      tenantName: tenant?.name ?? "AncoraHub",
      tenantLogoUrl: tenant?.logoUrl,
    });
    await db.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "report", entidadeId: "distribution-summary", acao: `report.generated:distribution-summary:${rows.length}:pdf` });
    return new NextResponse(body.buffer as ArrayBuffer, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="resumo-distribuicao-${parsed.start.toISOString().slice(0, 10)}-a-${parsed.end.toISOString().slice(0, 10)}.pdf"`, "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível gerar o PDF." }, { status: 400 });
  }
}

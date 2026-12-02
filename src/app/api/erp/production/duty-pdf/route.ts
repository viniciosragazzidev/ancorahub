import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { ErpError } from "@/features/erp/contracts";
import { getProductionData } from "@/features/erp/production";
import { encodeProductionDutyPdf } from "@/features/erp/production-duty-pdf";
import { DUTY_SORT_LABELS, DUTY_SORTS, mergeProductionWithDuty, sortAndFilterDutyRows, summarizeDutyProduction, type DutySort } from "@/features/erp/production-import";
import { formatCompetence } from "@/features/erp/ui/format";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/erp/production/duty-pdf?competence=2026-11&sort=production&zero=1&q=ana
 * PDF de Produção x plantões com a mesma permissão, ordem, filtro e busca da tela Financeiro › Produção.
 */
export async function GET(request: Request) {
  try {
    const context = await getRequiredTenantContext();
    const params = new URL(request.url).searchParams;
    const data = await getProductionData({ competence: params.get("competence") ?? undefined });
    if (!data.ready) return NextResponse.json({ error: data.message }, { status: 409 });
    if (data.dutyError) return NextResponse.json({ error: `Não consegui ler os plantões agora: ${data.dutyError}` }, { status: 503 });
    const rawSort = params.get("sort") ?? "";
    const sort: DutySort = (DUTY_SORTS as readonly string[]).includes(rawSort) ? (rawSort as DutySort) : "production";
    const onlyZero = params.get("zero") === "1";
    const query = (params.get("q") ?? "").slice(0, 80);
    const merged = mergeProductionWithDuty(data.entries, data.duty);
    const totalMonthlyCents = data.entries.reduce((sum, entry) => sum + entry.monthlyCents, 0);
    const summary = summarizeDutyProduction(merged, totalMonthlyCents);
    const rows = sortAndFilterDutyRows(merged, { sort, onlyZero, query });
    const db = getDatabase();
    const [tenant] = await db.select({ name: schema.tenants.name, logoUrl: schema.tenants.logoUrl }).from(schema.tenants).where(eq(schema.tenants.id, context.tenantId)).limit(1);
    const filterLabel = [DUTY_SORT_LABELS[sort], onlyZero ? "só plantão sem produção" : null, query ? `busca "${query}"` : null].filter(Boolean).join(" · ");
    const body = await encodeProductionDutyPdf({
      rows,
      summary,
      totalMonthlyCents,
      monthLabel: formatCompetence(data.competence, "long"),
      filterLabel,
      tenantName: tenant?.name ?? "AncoraHub",
      tenantLogoUrl: tenant?.logoUrl,
    });
    await db.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "report", entidadeId: "production-duty", acao: `report.generated:production-duty:${data.competence}:${rows.length}:pdf` });
    return new NextResponse(body.buffer as ArrayBuffer, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="producao-x-plantoes-${data.competence}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const status = error instanceof ErpError ? 403 : 400;
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível gerar o PDF." }, { status });
  }
}

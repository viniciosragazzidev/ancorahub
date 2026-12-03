import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { CLOSING_PERIOD_LABELS, resolveClosingPeriod, summarizeClosingReport } from "@/features/negotiations/closing-report-model";
import { encodeClosingReportPdf } from "@/features/negotiations/closing-report-pdf";
import { getClosingReport } from "@/features/negotiations/closing-report-queries";
import { filterClosingReportRows } from "@/features/negotiations/closing-report-filter";
import { canOpenNegotiations } from "@/features/negotiations/negotiation-scope";
import { canAccessNegotiations } from "@/features/negotiations/queries";
import { getFeatureFlag } from "@/features/system-settings/queries";
import { hasPermission } from "@/shared/auth/permissions";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import { FEATURE_FLAGS } from "@/shared/feature-flags/catalog";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/negociacoes/fechamento-pdf?periodo=mes&unidade=&corretor=&situacao=f&q=
 * PDF de Fechamento e convertidos com a mesma permissão, escopo e filtros da aba em Negociações.
 */
export async function GET(request: Request) {
  try {
    const context = await getRequiredTenantContext();
    const enabled = await getFeatureFlag(FEATURE_FLAGS.NEGOTIATIONS_AREA).catch(() => "false");
    if (!canOpenNegotiations(context.role, enabled === "true", hasPermission(context.role, "ver_dashboard_equipe")) || !canAccessNegotiations(context)) {
      return NextResponse.json({ error: "Sem acesso a Negociações." }, { status: 403 });
    }
    const params = new URL(request.url).searchParams;
    const period = resolveClosingPeriod({ period: params.get("periodo"), de: params.get("de"), ate: params.get("ate") });
    const data = await getClosingReport(context, { branchId: params.get("unidade"), period });
    const filters = {
      situation: params.get("situacao"),
      brokerId: params.get("corretor"),
      query: (params.get("q") ?? "").slice(0, 80),
    };
    const rows = filterClosingReportRows(data.rows, filters);
    const filtered = rows.length !== data.rows.length;
    const summary = filtered ? summarizeClosingReport(rows, { left: data.summary.leftClosing, closed: data.summary.closedFromClosing }) : data.summary;
    const brokerName = filters.brokerId ? data.brokers.find((broker) => broker.id === filters.brokerId)?.name ?? null : null;
    const filterLabel = [brokerName, filters.query ? `busca "${filters.query}"` : null].filter(Boolean).join(" · ") || null;

    const db = getDatabase();
    const [[tenant], [viewer]] = await Promise.all([
      db.select({ name: schema.tenants.name, logoUrl: schema.tenants.logoUrl }).from(schema.tenants).where(eq(schema.tenants.id, context.tenantId)).limit(1),
      db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, context.userId)).limit(1),
    ]);
    const scopeLabel = data.scope.branchName ?? (data.scope.role === "supervisor" ? "Sua equipe" : "Todas as unidades");
    const body = await encodeClosingReportPdf({
      rows,
      summary,
      periodLabel: period.period === "mes" || period.period === "mes-passado" ? period.label.replace(/^./, (letter) => letter.toUpperCase()) : `${CLOSING_PERIOD_LABELS[period.period]}: ${period.label}`,
      scopeLabel,
      filterLabel,
      generatedBy: viewer?.name?.split(" ")[0] ?? null,
      tenantName: tenant?.name ?? "AncoraHub",
      tenantLogoUrl: tenant?.logoUrl,
    });
    await db.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "report", entidadeId: "negotiations-closing", acao: `report.generated:negotiations-closing:${period.fromDay}:${period.toDay}:${rows.length}:pdf` });
    return new NextResponse(body.buffer as ArrayBuffer, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="fechamento-e-convertidos-${period.fromDay}-a-${period.toDay}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("[negotiations-closing-pdf] failed", { error: error instanceof Error ? error.message.slice(0, 200) : "unknown" });
    return NextResponse.json({ error: "Não foi possível gerar o PDF agora." }, { status: 500 });
  }
}

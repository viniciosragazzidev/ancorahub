import { NextRequest, NextResponse } from "next/server";

import { reviewClosingLeads, reviewConvertedLeads } from "@/features/conversation-intelligence/sale-review";
import { backgroundRoute } from "@/shared/db/background-pool";
import { isBearerAuthorized } from "@/shared/http/bearer-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Reavaliação dos convertidos sem venda registrada (03/12, rodada à mão pelo terminal do Coolify, não é agendada).
 * ?etapa=fechamento relê Documentação pendente e Em análise em vez dos convertidos. Sem ?aplicar=1 é só prévia. ?depois=<id> continua de onde a anterior parou. Ver docs/runbooks/reavaliar-convertidos.md.
 */
async function handle(request: NextRequest) {
  if (!isBearerAuthorized(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  const params = request.nextUrl.searchParams;
  try {
    const options = {
      apply: params.get("aplicar") === "1",
      after: params.get("depois"),
      limit: Number(params.get("limite")) || undefined,
      tenantId: params.get("empresa"),
    };
    const result = params.get("etapa") === "fechamento" ? await reviewClosingLeads(options) : await reviewConvertedLeads(options);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error("[reavaliar-convertidos] failed", error instanceof Error ? { name: error.name, message: error.message.slice(0, 200) } : { name: "UnknownError" });
    return NextResponse.json({ success: false }, { status: 500 });
  }
}

export const GET = backgroundRoute(handle);
export const POST = backgroundRoute(handle);

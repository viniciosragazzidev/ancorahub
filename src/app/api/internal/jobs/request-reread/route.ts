import { NextRequest, NextResponse } from "next/server";

import { rereadOldRequests } from "@/features/erp/requests/reread";
import { withJobHeartbeat } from "@/features/live-status/heartbeat";
import { backgroundRoute } from "@/shared/db/background-pool";
import { withJobLease } from "@/shared/db/job-lease";
import { isBearerAuthorized } from "@/shared/http/bearer-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Releitura das propostas antigas (08/12/2026): até 5 por rodada com a leitura atual, completando só o que está
 * vazio. Quando `left` chega a 0, cada rodada não faz nada. Scheduled Task do Coolify: docs/runbooks/coolify-scheduled-tasks.md.
 */
async function handle(request: NextRequest) {
  if (!isBearerAuthorized(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await withJobLease("request-reread", 280_000, () => rereadOldRequests());
    if (!result.acquired) return NextResponse.json({ success: true, skipped: "running" });
    return NextResponse.json({ success: true, ...result.value });
  } catch (error) {
    console.error("[request-reread] failed", error);
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : "request_reread_failed" }, { status: 500 });
  }
}

export const GET = backgroundRoute(withJobHeartbeat("request-reread", handle));
export const POST = backgroundRoute(withJobHeartbeat("request-reread", handle));

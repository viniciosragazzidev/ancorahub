import { NextRequest, NextResponse } from "next/server";

import { withJobHeartbeat } from "@/features/live-status/heartbeat";
import { runOutreachTick } from "@/features/prospecting/outreach-service";
import { runProspectingTick } from "@/features/prospecting/search-job";
import { backgroundRoute } from "@/shared/db/background-pool";
import { isBearerAuthorized } from "@/shared/http/bearer-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Busca e abordagem da Prospecção (Coolify, a cada minuto): ver docs/runbooks/coolify-scheduled-tasks.md.
 * As duas andam juntas, cada uma com a sua trava: a busca lê sites, a abordagem manda e responde mensagens.
 */
async function handle(request: NextRequest) {
  if (!isBearerAuthorized(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const [search, outreach] = await Promise.allSettled([runProspectingTick(), runOutreachTick()]);
    if (search.status === "rejected" && outreach.status === "rejected") throw search.reason;
    for (const failed of [search, outreach]) {
      if (failed.status === "rejected") console.error("[prospecting cron] part failed", failed.reason instanceof Error ? failed.reason.message.slice(0, 200) : "unknown_error");
    }
    return NextResponse.json({
      success: true,
      result: { search: search.status === "fulfilled" ? search.value : null, outreach: outreach.status === "fulfilled" ? outreach.value : null },
    });
  } catch (error) {
    console.error("[prospecting cron] failed", error instanceof Error ? error.message.slice(0, 200) : "unknown_error");
    return NextResponse.json({ success: false, error: "Prospecting unavailable" }, { status: 500 });
  }
}

async function handleGET(request: NextRequest) { return handle(request); }
async function handlePOST(request: NextRequest) { return handle(request); }

// Jobs and webhooks run on their own DB sockets, never the ones serving pages (24/10).
export const GET = backgroundRoute(withJobHeartbeat("prospecting", handleGET));
export const POST = backgroundRoute(withJobHeartbeat("prospecting", handlePOST));

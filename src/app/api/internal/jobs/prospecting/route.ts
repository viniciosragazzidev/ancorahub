import { NextRequest, NextResponse } from "next/server";

import { withJobHeartbeat } from "@/features/live-status/heartbeat";
import { runProspectingTick } from "@/features/prospecting/search-job";
import { backgroundRoute } from "@/shared/db/background-pool";
import { isBearerAuthorized } from "@/shared/http/bearer-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Busca da Prospecção (Coolify, a cada minuto): ver docs/runbooks/coolify-scheduled-tasks.md. */
async function handle(request: NextRequest) {
  if (!isBearerAuthorized(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json({ success: true, result: await runProspectingTick() });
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

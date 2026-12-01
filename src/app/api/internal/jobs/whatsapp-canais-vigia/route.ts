import { NextRequest, NextResponse } from "next/server";

import { runChannelWatch } from "@/features/communication-channels/channel-watch";
import { withJobHeartbeat } from "@/features/live-status/heartbeat";
import { backgroundRoute } from "@/shared/db/background-pool";
import { isBearerAuthorized } from "@/shared/http/bearer-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Vigia dos números da Meta: avisa a direção quando um número para de mandar eventos e quando volta. */
async function handle(request: NextRequest) {
  if (!isBearerAuthorized(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const vigia = await runChannelWatch();
    return NextResponse.json({ success: true, vigia });
  } catch (error) {
    console.error("[whatsapp-canais-vigia-job] failed", error instanceof Error ? { name: error.name, message: error.message.slice(0, 180) } : { name: "UnknownError" });
    return NextResponse.json({ success: false }, { status: 500 });
  }
}

export const GET = backgroundRoute(withJobHeartbeat("whatsapp-canais-vigia", handle));
export const POST = backgroundRoute(withJobHeartbeat("whatsapp-canais-vigia", handle));

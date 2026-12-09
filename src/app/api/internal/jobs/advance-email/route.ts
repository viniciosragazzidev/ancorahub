import { NextRequest, NextResponse } from "next/server";

import { runAdvanceEmailImport } from "@/features/erp/requests/email-import/run";
import { withJobHeartbeat } from "@/features/live-status/heartbeat";
import { backgroundRoute } from "@/shared/db/background-pool";
import { withJobLease } from "@/shared/db/job-lease";
import { isBearerAuthorized } from "@/shared/http/bearer-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Adiantamento por e-mail (04/12/2026): lê a caixa adiantamentos@ e cria as solicitações de adiantamento.
 * Uma rodada por vez (lease), até 10 mensagens. Idempotente pelo id da mensagem no Gmail.
 * Scheduled Task do Coolify a cada 5 min: docs/runbooks/coolify-scheduled-tasks.md.
 */
async function handle(request: NextRequest) {
  if (!isBearerAuthorized(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await withJobLease("advance-email", 280_000, () => runAdvanceEmailImport());
    if (!result.acquired) return NextResponse.json({ success: true, skipped: "running" });
    return NextResponse.json({ success: true, ...result.value });
  } catch (error) {
    console.error("[advance-email] failed", error);
    // O curl -f do Coolify esconde o corpo da resposta: a causa fica guardada para consulta (09/12/2026).
    await import("@/features/system-settings/queries").then(({ setSystemSetting }) => setSystemSetting("advance_email_last_error", JSON.stringify({ at: new Date().toISOString(), message: error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 600) : String(error).slice(0, 600), stack: error instanceof Error ? (error.stack ?? "").split(String.fromCharCode(10)).slice(0, 6).join(" | ").slice(0, 900) : null }))).catch(() => undefined);
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : "advance_email_failed" }, { status: 500 });
  }
}

// Jobs and webhooks run on their own DB sockets, never the ones serving pages (24/10).
export const GET = backgroundRoute(withJobHeartbeat("advance-email", handle));
export const POST = backgroundRoute(withJobHeartbeat("advance-email", handle));

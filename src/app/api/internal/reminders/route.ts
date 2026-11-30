import { NextResponse } from "next/server";
import { createLeadFeedbackReminders } from "@/features/leads/feedback-reminders";
import { createClientRenewalReminders } from "@/features/customers/renewal-reminders";
import { runTaskOverdueSweep } from "@/features/leads/task-overdue-sweep";
import { runClientReturnedAlerts } from "@/features/leads/client-returned-alerts";
import { remindPendingDutyPhotos } from "@/features/lead-distribution/duty-photo-reminders";
import { backgroundRoute } from "@/shared/db/background-pool";
import { withJobHeartbeat } from "@/features/live-status/heartbeat";
import { isBearerAuthorized } from "@/shared/http/bearer-auth";
import { getRemindersSince } from "@/features/notifications/reminder-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handleGET(request: Request) {
  try {
    const secret = process.env.CRON_SECRET;
    if (!isBearerAuthorized(request, secret)) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    // 30/11/2026: marca "desde" da tarefa. Na primeira rodada ela é gravada agora e nada nascido antes sai
    // (sem o acumulado antigo); cada passo ainda tem idade máxima, chave idempotente e teto por rodada.
    const now = new Date();
    const since = await getRemindersSince(now);
    const [feedback, renewal, overdueTasks, clientReturned, dutyPhotos] = await Promise.all([
      createLeadFeedbackReminders(undefined, { now, since }),
      createClientRenewalReminders(now),
      runTaskOverdueSweep(undefined, { now, since }),
      runClientReturnedAlerts(now, { since }),
      remindPendingDutyPhotos(now, { since }),
    ]);
    // IA › Agentes (30/11/2026): volta automática e vigia de silêncio, só nas empresas com a chave ligada. Falha sozinha.
    const aiAgents = await import("@/features/ai-agents/watch").then(({ runAiAgentsWatch }) => runAiAgentsWatch(now)).catch(() => null);
    return NextResponse.json({ success: true, since: since.toISOString(), feedback, renewal, overdueTasks, clientReturned, dutyPhotos, aiAgents });
  } catch (error) {
    console.error("[Reminders cron] failed", error instanceof Error ? error.message : "unknown_error");
    return NextResponse.json({ success: false, error: "Reminders unavailable" }, { status: 500 });
  }
}

// Jobs and webhooks run on their own DB sockets, never the ones serving pages (24/10).
export const GET = backgroundRoute(withJobHeartbeat("reminders", handleGET));

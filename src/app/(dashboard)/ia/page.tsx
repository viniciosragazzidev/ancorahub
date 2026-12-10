import Link from "next/link";
import { redirect } from "next/navigation";
import { FlaskConical } from "@/components/icons";

import { buildAiHubSections, buildAiHubSummary } from "@/features/ai-qualification/ai-area-hub";
import { countActiveQualifications, getAiRunsSummary } from "@/features/ai-qualification/ai-runs-service";
import { getQualificationAlerts } from "@/features/ai-qualification/alerts-service";
import { listDirectionQuestions } from "@/features/ai-qualification/direction-questions-service";
import { getQualificationTenantSettings } from "@/features/ai-qualification/tenant-settings-service";
import { ComercialPage } from "@/features/comercial-lite/comercial-kit";
import cm from "@/features/comercial-lite/comercial-1a1.module.css";
import { cn } from "@/lib/utils";
import { getUserDisplayInfo } from "@/shared/auth/actions";
import { countPendingReviewCases } from "@/features/conversation-intelligence/training-store";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

import { AiHubView } from "./_components/ai-hub-view";
import { LiveRefresh } from "./_components/live-refresh";

export const dynamic = "force-dynamic";

/** Uma leitura que falha não derruba o hub: o número mostra "Indisponível" e o resto segue. */
async function safely<T>(section: string, loader: () => Promise<T>): Promise<T | null> {
  try {
    return await loader();
  } catch (error) {
    console.error("[ia-hub] section_unavailable", { section, errorType: error instanceof Error ? error.name : "unknown" });
    return null;
  }
}

/**
 * Entrada da área Atendimento IA (25/11/2026; 1:1 com o artifact "Crescimento: IA acompanhar" desde 29/11/2026): o que
 * a IA está fazendo agora e o caminho para acompanhar, montar e ensinar a IA de qualificação. Permissão: a do layout
 * (acessar_qualificacao_ia), como as telas atuais.
 */
export default async function AiAreaPage() {
  const context = await getRequiredTenantContext();
  // Gestor (papel manager) só abre /ia/perguntas na área da IA (26/11); o layout não roda de novo entre abas.
  if (context.role === "manager") redirect("/access-denied");
  const now = new Date();
  const [settings, alerts, activeQualifications, runs, user, questions, pendingReviews] = await Promise.all([
    safely("settings", () => getQualificationTenantSettings(context.tenantId)),
    safely("alerts", () => getQualificationAlerts(context.tenantId, now)),
    safely("active_qualifications", () => countActiveQualifications(context.tenantId)),
    safely("runs", () => getAiRunsSummary(context.tenantId, now)),
    safely("user", () => getUserDisplayInfo()),
    safely("direction_questions", () => listDirectionQuestions(context)),
    safely("pending_reviews", () => countPendingReviewCases(context.tenantId)),
  ]);
  const active = alerts ? alerts.filter((alert) => alert.status === "active") : null;
  const activeAlerts = active ? active.length : null;
  const criticalAlerts = active ? active.filter((alert) => alert.level === "critical").length : null;
  const failures24h = runs ? runs.failed : null;
  const openQuestions = questions?.ready ? questions.rows.filter((row) => row.status === "open").length : null;
  const enabled = settings ? Boolean(settings.enabled) : null;
  const summary = buildAiHubSummary({ enabled, activeQualifications, activeAlerts, failures24h, criticalAlerts, runs24h: runs ? runs.total : null });
  const hubSections = buildAiHubSections(user, { activeAlerts, activeQualifications, failures24h, openQuestions, pendingReviews });
  const pageSummary = [
    enabled === null ? null : enabled ? "IA ligada" : "IA pausada",
    activeQualifications === null ? null : `${activeQualifications.toLocaleString("pt-BR")} ${activeQualifications === 1 ? "lead" : "leads"} em qualificação agora`,
  ].filter(Boolean).join(" · ");

  return (
    <ComercialPage
      title="Atendimento IA"
      summary={pageSummary || undefined}
      actions={(
        <Link href="/qualificacao?tab=simulator" className={cn(cm.pill, cm.quiet)}>
          <FlaskConical aria-hidden="true" />
          Testar no simulador
        </Link>
      )}
    >
      <AiHubView
        summary={summary}
        sections={hubSections}
        pulse={{ enabled, runs24h: runs ? runs.total : null, failures24h, activeQualifications, activeAlerts, openQuestions }}
      />
      <LiveRefresh />
    </ComercialPage>
  );
}

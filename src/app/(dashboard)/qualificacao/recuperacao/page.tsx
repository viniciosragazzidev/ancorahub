import { LiteUrlSelect } from "@/components/lite/controls/url-select";
import { LiteRouteTabs } from "@/components/lite/page/route-tabs";
import { ColdLeadRequalificationPanel } from "@/app/(dashboard)/leads/distribuicao/_components/cold-lead-requalification-panel";
import { Card } from "@/app/(dashboard)/qualificacao/_components/configurar/configurar-kit";
import { getColdLeadRequalificationReview } from "@/features/ai-qualification/cold-lead-requalification";
import { CallQueuePanel } from "@/features/lead-recovery/components/call-queue-panel";
import { ReactivationPanel } from "@/features/lead-recovery/components/reactivation-panel";
import { RecoverySettingsLite } from "@/features/lead-recovery/components/recovery-settings-lite";
import { getReactivationSettings, loadReactivationPreview, loadReactivationResults } from "@/features/lead-recovery/reactivation";
import { REACTIVATION_TEMPLATE_NAMES } from "@/features/lead-recovery/reactivation-core";
import { getRecoverySettings } from "@/features/lead-recovery/settings";
import { businessDaysBack, businessTurnStart } from "@/features/dashboard/essential/business-window";
import { parseOverviewPeriod } from "@/features/dashboard/overview-filter";
import { ComercialPage } from "@/features/comercial-lite/comercial-kit";
import { RecoveryFunnelView } from "@/features/lead-recovery/components/recovery-funnel-view";
import { recoverySummary } from "@/features/lead-recovery/metrics-core";
import { getRecoveryFunnel } from "@/features/lead-recovery/metrics";
import { getTurboAdminData } from "@/features/qualification-turbo/actions";
import { listLeadQualityQueues } from "@/features/reports/metrics/lead-quality-export";
import { AuthorizationError } from "@/shared/auth/errors";
import { hasCapability } from "@/shared/auth/permissions";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export const dynamic = "force-dynamic";

const PERIOD_DAYS = { today: 1, "7d": 7, "30d": 30 } as const;
const PERIOD_TEXT = { today: "Hoje", "7d": "Últimos 7 dias", "30d": "Últimos 30 dias" } as const;

/** Recuperação é a casa única de quem esfriou (10/12/2026, plano 2026-12-10 §10): uma aba por função. */
const RECOVERY_TABS = [
  { id: "visao-geral", label: "Visão geral" },
  { id: "cadencia", label: "Cadência de 7 dias" },
  { id: "reativacao", label: "Reativação" },
  { id: "fila", label: "Fila de ligação" },
  { id: "requalificar", label: "Requalificar do dia" },
] as const;
type RecoveryTab = (typeof RECOVERY_TABS)[number]["id"];

function single(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

/** Funil de recuperação (plano de recuperação, fase 2). Filtros: só intervalo e fila. */
export default async function QualificacaoRecuperacaoPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const context = await getRequiredTenantContext();
  if (!hasCapability(context.role, "acessar_qualificacao_ia", context.jobTitle)) {
    throw new AuthorizationError("Apenas diretores, gestores e equipe de marketing têm permissão para acessar a qualificação por IA.");
  }
  const params = await searchParams;
  const isDirector = context.role === "director";
  const tabs = RECOVERY_TABS.filter((tab) => tab.id !== "requalificar" || isDirector);
  const rawTab = single(params.aba);
  const tab: RecoveryTab = tabs.some((item) => item.id === rawTab) ? rawTab as RecoveryTab : "visao-geral";
  const tabNav = <LiteRouteTabs label="Seções da recuperação" active={tab} tabs={tabs.map((item) => ({ id: item.id, label: item.label, href: item.id === "visao-geral" ? "/qualificacao/recuperacao" : `/qualificacao/recuperacao?aba=${item.id}` }))} />;

  if (tab === "cadencia" || tab === "reativacao" || tab === "requalificar") {
    const body = tab === "cadencia" ? (
      <Card id="recovery-cadence-title" title="Cadência de 7 dias" description="Quem parou no meio, ponte do morno, fila de ligação e nutrição. Tudo nasce desligado.">
        <RecoverySettingsLite initial={await getRecoverySettings(context.tenantId)} canEdit={isDirector} />
      </Card>
    ) : tab === "reativacao" ? await (async () => {
      const settings = await getReactivationSettings(context.tenantId);
      const preview = await loadReactivationPreview(context.tenantId, settings).catch((error) => {
        console.warn("[lead-recovery] reactivation_preview_failed", error instanceof Error ? error.message.slice(0, 160) : "unknown");
        return null;
      });
      const [turboData, recoverySettings, results] = await Promise.all([
        getTurboAdminData().catch(() => null),
        getRecoverySettings(context.tenantId).catch(() => null),
        loadReactivationResults(context.tenantId).catch(() => null),
      ]);
      const templates = REACTIVATION_TEMPLATE_NAMES.map((name) => {
        const row = turboData?.templates.find((template) => template.name === name);
        return { name, status: row?.status ?? "MISSING", rejectedReason: row?.rejectedReason ?? null };
      });
      return (
        <Card id="recovery-reactivation-title" title="Reativação de frios" description="Quem saiu de todas as cadências recebe no máximo 1 mensagem por mês e 3 no total, com um motivo concreto e uma pergunta só.">
          <ReactivationPanel initial={settings} initialPreview={preview} canEdit={isDirector} templates={templates} legalReviewed={Boolean(recoverySettings?.legalReviewedAt)} metaConnected={Boolean(turboData?.metaConnected)} results={results} />
        </Card>
      );
    })() : <ColdLeadRequalificationPanel {...await getColdLeadRequalificationReview(context)} />;
    return (
      <ComercialPage title="Recuperação" summary="Tudo de quem esfriou num lugar só: cadência, reativação, fila de ligação e requalificação.">
        {tabNav}
        {body}
      </ComercialPage>
    );
  }

  const period = parseOverviewPeriod(single(params.periodo) ?? "7");
  const queues = await listLeadQualityQueues(context.tenantId);
  const rawQueue = single(params.fila);
  const queueId = rawQueue && queues.some((queue) => queue.id === rawQueue) ? rawQueue : null;
  const queueName = queues.find((queue) => queue.id === queueId)?.name ?? null;
  const now = new Date();
  const turbo = await getTurboAdminData().catch(() => null);
  const templatesNotApproved = (turbo?.templates ?? [])
    .filter((template) => template.touch !== "t0" && template.status !== "APPROVED")
    .map((template) => ({ name: template.name, label: template.label, status: template.status }));
  const data = await getRecoveryFunnel({
    tenantId: context.tenantId,
    since: businessTurnStart(now, businessDaysBack(PERIOD_DAYS[period])),
    queueId,
    periodText: PERIOD_TEXT[period],
    queueName,
    templatesNotApproved,
    now,
  });
  const periodValue = period === "today" ? "hoje" : period === "7d" ? "7" : "30";
  // Lite (29/11/2026, Crescimento · Configurar IA): moldura própria; os filtros (só intervalo e fila) ficam no topo.
  return (
    <ComercialPage
      title="Recuperação"
      summary={recoverySummary(data)}
      actions={(
        <>
          <LiteUrlSelect label="Intervalo" param="periodo" value={periodValue} defaultValue="7" options={[{ value: "hoje", label: "Hoje" }, { value: "7", label: "7 dias" }, { value: "30", label: "30 dias" }]} />
          <LiteUrlSelect label="Fila" param="fila" value={queueId ?? ""} defaultValue="" options={[{ value: "", label: "Todas as filas" }, ...queues.map((queue) => ({ value: queue.id, label: queue.name }))]} />
        </>
      )}
    >
      {tabNav}
      {tab === "fila"
        ? (data.callQueue ? <CallQueuePanel rows={data.callQueue} heldCold={data.heldCold ?? 0} enabled={Boolean(data.callQueueEnabled)} canEdit={isDirector} /> : <Card id="recovery-queue-empty" title="Fila de ligação" description="Ainda sem leads na fila neste período. Ela enche quando a cadência termina sem resposta e a fila está ligada em Cadência de 7 dias." />)
        : <RecoveryFunnelView data={{ ...data, callQueue: undefined }} canEdit={isDirector} />}
    </ComercialPage>
  );
}

import { redirect } from "next/navigation";

import { summarizeAiRuns } from "@/features/ai-qualification/ai-runs-copy";
import { getAiRunsByHour, getAiRunsSummary, listAiRuns } from "@/features/ai-qualification/ai-runs-service";
import { ComercialPage } from "@/features/comercial-lite/comercial-kit";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

import { RunsWorkspace } from "./_components/runs-workspace";

export const dynamic = "force-dynamic";

function single(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Últimas execuções da IA (25/11/2026, "Execuções" do DeskComm; 1:1 com o artifact "Crescimento: IA acompanhar" desde
 * 29/11/2026): responde "por que a IA não respondeu?" com cada chamada gravada, a falha explicada e o texto técnico
 * recolhido. Só da empresa do usuário.
 */
export default async function AiRunsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const context = await getRequiredTenantContext();
  // Gestor (papel manager) só abre /ia/perguntas na área da IA (26/11); o layout não roda de novo entre abas.
  if (context.role === "manager") redirect("/access-denied");
  const params = await searchParams;
  const onlyFailures = single(params.falhas) === "1";
  const requestedPage = Number.parseInt(single(params.pagina) ?? "1", 10);
  const [list, summary, hours] = await Promise.all([
    listAiRuns(context.tenantId, { onlyFailures, page: Number.isFinite(requestedPage) ? requestedPage : 1 }),
    getAiRunsSummary(context.tenantId),
    getAiRunsByHour(context.tenantId).catch(() => []),
  ]);
  // Uma coluna por hora (horário de Brasília): deram certo em cor cheia, falhas em tom mais claro.
  const hourLabel = new Intl.DateTimeFormat("pt-BR", { hour: "numeric", timeZone: "America/Sao_Paulo", hour12: false });
  const byHour = hours.map((hour) => ({
    key: hour.hourStart,
    label: `${Number.parseInt(hourLabel.format(new Date(hour.hourStart)), 10) % 24}h`,
    primary: Math.max(0, hour.total - hour.failed),
    secondary: hour.failed,
  }));

  return (
    <ComercialPage title="Execuções" summary={summarizeAiRuns(summary.total, summary.failed)}>
      <RunsWorkspace
        rows={list.rows}
        onlyFailures={onlyFailures}
        page={list.page}
        totalPages={list.totalPages}
        totalItems={list.totalItems}
        pageSize={list.pageSize}
        total24h={summary.total}
        failed24h={summary.failed}
        byHour={byHour}
      />
    </ComercialPage>
  );
}

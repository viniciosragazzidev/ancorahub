import { Desempenho1a1 } from "@/features/marketing-lite/desempenho-1a1";
import { parsePeriod } from "@/features/meta-ads/performance/period";
import { getMarketingPerformance } from "@/features/meta-ads/performance/performance-service";
import { requireCapability } from "@/shared/auth/authorization";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";

export const dynamic = "force-dynamic";

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? null;

/**
 * Marketing › Desempenho (02/12/2026): desempenho por campanha e por fila das campanhas, 1:1 com o artifact aprovado.
 * Só existe no Lite (única versão da interface desde 20/11/2026).
 */
export default async function MarketingPerformancePage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const context = await getRequiredTenantContext();
  await requireCapability(context, "acessar_campanhas_meta");
  const params = await props.searchParams;
  const now = new Date();
  const period = parsePeriod({ periodo: one(params.periodo), de: one(params.de), ate: one(params.ate) }, now);
  const accountId = one(params.conta) ?? "";
  const queueId = one(params.fila) ?? "";
  const data = await getMarketingPerformance(context.tenantId, period, { accountId: accountId || null, queueId: queueId || null });

  return (
    <Desempenho1a1
      data={data}
      period={{ key: period.key, from: period.from, to: period.to, days: period.days.length }}
      accountId={accountId}
      queueId={queueId}
      now={now.getTime()}
    />
  );
}

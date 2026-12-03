import { notFound, redirect } from "next/navigation";

import { DashboardHeader } from "@/components/dashboard-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PeriodSelect } from "@/components/period-select";
import { UnitProfileHeader } from "@/features/branches/components/unit-profile-header";
import { UnitMetricsCards } from "@/features/branches/components/unit-metrics-cards";
import { UnitMembersTable } from "@/features/branches/components/unit-members-table";
import { UnitTopBrokers } from "@/features/branches/components/unit-top-brokers";
import { getBranchProfileData } from "@/features/branches/queries";
import { ManagerLiteUnitProfile } from "@/features/branches/components/manager-lite-unit-profile";
import { getLiteAudience } from "@/features/broker-workspace/lite-audience";
import { canAccessManagerUnit } from "@/features/broker-workspace/manager-unit-scope";
import { isLightRouteAllowed } from "@/components/light/light-routes";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { parsePeriod } from "@/shared/period";
import litePage from "@/components/lite/page/lite-page.module.css";
import { isDirectorLitePageOnServer } from "@/features/director-lite/style-flag";
import { UnitProfileLite } from "@/features/branches/components/unit-profile-lite";
import { isContextUnit } from "@/shared/auth/unit-scope";

type Props = {
  params: Promise<{ branchId: string }>;
  searchParams: Promise<{ period?: string }>;
};

export default async function UnitProfilePage({
  params,
  searchParams,
}: Props) {
  const context = await getRequiredTenantContext();
  const period = parsePeriod((await searchParams).period);

  const { branchId } = await params;

  if (context.role === "manager" && (await getLiteAudience(context)) === "manager") {
    if (!isLightRouteAllowed(`/unidades/${branchId}`, "manager") || !canAccessManagerUnit(context, branchId)) {
      notFound();
    }

    let managerUnitData: Awaited<ReturnType<typeof getBranchProfileData>>;
    try {
      managerUnitData = await getBranchProfileData(branchId, period);
    } catch (err) {
      if (err instanceof Error && err.message === "BRANCH_NOT_FOUND") notFound();
      redirect("/access-denied");
    }
    return <ManagerLiteUnitProfile data={managerUnitData} period={period} />;
  }

  // Authorization: director sees all; manager and broker only their branch.
  if (context.role !== "director") {
    if (!context.branchId || !isContextUnit(context, branchId)) {
      redirect("/access-denied");
    }
  }

  let data: Awaited<ReturnType<typeof getBranchProfileData>>;
  try {
    data = await getBranchProfileData(branchId, period);
  } catch (err) {
    if (err instanceof Error && err.message === "BRANCH_NOT_FOUND") {
      notFound();
    }
    // AuthorizationError from the query layer
    redirect("/access-denied");
  }

  const { branch, metrics, members, topBrokers } = data;

  // Determine where the back link should go per role.
  const backHref =
    context.role === "director"
      ? "/equipe?visao=unidades"
      : context.role === "manager"
        ? "/gestor"
        : "/corretor";

  const canSeeTeam = context.role === "director" || context.role === "manager";

  if (canSeeTeam && members !== null && topBrokers !== null && (await isDirectorLitePageOnServer(context, "/unidades/[branchId]"))) {
    const summary = `${members.length.toLocaleString("pt-BR")} ${members.length === 1 ? "membro" : "membros"} · ${metrics.totalLeads.toLocaleString("pt-BR")} ${metrics.totalLeads === 1 ? "lead" : "leads"} no período`;
    return (
      <>
        <DashboardHeader breadcrumb="Unidade" title={branch.name} summary={summary} />
        <main className={litePage.stack}>
          <UnitProfileLite data={{ branch: { id: branch.id, name: branch.name, status: branch.status, acceptingLeads: branch.acceptingLeads, autoDistribute: branch.autoDistribute }, metrics, members, topBrokers }} period={period} backHref={backHref} canExport={context.role === "director" || context.role === "manager"} canToggleAvailability={context.role === "director" || context.role === "manager"} />
        </main>
      </>
    );
  }

  return (
    <>
      <DashboardHeader breadcrumb="Unidade" title={branch.name} rightSlot={<PeriodSelect value={period} />} />
      <main className="flex min-h-full flex-col gap-6 bg-background p-4 lg:p-6">
        {/* Page header with actions */}
        <UnitProfileHeader
          branch={branch}
          currentRole={context.role}
          backHref={backHref}
        />

        {/* Metrics strip — visible for all roles */}
        <section aria-labelledby="metrics-heading">
          <h2 id="metrics-heading" className="sr-only">
            Métricas da unidade
          </h2>
          <UnitMetricsCards metrics={metrics} />
        </section>

        {/* Body grid — team section only for director/manager */}
        {canSeeTeam && members !== null && topBrokers !== null ? (
          <div className="grid gap-6 lg:grid-cols-3">
            {/* Members table — 2/3 width on large screens */}
            <section className="lg:col-span-2" aria-labelledby="members-heading">
              <Card className="shadow-none">
                <CardHeader className="pb-3">
                  <CardTitle id="members-heading" className="text-base font-semibold">
                    Membros da unidade
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0 pb-2">
                  <UnitMembersTable
                    members={members}
                    currentRole={context.role}
                  />
                </CardContent>
              </Card>
            </section>

            {/* Top brokers sidebar — 1/3 width */}
            <section aria-labelledby="top-brokers-heading">
              <Card className="shadow-none">
                <CardHeader className="pb-3">
                  <CardTitle id="top-brokers-heading" className="text-base font-semibold">
                    Ranking de conversão
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <UnitTopBrokers
                    topBrokers={topBrokers}
                    period={metrics.period}
                  />
                </CardContent>
              </Card>
            </section>
          </div>
        ) : (
          /* Broker sees a read-only summary card */
          <Card className="shadow-none">
            <CardContent className="p-4">
              <p className="text-sm text-muted-foreground">
                Você está vinculado a esta unidade. Para detalhes de equipe e
                distribuição, consulte seu gestor.
              </p>
            </CardContent>
          </Card>
        )}
      </main>
    </>
  );
}

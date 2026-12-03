import { and, count, eq, inArray } from "drizzle-orm";

import { DashboardHeader } from "@/components/dashboard-header";
import { BranchesManager } from "@/features/branches/components/branches-manager";
import { getBranchDistributionStats } from "@/features/branches/queries";
import { getDatabase, schema } from "@/shared/db";
import type { TenantContext } from "@/shared/auth/tenant-context";
import { TeamManagementTabs } from "./team-management-tabs";
import { isDirectorLitePageOnServer } from "@/features/director-lite/style-flag";
import { getManagerUnitDuties } from "@/features/manager-scope/unit-duty-queries";
import { unitDutyDays } from "@/features/manager-scope/unit-duty-domain";
import { Units1a1, type UnitDutySummary } from "./_components/units-1a1";
import { inContextUnit } from "@/shared/auth/unit-scope";

export async function UnitsView({ context }: { context: TenantContext }) {
  const db = getDatabase();
  const branchScope = context.role === "manager" ? context.branchId : undefined;
  const branches = await db.select({
    id: schema.branches.id,
    name: schema.branches.name,
    externalId: schema.branches.externalId,
    status: schema.branches.status,
    acceptingLeads: schema.branches.acceptingLeads,
    autoDistribute: schema.branches.autoDistribute,
    isDistributionHub: schema.branches.isDistributionHub,
  }).from(schema.branches).where(and(
    eq(schema.branches.tenantId, context.tenantId),
    branchScope ? inContextUnit(schema.branches.id, context) : undefined,
  )).orderBy(schema.branches.name);

  const [distributionStats, memberCounts] = await Promise.all([
    getBranchDistributionStats(context.tenantId, branches.map((branch) => branch.id)),
    db.select({ branchId: schema.tenantMemberships.branchId, count: count(schema.tenantMemberships.id) })
      .from(schema.tenantMemberships)
      .where(and(
        eq(schema.tenantMemberships.tenantId, context.tenantId),
        branchScope ? eq(schema.tenantMemberships.branchId, branchScope) : undefined,
      )).groupBy(schema.tenantMemberships.branchId),
  ]);
  const countsByBranch = new Map(memberCounts.map((entry) => [entry.branchId, Number(entry.count)]));

  const units = branches.map((branch) => {
    const stats = distributionStats.get(branch.id);
    return {
      ...branch,
      memberCount: countsByBranch.get(branch.id) ?? 0,
      availableBrokers: stats?.availableBrokers ?? 0,
      activeLeads: stats?.activeLeads ?? 0,
      newLeads: stats?.newLeads ?? 0,
    };
  });

  const memberTotal = units.reduce((total, unit) => total + unit.memberCount, 0);
  const summary = `${units.length.toLocaleString("pt-BR")} ${units.length === 1 ? "unidade" : "unidades"} · ${memberTotal.toLocaleString("pt-BR")} ${memberTotal === 1 ? "membro" : "membros"}`;

  if (await isDirectorLitePageOnServer(context, "/equipe")) {
    // Unidades 1:1 (28/11/2026): gestor e plantões de cada unidade entram na gaveta. Plantões: as mesmas ocorrências
    // da tela do gestor (só corretores da unidade), unidade por unidade; se não der para ler, a gaveta diz isso.
    const branchIds = branches.map((branch) => branch.id);
    const now = new Date();
    const [managers, dutiesByBranch] = await Promise.all([
      branchIds.length
        ? db.select({ branchId: schema.tenantMemberships.branchId, name: schema.user.name })
          .from(schema.tenantMemberships)
          .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
          .where(and(
            eq(schema.tenantMemberships.tenantId, context.tenantId),
            eq(schema.tenantMemberships.role, "manager"),
            eq(schema.tenantMemberships.status, "active"),
            inArray(schema.tenantMemberships.branchId, branchIds),
          ))
          .orderBy(schema.user.name)
          .catch(() => [])
        : Promise.resolve([]),
      Promise.all(branches.map(async (branch) => {
        if (branch.status !== "active") return [branch.id, [] as UnitDutySummary[]] as const;
        const result = await getManagerUnitDuties({ ...context, role: "manager", branchId: branch.id }, now).catch(() => null);
        if (!result) return [branch.id, null] as const;
        const ordered = result.days.flatMap((day) => result.occurrences.filter((occurrence) => occurrence.date === day));
        return [branch.id, ordered.map((occurrence) => ({ key: occurrence.key, date: occurrence.date, scheduleName: occurrence.scheduleName, startsAt: occurrence.startsAt, endsAt: occurrence.endsAt, brokers: occurrence.brokers.length }))] as const;
      })),
    ]);
    const dutyMap = new Map<string, UnitDutySummary[] | null>(dutiesByBranch);
    const today = unitDutyDays(now, 1)[0] ?? "";
    return (
      <Units1a1
        units={units.map((unit) => ({
          ...unit,
          managerNames: managers.filter((manager) => manager.branchId === unit.id).map((manager) => manager.name ?? "Sem nome"),
          duties: dutyMap.get(unit.id) ?? null,
        }))}
        canManage={context.role === "director"}
        summary={summary}
        today={today}
      />
    );
  }

  return (
    <>
      <DashboardHeader breadcrumb="Gestão" title="Equipe e unidades" summary={summary} />
      <main className="flex min-h-full flex-1 flex-col gap-5 p-(--mobile-page-padding) sm:gap-6 lg:p-6">
        <TeamManagementTabs active="unidades" counts={{ unidades: units.length }} />
        <BranchesManager
          branches={branches.map((branch) => {
            const stats = distributionStats.get(branch.id);
            return {
              ...branch,
              memberCount: countsByBranch.get(branch.id) ?? 0,
              availableBrokers: stats?.availableBrokers ?? 0,
              activeLeads: stats?.activeLeads ?? 0,
              newLeads: stats?.newLeads ?? 0,
            };
          })}
          canManage={context.role === "director"}
        />
      </main>
    </>
  );
}

import { redirect } from "next/navigation";
import { inSupervisorTeam, isSupervisorTeamScoped } from "@/features/team/supervisor-scope";
import { and, asc, eq, ne, or, sql } from "drizzle-orm";
import { getLastAccessByUser } from "@/features/team/last-access-query";

import { DashboardHeader } from "@/components/dashboard-header";
import { StatCard } from "@/components/dashboard/metric-card";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import { isTeamMemberProfileEnabled } from "@/features/team/member-profile";
import { canEditMemberAuthority, canManageMember } from "@/shared/auth/team-permissions";
import { TeamInviteSection } from "./team-invite-section";
import { TeamMembersTable } from "./team-members-table";
import { hasEffectiveCapability, isCustomRolesEnabled } from "@/features/custom-roles/service";
import { TeamMoreActions } from "./team-more-actions";
import { TeamManagementTabs } from "./team-management-tabs";
import { UnitsView } from "./units-view";
import { TeamsView } from "./teams-view";
import { canSeeTeams } from "@/features/team/teams-overview";
import { getPendingBrokerTransferRequestsAction } from "@/features/supervisor-workspace/transfer-actions";
import { TransferRequestsPanel } from "@/features/supervisor-workspace/transfer-requests-panel";
import { getLiteAudience, isSupervisorWorkspace } from "@/features/broker-workspace/lite-audience";
import { ManagerLiteTeam } from "@/features/manager-workspace/manager-lite-team";
import { getManagerLiteTeam } from "@/features/manager-workspace/manager-lite-team-queries";
import { isDirectorLitePageOnServer } from "@/features/director-lite/style-flag";
import { listAgentOffUsers } from "@/features/agent/access";
import { getSystemSettings } from "@/features/system-settings/queries";
import { managerUnitsSettingKey, parseManagerUnits } from "@/features/team/manager-units";
import { Team1a1 } from "./_components/team-1a1";
import { companyBrokerCode } from "@/features/erp/production-import";
import { inContextUnit } from "@/shared/auth/unit-scope";

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ visao?: string }> }) {
  const context = await getRequiredTenantContext();
  if (context.role === "supervisor" && (await isSupervisorWorkspace(context))) redirect("/equipe/minha");
  if (context.role === "broker") redirect("/access-denied");
  if (context.role === "manager" && (await getLiteAudience(context)) === "manager") {
    const [initialData, initialTransfers] = await Promise.all([
      getManagerLiteTeam(context),
      getPendingBrokerTransferRequestsAction().catch((error) => { console.error("[equipe-lite] transfer requests unavailable", error instanceof Error ? error.message : error); return []; }),
    ]);
    return <ManagerLiteTeam initialData={initialData} initialTransfers={initialTransfers} />;
  }
  // Cargos (04/11, F2): quem tem cargo só gerencia a equipe se o cargo liberar; as ações também checam.
  const podeGerirEquipe = !context.customRoleId || await hasEffectiveCapability({ tenantId: context.tenantId, role: context.role, jobTitle: context.jobTitle, customRoleId: context.customRoleId, permission: "convidar_corretor" });
  const diretorSemCargo = context.role === "director" && !context.customRoleId;
  const params = await searchParams;
  // Equipes (16/11): uma por supervisora, com corretores, leads da empresa e lista importada.
  if (params.visao === "equipes") {
    if (!canSeeTeams(context)) redirect("/access-denied");
    return <TeamsView context={context} />;
  }
  if (params.visao === "unidades") {
    if (context.role !== "director" && !(context.role === "manager" && context.branchId)) redirect("/access-denied");
    return <UnitsView context={context} />;
  }
  // Supervisor with the team scope: only their team (and themself), never the whole company.
  const teamScoped = isSupervisorTeamScoped(context);
  const team = teamScoped ? { tenantId: context.tenantId, userId: context.userId } : null;
  const branchScope = team
    ? or(inSupervisorTeam(schema.tenantMemberships.userId, team.tenantId, team.userId), eq(schema.tenantMemberships.userId, context.userId))
    : context.role === "manager"
      ? context.branchId ? inContextUnit(schema.tenantMemberships.branchId, context) : sql`false`
      : undefined;
  const branchEntityScope = team
    ? context.branchId ? inContextUnit(schema.branches.id, context) : sql`false`
    : context.role === "manager"
      ? context.branchId ? inContextUnit(schema.branches.id, context) : sql`false`
      : undefined;
  const leadBranchScope = team
    ? inSupervisorTeam(schema.leads.corretorId, team.tenantId, team.userId)
    : context.role === "manager"
      ? context.branchId ? inContextUnit(schema.leads.branchId, context) : sql`false`
      : undefined;

  const customRolesPromise = context.role === "director"
    ? isCustomRolesEnabled(context.tenantId).then((enabled) => enabled
      ? getDatabase().select({ id: schema.customRoles.id, name: schema.customRoles.name, scope: schema.customRoles.scope }).from(schema.customRoles).where(and(eq(schema.customRoles.tenantId, context.tenantId), eq(schema.customRoles.status, "active"))).orderBy(asc(schema.customRoles.name))
      : [])
    : Promise.resolve([] as Array<{ id: string; name: string; scope: "none" | "own" | "branch" | "tenant" }>);

  const [tenant, branches, brokers, nonBrokers, unassignedLeads, salesTotal, memberProfileEnabled, customRoles] = await Promise.all([
    getDatabase()
      .select({ name: schema.tenants.name })
      .from(schema.tenants)
      .where(eq(schema.tenants.id, context.tenantId))
      .limit(1),
    getDatabase()
      .select({ id: schema.branches.id, name: schema.branches.name })
      .from(schema.branches)
      .where(and(eq(schema.branches.tenantId, context.tenantId), eq(schema.branches.status, "active"), branchEntityScope))
      .orderBy(asc(schema.branches.name)),
    getDatabase()
      .select({
        id: sql<string>`coalesce(${schema.tenantMemberships.id}, ${schema.brokerProfiles.id})`,
        userId: schema.brokerProfiles.userId,
        name: schema.brokerProfiles.professionalName,
        email: sql<string>`coalesce(${schema.brokerProfiles.invitedEmail}, '')`,
        phone: schema.brokerProfiles.phone,
        role: sql<"director" | "manager" | "supervisor" | "broker">`coalesce(${schema.tenantMemberships.role}::text, ${schema.brokerInvitations.role}::text, 'broker')::tenant_role`,
        jobTitle: sql<string>`coalesce(${schema.tenantMemberships.jobTitle}, ${schema.brokerInvitations.jobTitle}, 'broker')`,
        customRoleScope: schema.customRoles.scope,
        customRoleId: sql<string | null>`coalesce(${schema.tenantMemberships.customRoleId}, ${schema.brokerInvitations.customRoleId})`,
        customRoleName: schema.customRoles.name,
        status: sql<"pending" | "active" | "disabled">`
          case
            when ${schema.brokerProfiles.userId} is null or ${schema.user.status}::text = 'pending' or ${schema.brokerProfiles.lifecycleStatus}::text in ('DRAFT', 'INVITED', 'INVITATION_EXPIRED', 'ONBOARDING') then 'pending'
            when ${schema.user.status}::text = 'disabled' or ${schema.tenantMemberships.status}::text = 'inactive' then 'disabled'
            else 'active'
          end
        `,
        branchId: sql<string | null>`case when ${schema.tenantMemberships.id} is null then ${schema.brokerProfiles.branchId} else ${schema.tenantMemberships.branchId} end`,
        branchName: schema.branches.name,
        supervisorId: schema.tenantMemberships.supervisorId,
        internalCode: schema.brokerProfiles.internalCode,
        // Pré-proposta (11/12/2026): corretor criado pelo e-mail de adiantamento, ainda sem acesso.
        preProposal: sql<boolean>`(${schema.brokerProfiles.lifecycleStatus}::text = 'DRAFT' and coalesce(${schema.user.email}, '') like '%@pre-cadastro.ancora.invalid')`,
      })
      .from(schema.brokerProfiles)
      .leftJoin(schema.user, eq(schema.brokerProfiles.userId, schema.user.id))
      .leftJoin(schema.tenantMemberships, and(
        eq(schema.tenantMemberships.userId, schema.brokerProfiles.userId),
        eq(schema.tenantMemberships.tenantId, context.tenantId),
      ))
      // The unit name follows the same unit as branchId (the membership's once
      // the access exists): joined on the profile, the list kept showing the
      // old unit after an edit.
      .leftJoin(schema.branches, sql`${schema.branches.id} = case when ${schema.tenantMemberships.id} is null then ${schema.brokerProfiles.branchId} else ${schema.tenantMemberships.branchId} end`)
      .leftJoin(schema.brokerInvitations, and(
        eq(schema.brokerProfiles.id, schema.brokerInvitations.brokerProfileId),
        eq(schema.brokerInvitations.status, "PENDING")
      ))
      .leftJoin(schema.customRoles, and(
        eq(schema.customRoles.tenantId, context.tenantId),
        or(
          eq(schema.tenantMemberships.customRoleId, schema.customRoles.id),
          eq(schema.brokerInvitations.customRoleId, schema.customRoles.id),
        ),
      ))
      .where(and(
        eq(schema.brokerProfiles.tenantId, context.tenantId),
        // Pré-proposta já juntada a um corretor: arquivada, sai da lista.
        ne(schema.brokerProfiles.lifecycleStatus, "ARCHIVED"),
        // Gestor só vê a própria unidade; sem unidade, ninguém (fail closed, como o resto da página).
        context.role === "manager" ? (context.branchId ? inContextUnit(schema.brokerProfiles.branchId, context) : sql`false`) : undefined,
        team ? inSupervisorTeam(schema.brokerProfiles.userId, team.tenantId, team.userId) : undefined,
      )),
    getDatabase()
      .select({
        id: schema.tenantMemberships.id,
        userId: schema.user.id,
        name: schema.user.name,
        email: schema.user.email,
        phone: schema.brokerProfiles.phone,
        role: schema.tenantMemberships.role,
        jobTitle: sql<string>`case
          when ${schema.tenantMemberships.role}::text in ('director', 'manager', 'supervisor')
            and ${schema.tenantMemberships.jobTitle} = 'broker'
          then ${schema.tenantMemberships.role}::text
          else ${schema.tenantMemberships.jobTitle}
        end`,
        customRoleScope: schema.customRoles.scope,
        customRoleId: schema.tenantMemberships.customRoleId,
        customRoleName: schema.customRoles.name,
        status: sql<"pending" | "active" | "disabled">`
          case
            when ${schema.user.status}::text = 'pending' then 'pending'
            when ${schema.user.status}::text = 'disabled' or ${schema.tenantMemberships.status}::text = 'inactive' then 'disabled'
            else 'active'
          end
        `,
        branchId: schema.tenantMemberships.branchId,
        branchName: schema.branches.name,
        supervisorId: schema.tenantMemberships.supervisorId,
        internalCode: schema.brokerProfiles.internalCode,
      })
      .from(schema.tenantMemberships)
      .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
      .leftJoin(schema.branches, eq(schema.tenantMemberships.branchId, schema.branches.id))
      .leftJoin(schema.brokerProfiles, and(
        eq(schema.tenantMemberships.userId, schema.brokerProfiles.userId),
        eq(schema.brokerProfiles.tenantId, context.tenantId),
      ))
      .leftJoin(schema.customRoles, eq(schema.tenantMemberships.customRoleId, schema.customRoles.id))
      .where(and(
        eq(schema.tenantMemberships.tenantId, context.tenantId),
        branchScope,
        sql`(${schema.tenantMemberships.jobTitle}::text <> 'broker' or ${schema.tenantMemberships.role}::text <> 'broker' or ${schema.brokerProfiles.id} is null)`
      )),
    getDatabase()
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.leads)
      .where(and(eq(schema.leads.tenantId, context.tenantId), eq(schema.leads.status, "new"), leadBranchScope)),
    getDatabase()
      .select({ sum: sql<number>`coalesce(sum(${schema.sales.saleValue}), 0)::int` })
      .from(schema.sales)
      .innerJoin(schema.leads, eq(schema.sales.leadId, schema.leads.id))
      .where(and(eq(schema.sales.tenantId, context.tenantId), eq(schema.leads.tenantId, context.tenantId), leadBranchScope)),
    isTeamMemberProfileEnabled(),
    customRolesPromise,
  ]);

  // Tendências mensais (últimos 6 meses) para os cards do topo
  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
  sixMonthsAgo.setDate(1);
  sixMonthsAgo.setHours(0, 0, 0, 0);
  const [membersByMonth, leadsByMonth, salesByMonth] = await Promise.all([
    getDatabase()
      .select({ month: sql<string>`to_char(${schema.tenantMemberships.createdAt}, 'YYYY-MM')`, count: sql<number>`count(*)::int` })
      .from(schema.tenantMemberships)
      .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), branchScope, sql`${schema.tenantMemberships.createdAt} >= ${sixMonthsAgo.toISOString()}`))
      .groupBy(sql`to_char(${schema.tenantMemberships.createdAt}, 'YYYY-MM')`),
    getDatabase()
      .select({ month: sql<string>`to_char(${schema.leads.createdAt}, 'YYYY-MM')`, count: sql<number>`count(*)::int` })
      .from(schema.leads)
      .where(and(eq(schema.leads.tenantId, context.tenantId), leadBranchScope, sql`${schema.leads.createdAt} >= ${sixMonthsAgo.toISOString()}`))
      .groupBy(sql`to_char(${schema.leads.createdAt}, 'YYYY-MM')`),
    getDatabase()
      .select({ month: sql<string>`to_char(${schema.sales.saleDate}, 'YYYY-MM')`, total: sql<number>`coalesce(sum(${schema.sales.saleValue}), 0)::int` })
      .from(schema.sales)
      .innerJoin(schema.leads, eq(schema.sales.leadId, schema.leads.id))
      .where(and(eq(schema.sales.tenantId, context.tenantId), eq(schema.leads.tenantId, context.tenantId), leadBranchScope, sql`${schema.sales.saleDate} >= ${sixMonthsAgo.toISOString()}`))
      .groupBy(sql`to_char(${schema.sales.saleDate}, 'YYYY-MM')`),
  ]);

  function fillMonthSeries(rows: Array<{ month: string; count?: number; total?: number }>) {
    const map = new Map(rows.map((row) => [row.month, row]));
    const result: number[] = [];
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const row = map.get(key);
      result.push(row ? Number(row.count ?? row.total ?? 0) : 0);
    }
    return result;
  }

  const membersTrend = fillMonthSeries(membersByMonth);
  const leadsTrend = fillMonthSeries(leadsByMonth);
  const salesTrend = fillMonthSeries(salesByMonth);

  // Dedup por id: gestores/supervisores/diretores com broker_profiles + tenant_memberships
  // aparecem nas duas queries; a versão de tenant_memberships (nome/e-mail atuais) vence.
  type TeamMemberRow = (typeof brokers)[number] | (typeof nonBrokers)[number];
  // Agente IA por pessoa (24/11): só o diretor vê e muda, e só para quem é diretor.
  const agentOff = context.role === "director" ? await listAgentOffUsers(context.tenantId).catch(() => []) : [];
  // Último acesso (25/11): sessão mais recente de cada pessoa listada, numa consulta agregada. Só os userIds já
  // filtrados pelo escopo (gestor: unidade; supervisor: equipe), então ninguém de fora entra na conta.
  // Outras unidades do gestor (03/12): só o diretor vê e muda, na ficha do gestor.
  const managerIds = context.role === "director" ? [...brokers, ...nonBrokers].filter((member) => member.role === "manager" && member.userId).map((member) => member.userId!) : [];
  const managerUnitsSettings = managerIds.length ? await getSystemSettings(managerIds.map((userId) => managerUnitsSettingKey(context.tenantId, userId))).catch(() => []) : [];
  const managerUnitsOf = (userId: string | null) => parseManagerUnits(userId ? managerUnitsSettings.find((setting) => setting.key === managerUnitsSettingKey(context.tenantId, userId))?.value : null);
  const lastAccessByUser = (await getLastAccessByUser([...brokers, ...nonBrokers].map((member) => member.userId))) ?? new Map<string, string | null>();
  const members = [
    ...new Map<string, TeamMemberRow>(
      [...brokers, ...nonBrokers].map((member) => [member.id, member])
    ).values(),
  ]
    .sort((a, b) => (a.name || "").localeCompare(b.name || ""))
    .map(({ internalCode, ...member }) => {
      const target = {
        role: member.role,
        branchId: member.branchId,
        userId: member.userId ?? member.id,
      };

      return {
        ...member,
        // Código do corretor na empresa (02/12): o numérico do perfil ou o número escrito no nome; o COR-... gerado não conta.
        brokerCode: companyBrokerCode(member.name, internalCode),
        canEditAuthority: canEditMemberAuthority(context, target),
        canManage: podeGerirEquipe && canManageMember(context, target),
        agentEnabled: context.role === "director" && member.role === "director" ? !agentOff.includes(target.userId) : undefined,
        lastAccessAt: member.userId ? lastAccessByUser.get(member.userId) ?? null : null,
        extraBranchIds: context.role === "director" && member.role === "manager" ? managerUnitsOf(member.userId) : undefined,
      };
    });
  const activeMembers = members.filter((member) => member.status === "active").length;
  const unassignedCount = unassignedLeads[0]?.count ?? 0;
  const totalVolume = salesTotal[0]?.sum ?? 0;
  const transferRequests = context.role === "director" || context.role === "manager"
    // Optional panel: a missing table (0191 not applied) must not take the team screen down.
    ? await getPendingBrokerTransferRequestsAction().catch((error) => { console.error("[equipe] transfer requests unavailable", error instanceof Error ? error.message : error); return []; })
    : [];

  if (await isDirectorLitePageOnServer(context, "/equipe")) {
    // Equipe 1:1 (28/11/2026, direção limpa): moldura própria, sem a faixa de topo antiga.
    return (
      <Team1a1
        members={members}
        branches={branches}
        customRoles={customRoles}
        unassignedLeads={unassignedCount}
        transferRequests={transferRequests}
        showTransfers={context.role === "director" || context.role === "manager"}
        currentRole={context.role}
        currentBranchId={context.branchId}
        currentUserId={context.userId}
        canViewProfile={memberProfileEnabled}
        canInvite={podeGerirEquipe}
        renderedAt={new Date().toISOString()}
      />
    );
  }

  return (
    <>
      <DashboardHeader
        breadcrumb={tenant[0]?.name ?? "Gestao"}
        title="Equipe e unidades"
        summary={`${members.length.toLocaleString("pt-BR")} ${members.length === 1 ? "pessoa" : "pessoas"} · ${activeMembers.toLocaleString("pt-BR")} com acesso ativo`}
        rightSlot={<div className="flex items-center gap-1.5 sm:gap-2"><TeamMoreActions showRoles={diretorSemCargo} />{podeGerirEquipe ? <TeamInviteSection branches={branches} canInviteManager={context.role === "director"} canInviteDirector={context.role === "director"} customRoles={customRoles} /> : null}</div>}
      />
      <main className="ct-enter-seq flex flex-1 flex-col gap-5 p-(--mobile-page-padding) sm:gap-6 lg:p-6">
        <TeamManagementTabs active="membros" counts={{ membros: members.length }} />
        {/* Contexto de página legado, preservado para eventual restauração:
        <section>
          <p className="text-xs font-medium text-primary">GESTAO DE EQUIPE</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Membros da corretora</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            {context.role === "director"
              ? "Crie, edite, desative e exclua acessos de Gestores e Corretores por filial."
              : "Acompanhe os acessos da sua filial, edite corretores e gerencie seus estados operacionais."}
          </p>
        </section>
        */}
        <div className="ct-enter-seq-tight grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          <StatCard label="Total de membros" value={members.length} sublabel="últimos 6 meses" sparklineData={membersTrend} sparklineColor="var(--chart-1)" />
          <StatCard label="Acessos ativos" value={activeMembers} sublabel="membros com acesso" sparklineData={membersTrend} sparklineColor="var(--chart-3)" />
          <StatCard label="Leads sem atendimento" value={unassignedCount} sublabel="aguardando corretor" sparklineData={leadsTrend} sparklineColor="var(--chart-4)" />
          <StatCard label="Vendas acumuladas" value={new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(totalVolume)} sublabel="últimos 6 meses" sparklineData={salesTrend} sparklineColor="var(--chart-2)" />
        </div>
        {context.role === "director" || context.role === "manager" ? <TransferRequestsPanel requests={transferRequests} /> : null}
        <TeamMembersTable
          branches={branches}
          currentBranchId={context.branchId}
          currentRole={context.role}
          currentUserId={context.userId}
          members={members}
          customRoles={customRoles}
          canViewProfile={memberProfileEnabled}
        />
      </main>
    </>
  );
}

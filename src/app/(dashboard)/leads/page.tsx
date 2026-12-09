import { getReturnedUnacceptedLeadIds } from "@/features/lead-distribution/returned-unaccepted";
import { CLOSING_STAGE_FILTER, CLOSING_STAGE_STATUSES } from "@/features/leads/closing-stage-notice-core";
import { and, count, desc, eq, gte, ilike, inArray, notInArray, isNull, isNotNull, lt, ne, or, sql } from "drizzle-orm";
import Link from "next/link";
import { Suspense } from "react";
import { inContextUnit, isContextUnit } from "@/shared/auth/unit-scope";

export const dynamic = "force-dynamic";

import { ManualLeadSheet } from "./_components/manual-lead-sheet";
import { BulkLeadImportDialog } from "./_components/bulk-lead-import-dialog";
import { LeadsLiveSync } from "./_components/leads-live-sync";
import { LeadsFilters } from "./_components/leads-filters";
import type { LeadsFiltersProps } from "./_components/use-lead-filters";
import { isDirectorLiteRouteOptedOut } from "@/components/arc/director-lite-routes";
import { shouldUseDirectorLiteStyle } from "@/features/director-lite/style-flag";
import leads1a1 from "./leads-1a1.module.css";
import { LeadsQueueTabs } from "./_components/leads-queue-tabs";
import { buildQueueTabs, readQueueTab } from "@/features/leads/queue-tabs";
import { LeadsWorkspace } from "./leads-workspace";
import { LeadsHeaderActions } from "./_components/leads-header-actions";
import { WifiHigh, Plus, Target } from "@/components/huge-icons";
import { Button } from "@/components/ui/button";
import { DashboardHeader } from "@/components/dashboard-header";
import { StaleStageSimulationCard } from "@/features/leads/components/stale-stage-simulation-card";
import { getStaleStageState } from "@/features/leads/stale-stage-sweep";
import { NextUrgentLeadButton } from "@/components/next-urgent-lead-button";
import { getUrgentLeadForUser } from "@/features/leads/queries";
import { ContextNote } from "@/components/ui/context-note";
import { getFeatureFlag, getSystemSettings } from "@/features/system-settings/queries";
import { FEATURE_FLAGS } from "@/shared/feature-flags/catalog";
import { legacyLeadLivesCount, resolveLeadCommercialValues } from "@/features/leads/commercial-values";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { hasEffectiveCapability } from "@/features/custom-roles/service";
import { getExperienceMode } from "@/features/broker-workspace/experience-mode";
import { getLiteAudience } from "@/features/broker-workspace/lite-audience";
import { getSupervisorLiteRadar } from "@/features/supervisor-workspace/lite-queries";
import { SupervisorLeadsRadar } from "@/features/supervisor-workspace/supervisor-leads-radar";
import { withRadarSignals } from "@/features/supervisor-workspace/radar-signals";
import { isSupervisorImportEnabled, countPendingSupervisorLeads, listSupervisorLeadLists, listSupervisorTeamBrokers, listSupervisorTeamList } from "@/features/supervisor-workspace/lead-import/service";
import { isLeadListsReady } from "@/features/supervisor-workspace/lead-import/list-schema";
import { ALL_LISTS } from "@/features/supervisor-workspace/lead-import/list-names";
import { TeamListManager } from "@/features/supervisor-workspace/lead-import/team-list-manager";
import { TeamListsView } from "@/features/supervisor-workspace/lead-import/team-lists-view";
import { TeamListSwitch } from "@/features/supervisor-workspace/lead-import/team-list-switch";
import { TeamListImport } from "@/features/supervisor-workspace/lead-import/team-list-import";
import { Skeleton } from "@/components/arc/skeleton/skeleton";
import type { TenantContext } from "@/shared/auth/types";
import { LightLeadsList, type LightLeadItem } from "@/features/broker-workspace/components/light-leads-list";
import { isBrokerMyWalletEnabled } from "@/features/customers/broker-my-wallet-flag";
import { stripLeadOriginForRole } from "@/features/leads/broker-visibility";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getDatabase, schema } from "@/shared/db";
import { listAvailableCatalogPlans } from "@/features/global-catalog/queries";
import { parsePeriod, periodStart } from "@/shared/period";
import { resolveMetaCampaignEligibility } from "@/features/leads/meta-campaign-eligibility";
import { readMetaLeadDisplayDetails } from "@/features/leads/meta-lead-display";
import { getLeadTagsByLead, listLeadTags } from "@/features/lead-tags/service";
import { buildLeadScopeWhere, buildUnassignedLeadWhere } from "@/features/leads/lead-authorization";
import { getMonthlyForecast } from "@/features/leads/monthly-forecast-query";
import { forecastViewer } from "@/features/leads/monthly-forecast";
import { LeadsLiteForecast } from "./leads-lite-forecast";
import { OVERDUE_TASK_VALUE, leadLastContactAtSql, listCoolingLeads, overdueTaskLeadFilter } from "@/features/leads/cooling-radar-query";
import { listWaitingLeads } from "@/features/customer-waiting/waiting-list";
import { buildDrizzleFilter, buildDrizzleOrderBy } from "@/shared/data-table/drizzle-filters";
import { leadsColumnMap, leadsSortMap } from "./leads-table-config";
import type { ExtendedColumnFilter, ExtendedColumnSort, JoinOperator } from "@/types/data-table";
import { withPerfSpan, withRequestTiming } from "@/shared/observability/request-timing";
import { getLocalDutyParts } from "@/features/leads/assignment";
import { isManagementInvestigation } from "@/features/lead-distribution/duty-leads-shift-groups";
import { TEAM_LIST_SOURCE } from "@/features/supervisor-workspace/lead-import/team-list-sql";
import { getManagerUnitSwitch } from "@/features/team/manager-active-unit";
import {
  getCachedLeadsBranches,
  getCachedPausedBranchCount,
  getCachedSlaSettings,
  getCachedLegacyPlans,
  getCachedActiveQueues,
  getCachedLeadsBrokers,
  getCachedActiveDutyAssignments,
} from "@/features/leads/reference-data";

export default async function LeadsPage(props: Parameters<typeof LeadsPageContent>[0]) {
  const { result } = await withRequestTiming("/leads", () => LeadsPageContent(props));
  return result;
}

/** Previsão do mês no escopo de quem vê; se a consulta falhar, a linha só não aparece. */
async function loadLiteForecast(context: TenantContext, branchId: string | null) {
  return withPerfSpan("leads.forecast", () => getMonthlyForecast(context, branchId))
    .then((data) => ({ ...data, ...forecastViewer(context.role) }))
    .catch((error) => {
      console.error("[lead-forecast] failed", { error: error instanceof Error ? error.message.slice(0, 200) : "unknown" });
      return null;
    });
}

/** Listas importadas que quem vê pode filtrar (01/12/2026): supervisor, as dele; gestor, as da unidade; diretor, todas. */
async function loadImportListOptions(context: TenantContext): Promise<{ id: string; name: string }[]> {
  if (context.role !== "supervisor" && context.role !== "manager" && context.role !== "director") return [];
  if (!(await isLeadListsReady())) return [];
  return getDatabase()
    .select({ id: schema.supervisorLeadLists.id, name: schema.supervisorLeadLists.name })
    .from(schema.supervisorLeadLists)
    .where(and(
      eq(schema.supervisorLeadLists.tenantId, context.tenantId),
      context.role === "supervisor" ? eq(schema.supervisorLeadLists.supervisorId, context.userId) : undefined,
      context.role === "manager" && context.branchId ? inContextUnit(schema.supervisorLeadLists.branchId, context) : undefined,
    ))
    .orderBy(desc(schema.supervisorLeadLists.createdAt))
    .limit(200)
    .catch(() => []);
}

async function SupervisorRadarContent({ context, search, view = "equipe", listId = null }: { context: TenantContext; search: string; view?: "equipe" | "lista"; listId?: string | null }) {
  // Previsão do mês (26/11): a mesma linha do kanban, no escopo da equipe; sem Configurações (só o diretor ajusta).
  const [radar, importEnabled, forecast] = await Promise.all([
    getSupervisorLiteRadar(context),
    isSupervisorImportEnabled(),
    getFeatureFlag(FEATURE_FLAGS.LEAD_COMMERCIAL_VALUES).then((value) => (value === "false" ? null : loadLiteForecast(context, null))).catch(() => null),
  ]);
  const leads = await withRadarSignals(context.tenantId, radar.leads.map((lead) => ({ ...lead, assignedAt: lead.assignedAt?.toISOString() ?? null, firstContactAt: lead.firstContactAt?.toISOString() ?? null, stageEnteredAt: lead.stageEnteredAt?.toISOString() ?? null })));
  // Lista interna da equipe (16/11/2026): importar contatos e distribuir só para a equipe do supervisor.
  const canImport = importEnabled && context.role === "supervisor";
  const [pending, teamRows] = canImport ? await Promise.all([countPendingSupervisorLeads(context), listSupervisorTeamBrokers(context)]) : [0, []];
  const team = teamRows.map((broker) => ({ id: broker.id, name: broker.name, availability: broker.availability ?? "available" }));
  // 16/11: lead dos corretores e lista importada pela supervisão ficam em vistas separadas.
  if (canImport && view === "lista") {
    const switcherList = <TeamListSwitch value="lista" pending={pending} />;
    // 24/11 (DEC-191): cada importação é uma lista própria. Sem a migration 0236, a lista única de antes.
    const lists = await listSupervisorLeadLists(context);
    if (!lists.length && !(await isLeadListsReady())) {
      const list = await listSupervisorTeamList(context);
      return <TeamListManager rows={list.rows} totals={list.totals} team={team} switcher={switcherList} />;
    }
    if (!listId) return <TeamListsView lists={lists} team={team} pending={pending} switcher={switcherList} />;
    const current = listId === ALL_LISTS ? null : lists.find((item) => item.id === listId) ?? null;
    if (listId !== ALL_LISTS && !current) return <TeamListsView lists={lists} team={team} pending={pending} switcher={switcherList} />;
    const list = await listSupervisorTeamList(context, current?.id ?? null);
    return <TeamListManager key={listId} rows={list.rows} totals={list.totals} team={team} switcher={switcherList} folders={{ current, all: lists.map(({ id, name }) => ({ id, name })) }} />;
  }
  const action = canImport ? <TeamListImport pending={pending} team={team} /> : undefined;
  const switcher = canImport ? <TeamListSwitch value="equipe" pending={pending} /> : undefined;
  return <SupervisorLeadsRadar data={{ ...radar, leads }} now={new Date().toISOString()} search={search} action={action} switcher={switcher} forecast={forecast ? <LeadsLiteForecast forecast={forecast} /> : undefined} />;
}

function SupervisorRadarLoading() {
  return <div className="arc-venancor mx-auto grid w-full max-w-5xl gap-5 px-4 py-5" aria-busy="true">
    <Skeleton label="Carregando leads da equipe" lines={2} />
    <Skeleton label="Carregando funil e corretores" lines={1} />
    <Skeleton label="Carregando lista de leads" lines={5} avatar />
  </div>;
}

async function LeadsPageContent({
  searchParams,
}: {
  searchParams: Promise<{
    attention?: string;
    status?: string;
    search?: string;
    vista?: string;
    lista?: string;
    branch?: string;
    new?: string;
    tipo?: string;
    origem?: string;
    tag?: string;
    qualification?: string;
    corretor?: string;
    page?: string;
    pageSize?: string;
    period?: string;
    filters?: string;
    sort?: string;
    joinOperator?: string;
    eligibleCampaigns?: string;
    view?: string;
    fila?: string;
    /** Supervisor (1/12/2026): "listagem" = Leads Listagens (listas importadas); senão Leads Empresa. */
    fonte?: string;
    /** "atrasada": só leads com tarefa aberta e prazo vencido. */
    tarefa?: string;
    /** Lista importada pela supervisão (01/12/2026). */
    listaImportada?: string;
  }>;
}) {
  await connection();
  const context = await withPerfSpan("tenant_context.resolve", () => getRequiredTenantContext());
  // Gestor de unidade (28/11): abre a lista; buildLeadScopeWhere já recorta pela unidade da sessão.
  const postSaleEnabled = (context.role === "director" || context.role === "manager")
    && await getFeatureFlag(FEATURE_FLAGS.POST_SALE_AUDIT).catch(() => "false") === "true";
  // Mesma regra do useDirectorLitePage, no servidor: chave do diretor ligada e /leads fora do opt-out.
  const directorLitePage = !isDirectorLiteRouteOptedOut("/leads") && (await shouldUseDirectorLiteStyle(context).catch(() => false));
  const capabilityPromise = withPerfSpan("rbac.leads_access", () => hasEffectiveCapability({
    tenantId: context.tenantId,
    role: context.role,
    jobTitle: context.jobTitle,
    customRoleId: context.customRoleId ?? null,
    permission: "acessar_leads",
  }));
  const experienceModePromise =
    context.role === "broker" ? getExperienceMode(context) : Promise.resolve("NORMAL" as const);
  // The Lite list needs the tenant SLA first: read it while access is checked.
  const lightSlaPromise = context.role === "broker"
    ? experienceModePromise.then((mode) => mode === "LIGHT"
      ? withPerfSpan("leads.light.sla_settings", () => getDatabase()
        .select({ minutes: schema.tenants.slaFirstContactMinutes })
        .from(schema.tenants)
        .where(eq(schema.tenants.id, context.tenantId))
        .limit(1))
      : [])
    : Promise.resolve([]);
  lightSlaPromise.catch(() => undefined);
  if (
    !(await capabilityPromise)
  )
    redirect("/access-denied");

  // "Esperando resposta" (?view=esperando, 27/11): o link do menu e do Ctrl+K abre a visão para todos os papéis,
  // então o radar da supervisão e a lista leve do corretor dão lugar à tela de leads só nesta visão.
  const waitingViewRequested = (await searchParams).view === "esperando";
  if (!waitingViewRequested && context.role === "supervisor" && (await getLiteAudience(context)) === "supervisor") {
    const params = await searchParams;
    return <Suspense fallback={<SupervisorRadarLoading />}><SupervisorRadarContent context={context} search={params.search ?? ""} view={params.vista === "lista" ? "lista" : "equipe"} listId={params.lista?.slice(0, 80) || null} /></Suspense>;
  }

  // ─── Modo Lite (corretor) ──────────────────────────────────────────────
  // Mantém a experiência simples do dashboard lite: lista leve com busca,
  // filtros de situação e acesso direto ao atendimento. As ações de aceitar,
  // abrir e atualizar continuam funcionando no detalhe do lead.
  if (!waitingViewRequested && context.role === "broker" && (await experienceModePromise) === "LIGHT") {
    const [slaRow] = await lightSlaPromise;
    const lightSlaMinutes = Math.max(1, Number(slaRow?.minutes ?? 15));

    const lightLeads = await withPerfSpan("leads.light.list", () => getDatabase()
      .select({
        id: schema.leads.id,
        nome: schema.leads.nome,
        telefone: schema.leads.telefone,
        status: schema.leads.status,
        qualificationStatus: schema.leads.qualificationStatus,
        // Only the four keys the list reads, not the whole AI record of 500 leads.
        qualificationDetails: sql<unknown>`jsonb_build_object('qtdVidas', ${schema.leads.qualificationDetails}->'qtdVidas', 'cidade', ${schema.leads.qualificationDetails}->'cidade', 'resumoAtendimento', ${schema.leads.qualificationDetails}->'resumoAtendimento', 'resumoNecessidade', ${schema.leads.qualificationDetails}->'resumoNecessidade')`.mapWith(schema.leads.qualificationDetails),
        // Earliest open task with a due date, in the same round trip.
        earliestTaskDueAt: sql<Date | null>`(select min(${schema.leadTasks.dueAt}) from ${schema.leadTasks} where ${schema.leadTasks.tenantId} = ${schema.leads.tenantId} and ${schema.leadTasks.leadId} = ${schema.leads.id} and ${schema.leadTasks.completedAt} is null and ${schema.leadTasks.dueAt} is not null)`.mapWith(schema.leadTasks.dueAt),
        planName: schema.carrierPlans.name,
        createdAt: schema.leads.createdAt,
        stageEnteredAt: schema.leads.stageEnteredAt,
        assignedAt: schema.leads.assignedAt,
        motivoPerda: schema.leads.motivoPerda,
        dutyName: schema.unitDutySchedules.name,
        sourceChannel: schema.leads.sourceChannel,
        assignmentSource: schema.leads.assignmentSource,
      })
      .from(schema.leads)
      .leftJoin(schema.carrierPlans, eq(schema.leads.planId, schema.carrierPlans.id))
      .leftJoin(schema.unitDutySchedules, and(eq(schema.unitDutySchedules.id, schema.leads.dutyScheduleId), eq(schema.unitDutySchedules.tenantId, schema.leads.tenantId)))
      .where(
        and(
          eq(schema.leads.tenantId, context.tenantId),
          eq(schema.leads.corretorId, context.userId),
          isNull(schema.leads.deletedAt),
          isNull(schema.leads.archivedAt),
          or(
            ne(schema.leads.status, "distributed"),
            isNotNull(schema.leads.firstContactAt),
            isNull(schema.leads.assignedAt),
            gte(
              schema.leads.assignedAt,
              sql`now() - (${lightSlaMinutes} * interval '1 minute')`
            )
          )
        )
      )
      .orderBy(desc(schema.leads.createdAt))
      .limit(500));

    const earliestTaskDue = new Map<string, Date>();
    for (const lead of lightLeads) if (lead.earliestTaskDueAt) earliestTaskDue.set(lead.id, lead.earliestTaskDueAt);

    const lightItems: LightLeadItem[] = lightLeads.map((lead) => {
      const details =
        lead.qualificationDetails && typeof lead.qualificationDetails === "object" && !Array.isArray(lead.qualificationDetails)
          ? (lead.qualificationDetails as Record<string, unknown>)
          : {};
      const readStr = (key: string) => (typeof details[key] === "string" ? details[key] : null);
      const rawLives = readStr("qtdVidas");
      const livesCount = rawLives && rawLives.trim() ? Number(rawLives) : null;
      const slaDeadline =
        (lead.status === "new" || lead.status === "distributed") && lead.assignedAt
          ? new Date(lead.assignedAt.getTime() + lightSlaMinutes * 60 * 1000)
          : null;
      const dueAt = slaDeadline ?? earliestTaskDue.get(lead.id) ?? null;
      return {
        id: lead.id,
        name: lead.nome,
        // Contact data is searchable in the Light list, so it stays out of the payload for new leads.
        phone: lead.status === "new" || lead.status === "distributed" ? null : lead.telefone,
        status: lead.status,
        qualificationStatus: lead.qualificationStatus,
        productName: lead.planName ?? null,
        livesCount: livesCount && Number.isFinite(livesCount) ? livesCount : null,
        city: readStr("cidade"),
        summary: readStr("resumoAtendimento") ?? readStr("resumoNecessidade"),
        // The creation date is when it reached the brokerage; the broker only gets the assignment.
        createdAt: lead.assignedAt ?? lead.createdAt,
        // When it reached this broker, like the Fila: a lead created days ago and handed out today is today's.
        arrivedAt: lead.assignedAt ?? lead.createdAt,
        dutyName: lead.dutyName,
        isTeamList: lead.sourceChannel === TEAM_LIST_SOURCE,
        isCallAncora: lead.assignmentSource === "call_ancora",
        lostReason: lead.status === "lost" ? lead.motivoPerda : null,
        updatedAt: lead.stageEnteredAt,
        dueAt,
        isOverdue: dueAt ? dueAt.getTime() < Date.now() : false,
      };
    });

    // Minha carteira ligada: a fila é a aba Em atendimento, ao lado de Clientes.
    return <LightLeadsList leads={lightItems} walletTabs={await isBrokerMyWalletEnabled().catch(() => false)} />;
  }

  // Supervisor e gestor (01/12/2026): sem Filial, Campanhas Meta, Tag e Origem; o servidor ignora esses filtros,
  // mesmo os que ficaram guardados no navegador.
  const simpleFilters = context.role === "supervisor" || context.role === "manager";
  const rawFilters = await searchParams;
  const filters = simpleFilters ? { ...rawFilters, branch: undefined, origem: undefined, tag: undefined, eligibleCampaigns: undefined } : rawFilters;
  const db = getDatabase();
  const canViewUnassigned = context.role === "director";
  // Gestor e supervisor (01/12/2026): sem a visão Qualificação IA (?view=qualificacoes cai em Todos os leads).
  const allowedViews = new Set(["list", "kanban", "esperando", "esfriando", ...(simpleFilters ? [] : ["qualificacoes"]), "radar", "perdidos", "sem-atribuicao"]);
  const requestedView = filters.view && allowedViews.has(filters.view) ? filters.view : undefined;
  const initialView = requestedView === "sem-atribuicao" && !canViewUnassigned ? "list" : requestedView;

  const period = parsePeriod(filters.period);
  const eligibleCampaignsOnly = filters.eligibleCampaigns === "1";
  const systemSettingsPromise = getSystemSettings([
        FEATURE_FLAGS.LEAD_COMMERCIAL_VALUES.key,
        "feature_central_atencao_stagnant_days",
        "feature_lead_management_actions_enabled",
        "feature_manual_lead_assignment_offer_choice_enabled",
        ...(eligibleCampaignsOnly ? [`meta_lead_capture_mode_${context.tenantId}`] : []),
      ]);
  const userBranchPromise = context.branchId
    ? db
        .select({ name: schema.branches.name })
        .from(schema.branches)
        .where(and(inContextUnit(schema.branches.id, context), eq(schema.branches.tenantId, context.tenantId)))
        .limit(1)
    : Promise.resolve([]);
  const [systemSettingRows, userBranchRows] = await withPerfSpan("leads.bootstrap", () => Promise.all([
    systemSettingsPromise,
    userBranchPromise,
  ]));
  const systemSettings = new Map(systemSettingRows.map((setting) => [setting.key, setting.value]));

  // Pagination parameters
  const pageParam = parseInt(filters.page ?? "1", 10);
  const page = Number.isInteger(pageParam) && pageParam > 0 ? pageParam : 1;
  const pageSizeParam = parseInt(filters.pageSize ?? "20", 10);
  const pageSize = Number.isInteger(pageSizeParam) && [10, 20, 50, 100].includes(pageSizeParam) ? pageSizeParam : 20;

  const configuredStagnantDays = Number(systemSettings.get("feature_central_atencao_stagnant_days") ?? 3);
  const stagnantDays =
    Number.isInteger(configuredStagnantDays) && configuredStagnantDays >= 1 && configuredStagnantDays <= 30
      ? configuredStagnantDays
      : 3;
  const attention =
    filters.attention === "unworked" || filters.attention === "stalled"
      ? filters.attention
      : filters.status === "stalled" || filters.status === "unworked"
      ? (filters.status as "unworked" | "stalled")
      : null;
  const stalledSince = sql<Date>`now() - (${stagnantDays} * interval '1 day')`;
  const attentionNote =
    attention === "unworked"
      ? "Exibindo leads novos ou distribuídos que ainda aguardam o primeiro atendimento."
      : attention === "stalled"
      ? `Exibindo leads ativos sem avanço de etapa há mais de ${stagnantDays} dias.`
      : null;
  const isValidStatus = filters.status && (schema.leadStatusValues as readonly string[]).includes(filters.status);
  const statusFilter =
    attention === "unworked"
      ? and(inArray(schema.leads.status, ["new", "distributed"]), isNull(schema.leads.serviceStartedAt))
      : attention === "stalled"
      ? and(
          inArray(schema.leads.status, [
            "in_contact",
            "contacted",
            "quote_sent",
            "negotiation",
            "documentation_pending",
            "under_analysis",
            "awaiting_reply",
          ]),
          lt(schema.leads.stageEnteredAt, stalledSince)
        )
      : filters.status === CLOSING_STAGE_FILTER
      ? inArray(schema.leads.status, [...CLOSING_STAGE_STATUSES] as (typeof schema.leadStatusValues)[number][])
      : isValidStatus
      ? eq(schema.leads.status, filters.status as (typeof schema.leadStatusValues)[number])
      : null;
  const searchFilter = filters.search
    ? or(ilike(schema.leads.nome, `%${filters.search}%`), ilike(schema.leads.telefone, `%${filters.search}%`))
    : null;

  const expiredUnworkedBrokerFilter =
    context.role === "broker"
      ? or(
          ne(schema.leads.status, "distributed"),
          isNotNull(schema.leads.firstContactAt),
          isNull(schema.leads.assignedAt),
          gte(
            schema.leads.assignedAt,
            sql`now() - (COALESCE(NULLIF(${schema.tenants.slaFirstContactMinutes}, ''), '15')::integer * interval '1 minute')`
          )
        )
      : null;

  let isMatrix = false;
  if (context.branchId) {
    const [userBranch] = userBranchRows;
    isMatrix = userBranch?.name?.toLowerCase() === "matriz";
  } else {
    isMatrix = true;
  }

  const isMarketing = context.jobTitle === "marketing";

  const branchFilter = isMarketing
    ? isMatrix
      ? filters.branch
        ? eq(schema.leads.branchId, filters.branch)
        : null
      : inContextUnit(schema.leads.branchId, context)
    : context.role === "manager" && context.branchId
    ? inContextUnit(schema.leads.branchId, context)
    : context.role === "broker"
    ? eq(schema.leads.corretorId, context.userId)
    : filters.branch
    ? eq(schema.leads.branchId, filters.branch)
    : null;

  const tipoFilter = filters.tipo === "PF"
    ? eq(schema.leads.tipo, "PF")
    : filters.tipo === "PJ"
      ? inArray(schema.leads.tipo, ["PJ", "PME"])
      : filters.tipo === "PME"
        ? eq(schema.leads.tipo, "PME")
        : null;
  const origemFilter = filters.origem === "manual" || filters.origem === "webhook" ? eq(schema.leads.origem, filters.origem) : null;
  // ?listaImportada= (01/12/2026): só listas que quem vê pode ver (supervisor, as dele; gestor, as da unidade).
  const importListOptions = await loadImportListOptions(context);
  const importListId = filters.listaImportada && importListOptions.some((item) => item.id === filters.listaImportada) ? filters.listaImportada : null;
  const importListFilter = importListId
    ? sql`exists (select 1 from leads il where il.id = ${schema.leads.id} and il.import_list_id = ${importListId})`
    : null;
  // ?tag=: leads whose conversation has this tag.
  const tagFilter = filters.tag && /^[0-9a-f-]{36}$/i.test(filters.tag)
    ? sql`exists (select 1 from lead_tag_assignments lta where lta.lead_id = ${schema.leads.id} and lta.tag_id = ${filters.tag})`
    : null;
  const qualificationFilter = filters.qualification ? eq(schema.leads.qualificationStatus, filters.qualification) : null;
  const corretorFilter = filters.corretor ? eq(schema.leads.corretorId, filters.corretor) : null;
  // Com tarefa atrasada (?tarefa=atrasada): tarefa aberta com prazo vencido.
  const overdueTaskFilter = filters.tarefa === OVERDUE_TASK_VALUE ? overdueTaskLeadFilter() : null;
  // Queue tabs (?fila=): a queue id or "sem-fila".
  // Supervisor (1/12/2026, pedido do diretor): sem filas. Duas visões só, Leads Empresa x Leads Listagens (?fonte=).
  const supervisorSource = context.role === "supervisor" ? (filters.fonte === "listagem" ? "listagem" as const : "empresa" as const) : null;
  const queueTab = supervisorSource ? null : readQueueTab(filters.fila);
  const queueFilter = queueTab?.kind === "none" ? isNull(schema.leads.queueId) : queueTab?.kind === "queue" ? eq(schema.leads.queueId, queueTab.queueId) : null;
  const ownListImport = sql`(${schema.leads.sourceChannel} = ${TEAM_LIST_SOURCE} and ${schema.leads.sourceMetadata}->>'supervisorId' = ${context.userId})`;
  const sourceFilter = supervisorSource === "listagem"
    ? eq(schema.leads.sourceChannel, TEAM_LIST_SOURCE)
    : supervisorSource === "empresa"
      ? or(isNull(schema.leads.sourceChannel), ne(schema.leads.sourceChannel, TEAM_LIST_SOURCE))
      : null;
  const periodFilter = filters.period ? gte(schema.leads.createdAt, periodStart(period)) : null;
  const metaCampaignEligibility = eligibleCampaignsOnly
      ? await withPerfSpan("leads.campaign_eligibility", () => Promise.all([
        Promise.resolve(systemSettings.get(`meta_lead_capture_mode_${context.tenantId}`) ?? null),
        db.select({ campaignId: schema.metaCampaignQueueRoutes.campaignId, enabled: schema.metaCampaignQueueRoutes.enabled })
          .from(schema.metaCampaignQueueRoutes)
          .where(eq(schema.metaCampaignQueueRoutes.tenantId, context.tenantId))
          .catch(() => []),
        db.select({ id: schema.metaAdQueueRoutes.id })
          .from(schema.metaAdQueueRoutes)
          .where(eq(schema.metaAdQueueRoutes.tenantId, context.tenantId))
          .limit(1)
          .catch(() => []),
        db.select({ id: schema.metaFormQueueRoutes.id })
          .from(schema.metaFormQueueRoutes)
          .where(eq(schema.metaFormQueueRoutes.tenantId, context.tenantId))
          .limit(1)
          .catch(() => []),
      ]).then(([storedMode, campaignRules, adRules, formRules]) => resolveMetaCampaignEligibility({
        storedMode,
        campaignRules,
        hasTenantRules: campaignRules.length > 0 || adRules.length > 0 || formRules.length > 0,
      })))
    : null;
  const eligibleCampaignFilter = !metaCampaignEligibility
    ? null
    : metaCampaignEligibility.mode === "disabled"
      ? sql`false`
      : metaCampaignEligibility.mode === "all"
        ? and(eq(schema.leads.sourceChannel, "meta_lead_ads"), isNotNull(schema.leads.metaCampaignId))
        : metaCampaignEligibility.campaignIds.length
          ? and(eq(schema.leads.sourceChannel, "meta_lead_ads"), inArray(schema.leads.metaCampaignId, metaCampaignEligibility.campaignIds))
          : sql`false`;

  // TableCN dynamic URL filters & sorting
  let parsedTableFilters: ExtendedColumnFilter<any>[] = [];
  try {
    if (filters.filters) parsedTableFilters = JSON.parse(filters.filters);
  } catch {}

  let parsedTableSort: ExtendedColumnSort<any>[] = [];
  try {
    if (filters.sort) parsedTableSort = JSON.parse(filters.sort);
  } catch {}

  const joinOp = (filters.joinOperator as JoinOperator) ?? "and";
  const tablecnFilter = buildDrizzleFilter(parsedTableFilters, leadsColumnMap, joinOp);
  const tablecnOrderBy = buildDrizzleOrderBy(parsedTableSort, leadsSortMap);

  const qualifiedOrDistributedFilter = or(
    isNotNull(schema.leads.corretorId),
    ne(schema.leads.qualificationState, "IN_PROGRESS"),
    inArray(schema.leads.qualificationStatus, ["waiting_human", "no_whatsapp_contact", "meta_blocked"]),
    inArray(schema.leads.qualificationStatus, ["qualified", "hot", "warm", "cold", "manual_transfer", "disqualified"]),
    inArray(schema.leads.status, ["distributed", "in_contact", "contacted", "quote_sent", "negotiation", "converted", "lost"])
  );

  // Keep the common scope independent from the active projection. The
  // unassigned tab is a server-backed dataset of its own; deriving it from the
  // current page would produce a partial list and a misleading total.
  const baseWhereAllQueues = and(
    // Leads Listagens: também os da lista dele ainda sem corretor (a equipe só alcança quem já tem corretor dela).
    supervisorSource === "listagem" ? or(buildLeadScopeWhere(context, { requestedBranchId: filters.branch }), ownListImport) : buildLeadScopeWhere(context, { requestedBranchId: filters.branch }),
    ...(sourceFilter ? [sourceFilter] : []),
    isNull(schema.leads.deletedAt),
    isNull(schema.leads.archivedAt),
    ...(tablecnFilter ? [tablecnFilter] : []),
    ...(periodFilter ? [periodFilter] : []),
    ...(statusFilter ? [statusFilter] : []),
    ...(searchFilter ? [searchFilter] : []),
    ...(tipoFilter ? [tipoFilter] : []),
    ...(origemFilter ? [origemFilter] : []),
    ...(tagFilter ? [tagFilter] : []),
    ...(importListFilter ? [importListFilter] : []),
    ...(qualificationFilter ? [qualificationFilter] : []),
    ...(corretorFilter ? [corretorFilter] : []),
    ...(overdueTaskFilter ? [overdueTaskFilter] : []),
    ...(eligibleCampaignFilter ? [eligibleCampaignFilter] : []),
    ...(expiredUnworkedBrokerFilter ? [expiredUnworkedBrokerFilter] : [])
  );
  const baseWhere = and(baseWhereAllQueues, ...(queueFilter ? [queueFilter] : []));

  const commonWhere = and(baseWhere, qualifiedOrDistributedFilter);

  const where = and(
    commonWhere,
    ...(canViewUnassigned && initialView === "sem-atribuicao"
      ? [isNull(schema.leads.corretorId)]
      : []),
  );
  const unassignedWhereAllQueues = canViewUnassigned
    ? and(
        buildUnassignedLeadWhere(context, { requestedBranchId: filters.branch }),
        ...(tablecnFilter ? [tablecnFilter] : []),
        ...(periodFilter ? [periodFilter] : []),
        ...(statusFilter ? [statusFilter] : []),
        ...(searchFilter ? [searchFilter] : []),
        ...(tipoFilter ? [tipoFilter] : []),
        ...(origemFilter ? [origemFilter] : []),
        ...(tagFilter ? [tagFilter] : []),
    ...(importListFilter ? [importListFilter] : []),
        ...(qualificationFilter ? [qualificationFilter] : []),
        ...(corretorFilter ? [corretorFilter] : []),
        ...(overdueTaskFilter ? [overdueTaskFilter] : []),
        ...(eligibleCampaignFilter ? [eligibleCampaignFilter] : []),
        ...(expiredUnworkedBrokerFilter ? [expiredUnworkedBrokerFilter] : []),
      )
    : null;
  const unassignedWhere = unassignedWhereAllQueues ? and(unassignedWhereAllQueues, ...(queueFilter ? [queueFilter] : [])) : null;
  // The tab counts follow every other filter, but not the queue itself.
  const queueCountWhere = canViewUnassigned && initialView === "sem-atribuicao" && unassignedWhereAllQueues
    ? unassignedWhereAllQueues
    : and(baseWhereAllQueues, qualifiedOrDistributedFilter);

  const isDirector = context.role === "director" || (isMarketing && isMatrix);

  // A single, tenant-scoped snapshot powers the plantão marker in the lead
  // table. It is intentionally resolved on the server so the badge cannot be
  // forged by client state and does not add an N+1 lookup per row.
  const dutyNow = new Date();
  const dutyLocal = getLocalDutyParts(dutyNow);

  const offset = (page - 1) * pageSize;
  const finalOrderBy = tablecnOrderBy.length > 0 ? tablecnOrderBy : [desc(schema.leads.createdAt)];

  const [
    totalCountResult,
    availablePlans,
    leads,
    legacyPlans,
    branches,
    pausedBranchCount,
    slaSettings,
    brokers,
    rawQualifyingLeads,
    activeQueues,
    urgentLead,
    unassignedCountResult,
    unassignedRows,
    activeDutyAssignments,
    managementUserRows,
    queueCounts,
  ] = await withPerfSpan("leads.data_loader", () => Promise.all([
    withPerfSpan("leads.count", () => db.select({ total: count() }).from(schema.leads).where(where)),
    withPerfSpan("leads.catalog_plans", () => listAvailableCatalogPlans(context)),
    withPerfSpan("leads.list", () => canViewUnassigned && initialView === "sem-atribuicao"
      ? Promise.resolve([])
      : db
      .select({
        id: schema.leads.id,
        nome: schema.leads.nome,
        telefone: schema.leads.telefone,
        email: schema.leads.email,
        status: schema.leads.status,
        qualificationStatus: schema.leads.qualificationStatus,
        qualificationState: schema.leads.qualificationState,
        distributionStatus: schema.leads.distributionStatus,
        distributionRemovalReason: schema.leads.distributionRemovalReason,
        distributionRemovalNote: schema.leads.distributionRemovalNote,
        origem: schema.leads.origem,
        sourceChannel: schema.leads.sourceChannel,
        assignmentSource: schema.leads.assignmentSource,
        sourceCampaign: schema.leads.sourceCampaign,
        sourceMetadata: schema.leads.sourceMetadata,
        tipo: schema.leads.tipo,
        createdAt: schema.leads.createdAt,
        assignedAt: schema.leads.assignedAt,
        stageEnteredAt: schema.leads.stageEnteredAt,
        serviceStartedAt: schema.leads.serviceStartedAt,
        firstContactAt: schema.leads.firstContactAt,
        corretorId: schema.leads.corretorId,
        corretorNome: schema.user.name,
        branchId: schema.leads.branchId,
        branchName: schema.branches.name,
        qualificationDetails: schema.leads.qualificationDetails,
        monthlyValue: schema.leads.monthlyValue,
        livesCount: schema.leads.livesCount,
        proposalMonthlyValue: sql<string | null>`(select ${schema.proposals.totalMonthly} from ${schema.proposals} where ${schema.proposals.tenantId} = ${schema.leads.tenantId} and ${schema.proposals.leadId} = ${schema.leads.id} and ${schema.proposals.status} in ('rascunho', 'em_revisao', 'enviada', 'visualizada', 'negociacao', 'aprovada') order by ${schema.proposals.createdAt} desc limit 1)`,
        proposalLivesCount: sql<number | null>`(select ${schema.proposals.beneficiaryCount} from ${schema.proposals} where ${schema.proposals.tenantId} = ${schema.leads.tenantId} and ${schema.proposals.leadId} = ${schema.leads.id} and ${schema.proposals.status} in ('rascunho', 'em_revisao', 'enviada', 'visualizada', 'negociacao', 'aprovada') order by ${schema.proposals.createdAt} desc limit 1)`.mapWith(schema.proposals.beneficiaryCount),
        activeSaleMonthlyValue: sql<string | null>`(select coalesce(nullif(${schema.sales.approvedValue}, 0), ${schema.sales.saleValue}) from ${schema.sales} where ${schema.sales.tenantId} = ${schema.leads.tenantId} and ${schema.sales.leadId} = ${schema.leads.id} and ${schema.sales.status} = 'active' order by ${schema.sales.createdAt} desc limit 1)`,
        queueId: schema.leads.queueId,
        queueName: schema.leadQueues.name,
        queueColorHue: schema.leadQueues.colorHue,
        lastContactAt: leadLastContactAtSql,
      })
      .from(schema.leads)
      .leftJoin(schema.user, eq(schema.leads.corretorId, schema.user.id))
      .leftJoin(schema.branches, eq(schema.leads.branchId, schema.branches.id))
      .leftJoin(schema.leadQueues, eq(schema.leads.queueId, schema.leadQueues.id))
      .where(where)
      .orderBy(...finalOrderBy)
        .limit(pageSize)
        .offset(offset)),
    withPerfSpan("leads.legacy_plans", () => getCachedLegacyPlans(context.tenantId)),
    withPerfSpan("leads.branches", () => getCachedLeadsBranches(context.tenantId)),
    isDirector
      ? withPerfSpan("leads.paused_branch_count", () => getCachedPausedBranchCount(context.tenantId))
      : Promise.resolve(0),
    withPerfSpan("leads.sla_settings", () => getCachedSlaSettings(context.tenantId)),
    withPerfSpan("leads.brokers", () => getCachedLeadsBrokers(context.tenantId, context.role, context.branchId ?? null, context.userId)),
    withPerfSpan("leads.qualifying_list", () => db
      .select({
        id: schema.leads.id,
        nome: schema.leads.nome,
        telefone: schema.leads.telefone,
        email: schema.leads.email,
        status: schema.leads.status,
        qualificationStatus: schema.leads.qualificationStatus,
        qualificationState: schema.leads.qualificationState,
        qualificationScore: schema.leads.qualificationScore,
        qualificationDetails: schema.leads.qualificationDetails,
        origem: schema.leads.origem,
        sourceChannel: schema.leads.sourceChannel,
        assignmentSource: schema.leads.assignmentSource,
        sourceCampaign: schema.leads.sourceCampaign,
        sourceMetadata: schema.leads.sourceMetadata,
        tipo: schema.leads.tipo,
        queueId: schema.leads.queueId,
        queueName: schema.leadQueues.name,
        queueColorHue: schema.leadQueues.colorHue,
        branchId: schema.leads.branchId,
        branchName: schema.branches.name,
        createdAt: schema.leads.createdAt,
      })
      .from(schema.leads)
      .leftJoin(schema.leadQueues, eq(schema.leads.queueId, schema.leadQueues.id))
      .leftJoin(schema.branches, eq(schema.leads.branchId, schema.branches.id))
      .where(
        and(
          eq(schema.leads.tenantId, context.tenantId),
          isNull(schema.leads.deletedAt),
          isNull(schema.leads.archivedAt),
          isNull(schema.leads.corretorId),
          or(
            eq(schema.leads.qualificationState, "IN_PROGRESS"),
            eq(schema.leads.qualificationStatus, "pending"),
            eq(schema.leads.qualificationStatus, "qualifying"),
            isNull(schema.leads.qualificationStatus)
          ),
          notInArray(schema.leads.qualificationStatus, ["qualified", "hot", "warm", "cold", "disqualified", "not_qualified", "waiting_human", "no_whatsapp_contact", "meta_blocked"]),
          ...(eligibleCampaignFilter ? [eligibleCampaignFilter] : []),
          ...(queueFilter ? [queueFilter] : []),
          // Gestor (03/12): em qualificação só aparece o que está nas filas da unidade dele.
          context.role === "manager" ? buildLeadScopeWhere(context) : undefined
        )
      )
      .orderBy(desc(schema.leads.createdAt))
      .limit(50)),
    withPerfSpan("leads.active_queues", () => getCachedActiveQueues(context.tenantId)),
    withPerfSpan("leads.urgent", () => getUrgentLeadForUser().catch(() => null)),
    withPerfSpan("leads.unassigned_count", () => unassignedWhere
      ? db.select({ total: count() }).from(schema.leads).where(unassignedWhere)
      : Promise.resolve([{ total: 0 } as { total: number }])),
    withPerfSpan("leads.unassigned_list", () => unassignedWhere && initialView === "sem-atribuicao"
      ? db
        .select({
          id: schema.leads.id,
          nome: schema.leads.nome,
          telefone: schema.leads.telefone,
          email: schema.leads.email,
          status: schema.leads.status,
          qualificationStatus: schema.leads.qualificationStatus,
          qualificationState: schema.leads.qualificationState,
          distributionStatus: schema.leads.distributionStatus,
          distributionRemovalReason: schema.leads.distributionRemovalReason,
          distributionRemovalNote: schema.leads.distributionRemovalNote,
          origem: schema.leads.origem,
          sourceChannel: schema.leads.sourceChannel,
          assignmentSource: schema.leads.assignmentSource,
          sourceCampaign: schema.leads.sourceCampaign,
          sourceMetadata: schema.leads.sourceMetadata,
          tipo: schema.leads.tipo,
          createdAt: schema.leads.createdAt,
          assignedAt: schema.leads.assignedAt,
          stageEnteredAt: schema.leads.stageEnteredAt,
          serviceStartedAt: schema.leads.serviceStartedAt,
          firstContactAt: schema.leads.firstContactAt,
          corretorId: schema.leads.corretorId,
          corretorNome: schema.user.name,
          branchId: schema.leads.branchId,
          branchName: schema.branches.name,
          qualificationDetails: schema.leads.qualificationDetails,
          monthlyValue: schema.leads.monthlyValue,
          livesCount: schema.leads.livesCount,
          proposalMonthlyValue: sql<string | null>`(select ${schema.proposals.totalMonthly} from ${schema.proposals} where ${schema.proposals.tenantId} = ${schema.leads.tenantId} and ${schema.proposals.leadId} = ${schema.leads.id} and ${schema.proposals.status} in ('rascunho', 'em_revisao', 'enviada', 'visualizada', 'negociacao', 'aprovada') order by ${schema.proposals.createdAt} desc limit 1)`,
          proposalLivesCount: sql<number | null>`(select ${schema.proposals.beneficiaryCount} from ${schema.proposals} where ${schema.proposals.tenantId} = ${schema.leads.tenantId} and ${schema.proposals.leadId} = ${schema.leads.id} and ${schema.proposals.status} in ('rascunho', 'em_revisao', 'enviada', 'visualizada', 'negociacao', 'aprovada') order by ${schema.proposals.createdAt} desc limit 1)`.mapWith(schema.proposals.beneficiaryCount),
          activeSaleMonthlyValue: sql<string | null>`(select coalesce(nullif(${schema.sales.approvedValue}, 0), ${schema.sales.saleValue}) from ${schema.sales} where ${schema.sales.tenantId} = ${schema.leads.tenantId} and ${schema.sales.leadId} = ${schema.leads.id} and ${schema.sales.status} = 'active' order by ${schema.sales.createdAt} desc limit 1)`,
          queueId: schema.leads.queueId,
          queueName: schema.leadQueues.name,
          queueColorHue: schema.leadQueues.colorHue,
        })
        .from(schema.leads)
        .leftJoin(schema.user, eq(schema.leads.corretorId, schema.user.id))
        .leftJoin(schema.branches, eq(schema.leads.branchId, schema.branches.id))
        .leftJoin(schema.leadQueues, eq(schema.leads.queueId, schema.leadQueues.id))
        .where(unassignedWhere)
        .orderBy(...finalOrderBy)
        .limit(pageSize)
        .offset(offset)
      : Promise.resolve([])),
    withPerfSpan("leads.active_duty_assignments", () => getCachedActiveDutyAssignments(context.tenantId, dutyLocal, dutyNow)),
    withPerfSpan("leads.management_users", () => db
      .select({ userId: schema.tenantMemberships.userId })
      .from(schema.tenantMemberships)
      .where(and(
        eq(schema.tenantMemberships.tenantId, context.tenantId),
        inArray(schema.tenantMemberships.role, ["director", "manager"]),
      ))),
    withPerfSpan("leads.queue_counts", () => db
      .select({ queueId: schema.leads.queueId, queueName: schema.leadQueues.name, total: count() })
      .from(schema.leads)
      .leftJoin(schema.leadQueues, eq(schema.leads.queueId, schema.leadQueues.id))
      .leftJoin(schema.tenants, eq(schema.leads.tenantId, schema.tenants.id))
      .where(queueCountWhere)
      .groupBy(schema.leads.queueId, schema.leadQueues.name)
      .catch(() => [])),
  ]));

  const totalItems = Number(totalCountResult[0]?.total ?? 0);
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const unassignedTotalItems = Number(unassignedCountResult[0]?.total ?? 0);
  const unassignedTotalPages = Math.ceil(unassignedTotalItems / pageSize) || 1;
  const activeDutyBrokerKeys = new Set(activeDutyAssignments.map((assignment) => `${assignment.branchId}:${assignment.brokerId}`));
  const managementUserIds = new Set(managementUserRows.map((row) => row.userId));
  const isLeadOnActiveDuty = (lead: { branchId: string | null; corretorId: string | null }) => Boolean(
    lead.branchId && lead.corretorId && activeDutyBrokerKeys.has(`${lead.branchId}:${lead.corretorId}`),
  );
  // Lista interna da equipe (16/11): na coluna Fila, o nome da equipe que importou ("Equipe Valéria Gentil").
  const teamListSupervisorIds = [...new Set([...leads, ...unassignedRows].flatMap((lead) => {
    const supervisorId = lead.sourceChannel === TEAM_LIST_SOURCE ? (lead.sourceMetadata as { supervisorId?: unknown } | null)?.supervisorId : null;
    return typeof supervisorId === "string" ? [supervisorId] : [];
  }))];
  const teamListNames = new Map((teamListSupervisorIds.length
    ? await getDatabase().select({ id: schema.user.id, name: schema.user.name, teamName: schema.supervisorTeams.name }).from(schema.user)
      .leftJoin(schema.supervisorTeams, and(eq(schema.supervisorTeams.supervisorId, schema.user.id), eq(schema.supervisorTeams.tenantId, context.tenantId)))
      .where(inArray(schema.user.id, teamListSupervisorIds))
    : []).map((row) => [row.id, row.teamName?.trim() || `Equipe ${row.name}`]));
  const teamQueueName = (lead: { sourceChannel: string | null; sourceMetadata: unknown; queueName: string | null }) => {
    // Supervisor (1/12/2026): no lugar do nome da fila ou da lista, só Leads Empresa ou Leads Listagem.
    if (supervisorSource) return lead.sourceChannel === TEAM_LIST_SOURCE ? "Leads Listagem" : "Leads Empresa";
    if (lead.sourceChannel !== TEAM_LIST_SOURCE) return lead.queueName;
    const supervisorId = (lead.sourceMetadata as { supervisorId?: unknown } | null)?.supervisorId;
    return (typeof supervisorId === "string" ? teamListNames.get(supervisorId) : null) ?? "Lista da equipe";
  };
  const returnedUnacceptedIds = await getReturnedUnacceptedLeadIds(context.tenantId, [...leads, ...unassignedRows].filter((lead) => !lead.corretorId).map((lead) => lead.id));

  // Merge legacy carrier plans with global + private catalog plans
  const seen = new Set<string>();
  const plans: Array<{ id: string; name: string; carrierName: string }> = [];
  for (const p of legacyPlans) {
    if (!seen.has(p.id)) {
      seen.add(p.id);
      plans.push(p);
    }
  }
  for (const p of availablePlans) {
    if (!seen.has(p.planId)) {
      seen.add(p.planId);
      plans.push({ id: p.planId, name: p.planName, carrierName: p.carrierName });
    }
  }

  const distributedPhones = new Set(
    leads
      .map((l) => (l.telefone ? l.telefone.replace(/\D/g, "") : ""))
      .filter(Boolean)
  );

  const qualifyingLeads = rawQualifyingLeads
    .filter((item) => {
      if (item.status === "distributed") return false;
      const p = item.telefone ? item.telefone.replace(/\D/g, "") : "";
      if (!p) return true;
      return !distributedPhones.has(p) && (p.length < 11 || !distributedPhones.has(p.slice(-11)));
    })
    .map((item) => ({
      ...item,
      qualificationScore: item.qualificationScore ?? 0,
      qualificationDetails: (item.qualificationDetails as Record<string, unknown>) ?? {},
      createdAt: item.createdAt.toISOString(),
    }));

  const [leadTagList, tagsByLead] = await Promise.all([
    listLeadTags(context.tenantId),
    getLeadTagsByLead(context.tenantId, [...leads, ...qualifyingLeads, ...unassignedRows].map((lead) => lead.id)),
  ]);

  const slaFirstContactMinutes = Number(slaSettings.slaFirstContactMinutes);
  const slaStagnantDays = Number(slaSettings.slaStagnantDays);
  const leadManagementActionsEnabled = systemSettings.get("feature_lead_management_actions_enabled") !== "false";
  const leadCommercialValuesEnabled = systemSettings.get(FEATURE_FLAGS.LEAD_COMMERCIAL_VALUES.key) !== "false";
  // RCD: detect if any filter is active to switch empty state copy
  // Queue tabs: in the workspace, right under the view tabs (and above the empty state).
  const queueTabs = (
    <LeadsQueueTabs
      tabs={buildQueueTabs({ activeQueues, counts: queueCounts.map((row) => ({ ...row, total: Number(row.total) })) })}
      current={queueTab?.kind === "none" ? "sem-fila" : queueTab?.kind === "queue" ? queueTab.queueId : ""}
    />
  );
  const isFiltered = !!(
    filters.search ||
    filters.status ||
    filters.attention ||
    filters.corretor ||
    filters.branch ||
    filters.origem ||
    filters.tipo ||
    filters.qualification ||
    filters.fila ||
    filters.tarefa === OVERDUE_TASK_VALUE ||
    eligibleCampaignsOnly
    || (canViewUnassigned && initialView === "sem-atribuicao")
  );
  // Esfriando (?view=esfriando): o radar dos leads parados, com o mesmo escopo e os mesmos filtros da tela.
  const coolingRows = initialView === "esfriando"
    ? await withPerfSpan("leads.cooling", () => listCoolingLeads(context, { requestedBranchId: filters.branch, extra: commonWhere }))
    : null;
  // Esperando resposta (?view=esperando): clientes esperando uma pessoa da equipe, com o mesmo escopo e filtros da tela.
  const waiting = initialView === "esperando"
    ? await withPerfSpan("leads.waiting", () => listWaitingLeads(context, { requestedBranchId: filters.branch, extra: commonWhere }))
    : null;
  // Previsão do mês (26/11): só no kanban Lite com valores comerciais; no escopo de quem vê e na filial escolhida.
  // Se a consulta falhar, a linha só não aparece.
  const forecast = directorLitePage && leadCommercialValuesEnabled ? await loadLiteForecast(context, filters.branch ?? null) : null;
  const hasWorkspace = Boolean(leads.length || qualifyingLeads.length || unassignedRows.length || initialView === "esfriando" || initialView === "esperando");
  // Gestor com mais de uma unidade (03/12/2026): seletor "Unidade" na barra; a escolha vai no ?branch= e o escopo confere no banco.
  // 03/12: a unidade agora vem do seletor do menu (uma ou "Todas as unidades"); em Todas, a barra ainda filtra por uma.
  const managerUnits = context.branchIds?.length ? await getManagerUnitSwitch(context).catch(() => null) : null;
  const unitTabs = managerUnits ? {
    options: managerUnits.unitOptions,
    current: filters.branch && managerUnits.unitOptions.some((option) => option.value === filters.branch) ? filters.branch : "",
  } : undefined;
  // Props simples (serializáveis): no Lite o LeadsWorkspace (client) monta o LeadsFilters com as abas no fim da barra.
  const leadsFiltersProps = {
    branches,
    brokers,
    initialBranch: filters.branch,
    initialCorretor: filters.corretor,
    initialOrigem: filters.origem,
    hideOriginFilters: context.role === "broker",
    hideManagementFilters: simpleFilters,
    importLists: importListOptions,
    initialImportList: importListId ?? undefined,
    initialPageSize: filters.pageSize,
    initialQualification: filters.qualification,
    initialSearch: filters.search,
    initialStatus: filters.status,
    initialTipo: filters.tipo,
    initialEligibleCampaigns: filters.eligibleCampaigns,
    initialTag: filters.tag,
    tags: leadTagList,
    storageKey: `ancorahub:leads-filters:${context.tenantId}:${context.userId}`,
    // Só o Lite usa: as filas e o período viram seletores na barra (mesmos ?fila= e ?period= de hoje).
    ...(directorLitePage ? {
      // Supervisor (1/12/2026): sem o seletor de filas.
      ...(supervisorSource ? {} : {
        queueTabs: {
          tabs: buildQueueTabs({ activeQueues, counts: queueCounts.map((row) => ({ ...row, total: Number(row.total) })) }),
          current: queueTab?.kind === "none" ? "sem-fila" : queueTab?.kind === "queue" ? queueTab.queueId : "",
        },
      }),
      period,
      ...(unitTabs ? { unitTabs } : {}),
    } : {}),
  } satisfies LeadsFiltersProps;
  const leadsFilters = <LeadsFilters {...leadsFiltersProps} />;

  const staleStage = context.role === "director" && (await getFeatureFlag(FEATURE_FLAGS.STALE_STAGE_RULE).catch(() => "true")) !== "false"
    ? await getStaleStageState(context.tenantId).catch(() => null)
    : null;

  const headerSummary = [
    `${totalItems.toLocaleString("pt-BR")} ${totalItems === 1 ? "lead" : "leads"}`,
    context.role === "director" && unassignedTotalItems > 0 ? `${unassignedTotalItems.toLocaleString("pt-BR")} sem corretor` : null,
  ].filter(Boolean).join(" · ");
  const headerActions = (
          <LeadsHeaderActions
            period={period}
            plans={plans}
            branches={branches}
            queues={activeQueues}
            role={context.role}
            jobTitle={context.jobTitle}
            branchId={context.branchId}
            urgentLead={urgentLead}
            initiallyOpen={filters.new === "1"}
          >
            <NextUrgentLeadButton lead={urgentLead} />
          </LeadsHeaderActions>
  );

  return (
    <>
      {/* Lite (27/11/2026, artifact "Leads da gestão" 1:1): sem a faixa de topo; título, resumo e ações na página. */}
      {directorLitePage ? null : (
        <DashboardHeader breadcrumb="Operação comercial" title="Leads" summary={headerSummary} rightSlot={headerActions} />
      )}
      <LeadsLiveSync />
      <main className={directorLitePage ? `arc-venancor ${leads1a1.gx} ${leads1a1.page}` : "mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 flex-col gap-5 bg-background p-4 pb-28 sm:p-6 lg:gap-6 lg:p-8 lg:pb-8"} data-skin={directorLitePage ? "diretor" : undefined}>
        {directorLitePage ? (
          <header className={leads1a1.head}>
            <div>
              <h1 className={leads1a1.title}>{supervisorSource === "listagem" ? "Leads Listagens" : supervisorSource === "empresa" ? "Leads Empresa" : "Leads"}</h1>
              <p className={leads1a1.summary}>{headerSummary}</p>
            </div>
            {headerActions}
          </header>
        ) : null}
        {/* Supervisor (1/12/2026): em Leads Listagens, a área das listas (importar, distribuir) acima dos leads delas. */}
        {directorLitePage && supervisorSource === "listagem" ? await supervisorListsBoard(context) : null}
        {/* Attention Note */}
        {attentionNote ? <ContextNote variant="warning">{attentionNote}</ContextNote> : null}

        {/* Paused Branch Alert */}
        {/* Lite (27/11/2026): o aviso de filial pausada saiu do desenho da /leads; segue no modo antigo. */}
        {isDirector && pausedBranchCount > 0 && !directorLitePage ? (
          // Faixa de uma linha (skill interface-enxuta): o problema contado e a ação ao lado.
          <p role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[var(--radius-card)] border border-warning/25 bg-warning/5 px-3 py-2 text-sm text-foreground">
            <WifiHigh aria-hidden="true" className="size-4 shrink-0 text-warning" />
            <span className="font-medium">{pausedBranchCount} {pausedBranchCount === 1 ? "filial está com" : "filiais estão com"} recebimento de leads pausado</span>
            <span className="text-muted-foreground">· os leads de webhooks não serão roteados para {pausedBranchCount === 1 ? "ela" : "elas"} até reativar</span>
            <Link href="/leads/distribuicao" className="ml-auto font-medium text-primary underline-offset-4 hover:underline">Revisar distribuição</Link>
          </p>
        ) : null}

        {/* Regra de chat parado em simulação (05/11): o diretor vê o que mudaria e liga com um toque. */}
        {staleStage && staleStage.mode === "simulate" ? <StaleStageSimulationCard simulation={staleStage.simulation} /> : null}

        {/* Filters */}
        {hasWorkspace ? null : leadsFilters}

        {/* Workspace or RCD Directional Empty State */}
        {hasWorkspace ? (
          <div className="space-y-4">
            <LeadsWorkspace
              leads={stripLeadOriginForRole(context.role, leads.map((lead) => ({
                ...lead,
                tags: tagsByLead.get(lead.id) ?? [],
                sourceMetadata: readMetaLeadDisplayDetails(lead.sourceChannel, lead.sourceMetadata),
                isPlantaoAtivo: isLeadOnActiveDuty(lead),
                returnedUnaccepted: returnedUnacceptedIds.has(lead.id),
                isManagementInvestigation: isManagementInvestigation(lead, managementUserIds),
                isTeamList: lead.sourceChannel === TEAM_LIST_SOURCE,
                isCallAncora: lead.assignmentSource === "call_ancora",
                queueName: teamQueueName(lead),
                createdAt: lead.createdAt.toISOString(),
                assignedAt: lead.assignedAt?.toISOString() ?? null,
                stageEnteredAt: lead.stageEnteredAt?.toISOString() ?? null,
                serviceStartedAt: lead.serviceStartedAt?.toISOString() ?? null,
                firstContactAt: lead.firstContactAt?.toISOString() ?? null,
                lastContactAt: lead.lastContactAt?.toISOString() ?? null,
                qualificationDetails: (lead.qualificationDetails as Record<string, unknown>) ?? null,
                ...resolveLeadCommercialValues({
                  lead: { monthlyValue: lead.monthlyValue, livesCount: lead.livesCount ?? legacyLeadLivesCount(lead.qualificationDetails) },
                  proposalMonthlyValue: lead.proposalMonthlyValue,
                  proposalLivesCount: lead.proposalLivesCount,
                  activeSaleMonthlyValue: lead.activeSaleMonthlyValue,
                }),
              })))}
              coolingLeads={coolingRows ? stripLeadOriginForRole(context.role, coolingRows.map((lead) => ({
                ...lead,
                tags: [],
                sourceMetadata: readMetaLeadDisplayDetails(lead.sourceChannel, lead.sourceMetadata),
                isTeamList: lead.sourceChannel === TEAM_LIST_SOURCE,
                queueName: teamQueueName(lead),
                createdAt: lead.createdAt.toISOString(),
                assignedAt: lead.assignedAt?.toISOString() ?? null,
                stageEnteredAt: lead.stageEnteredAt?.toISOString() ?? null,
                serviceStartedAt: lead.serviceStartedAt?.toISOString() ?? null,
                firstContactAt: lead.firstContactAt?.toISOString() ?? null,
                lastContactAt: lead.lastContactAt?.toISOString() ?? null,
                nextOpenTaskDueAt: lead.nextOpenTaskDueAt?.toISOString() ?? null,
                qualificationDetails: (lead.qualificationDetails as Record<string, unknown>) ?? null,
                ...resolveLeadCommercialValues({
                  lead: { monthlyValue: lead.monthlyValue, livesCount: lead.livesCount ?? legacyLeadLivesCount(lead.qualificationDetails) },
                }),
              }))) : null}
              waitingLeads={waiting ? stripLeadOriginForRole(context.role, waiting.rows.map((lead) => ({
                ...lead,
                tags: [],
                sourceMetadata: readMetaLeadDisplayDetails(lead.sourceChannel, lead.sourceMetadata),
                isTeamList: lead.sourceChannel === TEAM_LIST_SOURCE,
                queueName: teamQueueName(lead),
                createdAt: lead.createdAt.toISOString(),
                assignedAt: lead.assignedAt?.toISOString() ?? null,
                stageEnteredAt: lead.stageEnteredAt?.toISOString() ?? null,
                serviceStartedAt: lead.serviceStartedAt?.toISOString() ?? null,
                firstContactAt: lead.firstContactAt?.toISOString() ?? null,
                lastContactAt: lead.lastContactAt?.toISOString() ?? null,
                nextOpenTaskDueAt: lead.nextOpenTaskDueAt?.toISOString() ?? null,
                qualificationDetails: (lead.qualificationDetails as Record<string, unknown>) ?? null,
                ...resolveLeadCommercialValues({
                  lead: { monthlyValue: lead.monthlyValue, livesCount: lead.livesCount ?? legacyLeadLivesCount(lead.qualificationDetails) },
                }),
              }))) : null}
              waitingSettings={waiting?.settings ?? null}
              qualifyingLeads={stripLeadOriginForRole(context.role, qualifyingLeads.map((lead) => ({
                ...lead,
                tags: tagsByLead.get(lead.id) ?? [],
                sourceMetadata: readMetaLeadDisplayDetails(lead.sourceChannel, lead.sourceMetadata),
              })))}
              queues={activeQueues}
              contextRole={leadManagementActionsEnabled ? context.role : "broker"}
              contextUserId={context.userId}
              tags={leadTagList}
              postSaleEnabled={postSaleEnabled}
              showUnassignedFilter={canViewUnassigned}
              initialView={initialView}
              contextJobTitle={context.jobTitle}
              contextBranchId={context.branchId}
              slaFirstContactMinutes={slaFirstContactMinutes}
              slaStagnantDays={slaStagnantDays}
              commercialValuesEnabled={leadCommercialValuesEnabled}
              forecast={forecast}
              quotePlans={plans.map((plan) => ({ id: plan.id, name: plan.name }))}
              brokers={brokers}
              branches={branches.filter((branch) => (context.role === "director" || isContextUnit(context, branch.id)) && branch.status === "active" && branch.acceptingLeads && !branch.isDistributionHub)}
              manualAssignmentChoiceEnabled={systemSettings.get("feature_manual_lead_assignment_offer_choice_enabled") !== "false"}
              pageSize={pageSize}
              unassignedLeads={unassignedRows.map((lead) => ({
                ...lead,
                tags: tagsByLead.get(lead.id) ?? [],
                sourceMetadata: readMetaLeadDisplayDetails(lead.sourceChannel, lead.sourceMetadata),
                isPlantaoAtivo: isLeadOnActiveDuty(lead),
                returnedUnaccepted: returnedUnacceptedIds.has(lead.id),
                isManagementInvestigation: isManagementInvestigation(lead, managementUserIds),
                isTeamList: lead.sourceChannel === TEAM_LIST_SOURCE,
                isCallAncora: lead.assignmentSource === "call_ancora",
                queueName: teamQueueName(lead),
                createdAt: lead.createdAt.toISOString(),
                assignedAt: lead.assignedAt?.toISOString() ?? null,
                stageEnteredAt: lead.stageEnteredAt?.toISOString() ?? null,
                serviceStartedAt: lead.serviceStartedAt?.toISOString() ?? null,
                firstContactAt: lead.firstContactAt?.toISOString() ?? null,
                qualificationDetails: (lead.qualificationDetails as Record<string, unknown>) ?? null,
                ...resolveLeadCommercialValues({
                  lead: { monthlyValue: lead.monthlyValue, livesCount: lead.livesCount ?? legacyLeadLivesCount(lead.qualificationDetails) },
                  proposalMonthlyValue: lead.proposalMonthlyValue,
                  proposalLivesCount: lead.proposalLivesCount,
                  activeSaleMonthlyValue: lead.activeSaleMonthlyValue,
                }),
              }))}
              pagination={{
                currentPage: page,
                pageSize,
                totalItems,
                totalPages,
              }}
              unassignedPagination={{
                currentPage: page,
                pageSize,
                totalItems: unassignedTotalItems,
                totalPages: unassignedTotalPages,
              }}
              queueTabs={directorLitePage ? undefined : queueTabs}
              liteFilters={directorLitePage ? leadsFiltersProps : undefined}
              classicFilters={directorLitePage ? undefined : leadsFilters}
            />
          </div>
        ) : (
          /* RCD: Directional empty state — eliminates cognitive void, guides to next action */
          <div className="space-y-4">
          {directorLitePage ? null : queueTabs}
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-border px-6 py-14 text-center">
            {!isFiltered && (
              <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/8 ring-1 ring-primary/15">
                <Target className="size-7 text-primary" />
              </div>
            )}
            <div className="max-w-sm space-y-1.5">
              <p className="text-sm font-semibold text-foreground">
                {isFiltered ? "Nenhum lead encontrado com esses filtros" : "Sua próxima venda começa aqui"}
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {isFiltered
                  ? "Tente ampliar os filtros, remover o período ou buscar por outro termo."
                  : "Cadastre seu primeiro lead e inicie a negociação agora. Equipes que registram leads no sistema fecham 3× mais vendas."}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <ManualLeadSheet
                initiallyOpen={false}
                plans={plans}
                trigger={
                  <Button size="sm" className="gap-1.5 font-medium shadow-none">
                    <Plus className="size-3.5" />
                    Cadastrar lead
                  </Button>
                }
              />
              <BulkLeadImportDialog
                branches={branches}
                queues={activeQueues}
                role={context.role}
                jobTitle={context.jobTitle}
                branchId={context.branchId}
              />
            </div>
          </div>
          </div>
        )}

      </main>
    </>
  );
}

/** Leads Listagens do supervisor (1/12/2026): o quadro das listas, com os dados de hoje (importar e distribuir). */
async function supervisorListsBoard(context: TenantContext) {
  const [{ TeamListsBoard }, service, { getSupervisorTeamPageData }] = await Promise.all([
    import("@/features/supervisor-scope/team-lists-board"),
    import("@/features/supervisor-workspace/lead-import/service"),
    import("@/features/supervisor-workspace/my-team-queries"),
  ]);
  const [lists, brokers, team, canImport, pendingTotal] = await Promise.all([
    service.listSupervisorLeadLists(context).catch(() => []),
    service.listSupervisorTeamBrokers(context).catch(() => []),
    getSupervisorTeamPageData().catch(() => null),
    service.isSupervisorImportEnabled().catch(() => false),
    service.countPendingSupervisorLeads(context).catch(() => 0),
  ]);
  const open = new Map((team?.members ?? []).map((member) => [member.id, member.inService]));
  const teamBrokers = brokers.map((broker) => ({ id: broker.id, name: broker.name, availability: broker.availability ?? "available", open: open.get(broker.id) ?? 0 }));
  return <TeamListsBoard embedded teamName={team?.team?.name ?? "sua equipe"} lists={lists} team={teamBrokers} canImport={canImport} pendingTotal={pendingTotal} />;
}

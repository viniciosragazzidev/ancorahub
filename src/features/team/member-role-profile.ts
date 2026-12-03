import "server-only";

import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";

import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";
import { capabilityCatalog } from "@/features/custom-roles/catalog";
import { roleScopeLabel } from "@/features/custom-roles/member-scope";
import { isRoutePermission, routeCatalog } from "@/features/custom-roles/routes";
import { getManagerUnitDuties } from "@/features/manager-scope/unit-duty-queries";

import { getLastAccessByUser } from "./last-access-query";
import { isContextUnit } from "@/shared/auth/unit-scope";

/**
 * Dados dos perfis por função em /equipe/[id] (28/11/2026): supervisor (o time dele), gestor de unidade (a unidade
 * dele) e outras funções (cargo e acesso). Tudo sai de tabelas que já existem: vínculo corretor-supervisor em
 * tenant_memberships.supervisor_id, leads por corretor, vendas, feedbacks em supervisor_notes, cargo personalizado e a
 * sessão mais recente. Gestor que vê: só a própria unidade, como no resto do perfil. Datas em ISO.
 */

const ACTIVE_LEAD_STATUSES = ["distributed", "in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply"] as const;
const SALES_WINDOW_DAYS = 30;

export type RolePerson = {
  userId: string;
  name: string;
  email: string;
  role: string;
  status: "active" | "pending" | "disabled";
  availability: string;
  branchName: string | null;
  supervisorId: string | null;
  supervisorName: string | null;
  activeLeads: number;
  withoutFirstContact: number;
  sales: number;
};

function viewerBranchScope(context: TenantContext) {
  return context.role === "manager" ? context.branchId ?? "__sem_unidade__" : null;
}

function personStatus(membership: string, user: string | null): RolePerson["status"] {
  if (membership !== "active") return "disabled";
  if (user === "pending") return "pending";
  return user === "active" ? "active" : "disabled";
}

/** Leads ativos, sem 1º contato e vendas ativas em 30 dias de cada pessoa. Gestor: só leads da unidade dele. */
async function statsByUser(context: TenantContext, userIds: string[], now: Date) {
  const result = new Map<string, { activeLeads: number; withoutFirstContact: number; sales: number }>();
  if (!userIds.length) return result;
  const db = getDatabase();
  const branch = viewerBranchScope(context);
  const since = new Date(now.getTime() - SALES_WINDOW_DAYS * 86_400_000);
  const [leads, sales] = await Promise.all([
    db.select({
      userId: schema.leads.corretorId,
      active: sql<number>`count(*) filter (where ${schema.leads.status} in (${sql.join(ACTIVE_LEAD_STATUSES.map((status) => sql`${status}`), sql`, `)}))::int`,
      withoutFirstContact: sql<number>`count(*) filter (where ${schema.leads.firstContactAt} is null and ${schema.leads.status} not in ('lost', 'converted'))::int`,
    }).from(schema.leads).where(and(
      eq(schema.leads.tenantId, context.tenantId),
      inArray(schema.leads.corretorId, userIds),
      branch ? eq(schema.leads.branchId, branch) : undefined,
    )).groupBy(schema.leads.corretorId),
    db.select({ userId: schema.sales.brokerId, total: sql<number>`count(*)::int` })
      .from(schema.sales)
      .innerJoin(schema.leads, eq(schema.leads.id, schema.sales.leadId))
      .where(and(
        eq(schema.sales.tenantId, context.tenantId),
        inArray(schema.sales.brokerId, userIds),
        eq(schema.sales.status, "active"),
        gte(schema.sales.saleDate, since),
        branch ? eq(schema.leads.branchId, branch) : undefined,
      )).groupBy(schema.sales.brokerId),
  ]);
  for (const id of userIds) result.set(id, { activeLeads: 0, withoutFirstContact: 0, sales: 0 });
  for (const row of leads) if (row.userId) Object.assign(result.get(row.userId) ?? {}, { activeLeads: Number(row.active), withoutFirstContact: Number(row.withoutFirstContact) });
  for (const row of sales) if (row.userId) Object.assign(result.get(row.userId) ?? {}, { sales: Number(row.total) });
  return result;
}

async function people(context: TenantContext, where: ReturnType<typeof and>, now: Date): Promise<RolePerson[]> {
  const supervisor = schema.user;
  const rows = await getDatabase()
    .select({
      userId: schema.user.id,
      name: schema.user.name,
      email: schema.user.email,
      userStatus: schema.user.status,
      role: schema.tenantMemberships.role,
      status: schema.tenantMemberships.status,
      availability: schema.tenantMemberships.availabilityStatus,
      supervisorId: schema.tenantMemberships.supervisorId,
      branchName: schema.branches.name,
    })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
    .leftJoin(schema.branches, eq(schema.branches.id, schema.tenantMemberships.branchId))
    .where(where)
    .orderBy(schema.user.name);
  const supervisorIds = [...new Set(rows.map((row) => row.supervisorId).filter((id): id is string => Boolean(id)))];
  const [stats, supervisors] = await Promise.all([
    statsByUser(context, rows.map((row) => row.userId), now),
    supervisorIds.length
      ? getDatabase().select({ id: supervisor.id, name: supervisor.name }).from(supervisor).where(inArray(supervisor.id, supervisorIds))
      : Promise.resolve([]),
  ]);
  const supervisorNames = new Map(supervisors.map((row) => [row.id, row.name]));
  return rows.map((row) => ({
    userId: row.userId,
    name: row.name ?? row.email,
    email: row.email,
    role: row.role,
    status: personStatus(row.status, row.userStatus),
    availability: row.availability,
    branchName: row.branchName ?? null,
    supervisorId: row.supervisorId ?? null,
    supervisorName: row.supervisorId ? supervisorNames.get(row.supervisorId) ?? null : null,
    ...(stats.get(row.userId) ?? { activeLeads: 0, withoutFirstContact: 0, sales: 0 }),
  }));
}

function totals(list: RolePerson[]) {
  return list.reduce((sum, person) => ({
    activeLeads: sum.activeLeads + person.activeLeads,
    withoutFirstContact: sum.withoutFirstContact + person.withoutFirstContact,
    sales: sum.sales + person.sales,
  }), { activeLeads: 0, withoutFirstContact: 0, sales: 0 });
}

/** Nome do supervisor de um corretor (vínculo tenant_memberships.supervisor_id). */
export async function getSupervisorName(context: TenantContext, supervisorId: string | null) {
  if (!supervisorId) return null;
  const [row] = await getDatabase()
    .select({ name: schema.user.name, email: schema.user.email })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
    .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.userId, supervisorId)))
    .limit(1);
  return row ? row.name ?? row.email : null;
}

/** Supervisor: os corretores do time dele, os números somados e os feedbacks que ele registrou. */
export async function getSupervisorRoleProfile(context: TenantContext, supervisorId: string, now = new Date()) {
  const branch = viewerBranchScope(context);
  const team = await people(context, and(
    eq(schema.tenantMemberships.tenantId, context.tenantId),
    eq(schema.tenantMemberships.supervisorId, supervisorId),
    eq(schema.tenantMemberships.role, "broker"),
    branch ? eq(schema.tenantMemberships.branchId, branch) : undefined,
  ), now);
  const teamIds = team.map((person) => person.userId);
  const notes = await getDatabase()
    .select({
      id: schema.supervisorNotes.id,
      kind: schema.supervisorNotes.kind,
      body: schema.supervisorNotes.body,
      createdAt: schema.supervisorNotes.createdAt,
      followUpAt: schema.supervisorNotes.followUpAt,
      brokerId: schema.supervisorNotes.brokerId,
      brokerName: schema.user.name,
    })
    .from(schema.supervisorNotes)
    .innerJoin(schema.user, eq(schema.user.id, schema.supervisorNotes.brokerId))
    .where(and(
      eq(schema.supervisorNotes.tenantId, context.tenantId),
      eq(schema.supervisorNotes.supervisorId, supervisorId),
      // Gestor: só feedbacks sobre corretores da unidade dele.
      branch ? (teamIds.length ? inArray(schema.supervisorNotes.brokerId, teamIds) : sql`false`) : undefined,
    ))
    .orderBy(desc(schema.supervisorNotes.createdAt))
    .limit(50)
    .catch(() => []);
  return {
    team,
    totals: totals(team),
    activeCount: team.filter((person) => person.status === "active").length,
    notes: notes.map((note) => ({ ...note, brokerName: note.brokerName ?? "Corretor", createdAt: new Date(note.createdAt).toISOString(), followUpAt: note.followUpAt ? new Date(note.followUpAt).toISOString() : null })),
    salesWindowDays: SALES_WINDOW_DAYS,
  };
}

/** Gestor de unidade: as pessoas da unidade, os números dela e os plantões dos próximos 7 dias. */
export async function getManagerRoleProfile(context: TenantContext, branchId: string | null, now = new Date()) {
  if (!branchId || (context.role === "manager" && !isContextUnit(context, branchId))) return null;
  const db = getDatabase();
  const since = new Date(now.getTime() - SALES_WINDOW_DAYS * 86_400_000);
  const [team, [memberCount], [unitLeads], [unitSales], duties] = await Promise.all([
    people(context, and(
      eq(schema.tenantMemberships.tenantId, context.tenantId),
      eq(schema.tenantMemberships.branchId, branchId),
      inArray(schema.tenantMemberships.role, ["supervisor", "broker"]),
    ), now),
    db.select({ total: sql<number>`count(*)::int` }).from(schema.tenantMemberships)
      .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.branchId, branchId))),
    db.select({
      active: sql<number>`count(*) filter (where ${schema.leads.status} in (${sql.join(ACTIVE_LEAD_STATUSES.map((status) => sql`${status}`), sql`, `)}))::int`,
      unassigned: sql<number>`count(*) filter (where ${schema.leads.corretorId} is null and ${schema.leads.status} = 'new')::int`,
    }).from(schema.leads).where(and(eq(schema.leads.tenantId, context.tenantId), eq(schema.leads.branchId, branchId))),
    db.select({ total: sql<number>`count(*)::int` }).from(schema.sales)
      .innerJoin(schema.leads, eq(schema.leads.id, schema.sales.leadId))
      .where(and(eq(schema.sales.tenantId, context.tenantId), eq(schema.leads.branchId, branchId), eq(schema.sales.status, "active"), gte(schema.sales.saleDate, since))),
    getManagerUnitDuties({ ...context, role: "manager", branchId }, now).catch(() => null),
  ]);
  const supervisors = team.filter((person) => person.role === "supervisor");
  const brokers = team.filter((person) => person.role === "broker");
  return {
    team,
    counts: {
      people: Number(memberCount?.total ?? 0),
      supervisors: supervisors.length,
      brokers: brokers.length,
      availableBrokers: brokers.filter((person) => person.status === "active" && person.availability === "available").length,
      activeLeads: Number(unitLeads?.active ?? 0),
      waitingLeads: Number(unitLeads?.unassigned ?? 0),
      sales: Number(unitSales?.total ?? 0),
    },
    duties: duties ? duties.days.flatMap((day) => duties.occurrences.filter((occurrence) => occurrence.date === day)) : null,
    today: duties?.days[0] ?? null,
    salesWindowDays: SALES_WINDOW_DAYS,
  };
}

/** Acesso de qualquer pessoa: cargo personalizado (com permissões e telas por nome) e o último acesso. */
export async function getMemberAccess(context: TenantContext, userId: string) {
  const db = getDatabase();
  const [[membership], lastAccess] = await Promise.all([
    db.select({
      customRoleId: schema.tenantMemberships.customRoleId,
      customRoleName: schema.customRoles.name,
      customRoleScope: schema.customRoles.scope,
      customRoleStatus: schema.customRoles.status,
    })
      .from(schema.tenantMemberships)
      .leftJoin(schema.customRoles, and(eq(schema.customRoles.id, schema.tenantMemberships.customRoleId), isNull(schema.customRoles.archivedAt)))
      .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.userId, userId)))
      .limit(1),
    getLastAccessByUser([userId], "perfil").catch(() => null),
  ]);
  const keys = membership?.customRoleId && membership.customRoleName
    ? (await db.select({ key: schema.customRolePermissions.permissionKey }).from(schema.customRolePermissions).where(eq(schema.customRolePermissions.customRoleId, membership.customRoleId))).map((row) => row.key)
    : [];
  const capabilityKeys = keys.filter((key) => !isRoutePermission(key));
  const groups = new Map<string, string[]>();
  for (const key of capabilityKeys) {
    const definition = capabilityCatalog.find((item) => item.key === key);
    const category = definition?.category ?? "Outras";
    groups.set(category, [...(groups.get(category) ?? []), definition?.label ?? key]);
  }
  const screens = keys.filter(isRoutePermission).map((key) => {
    const routeKey = key.slice(key.indexOf(":") + 1);
    return routeCatalog.find((route) => route.key === routeKey)?.label ?? routeKey;
  });
  return {
    customRole: membership?.customRoleName ? {
      name: membership.customRoleName,
      scope: membership.customRoleScope ? roleScopeLabel(membership.customRoleScope) : null,
      status: membership.customRoleStatus ?? null,
    } : null,
    permissionGroups: [...groups.entries()].map(([category, labels]) => ({ category, labels })),
    permissionCount: capabilityKeys.length,
    catalogCount: capabilityCatalog.length,
    screens,
    lastAccessAt: lastAccess?.get(userId) ?? null,
  };
}

export type SupervisorRoleProfile = Awaited<ReturnType<typeof getSupervisorRoleProfile>>;
export type ManagerRoleProfile = NonNullable<Awaited<ReturnType<typeof getManagerRoleProfile>>>;
export type MemberAccess = Awaited<ReturnType<typeof getMemberAccess>>;

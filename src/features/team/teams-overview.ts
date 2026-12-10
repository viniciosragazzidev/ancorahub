import "server-only";

import { and, asc, count, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";

import { TEAM_LIST_SOURCE, teamListClientReplied } from "@/features/supervisor-workspace/lead-import/team-list-sql";
import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";
import { inContextUnit } from "@/shared/auth/unit-scope";

/**
 * Equipes (16/11/2026): cada supervisora ativa é uma equipe (corretores com `supervisorId` = ela). A direção vê
 * a lista das equipes em /equipe?visao=equipes e, dentro de cada uma, os corretores, os leads enviados pela
 * empresa e os leads da lista importada pela supervisora. É o único lugar da gestão com toda a lista importada,
 * inclusive quem ainda não respondeu.
 */

const OPEN_STATUSES = ["new", "distributed", "in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply"] as const;

export function canSeeTeams(context: TenantContext) {
  return context.role === "director" || (context.role === "manager" && Boolean(context.branchId));
}

/** Gestor só vê as equipes da unidade dele. */
const branchScope = (context: TenantContext) => (context.role === "manager" && context.branchId ? inContextUnit(schema.tenantMemberships.branchId, context) : undefined);

const notTeamList = sql`${schema.leads.sourceChannel} is distinct from ${TEAM_LIST_SOURCE}`;
const alive = and(isNull(schema.leads.deletedAt), isNull(schema.leads.archivedAt));
const importedBy = (supervisorIds: string[]) => and(
  eq(schema.leads.sourceChannel, TEAM_LIST_SOURCE),
  inArray(sql<string>`${schema.leads.sourceMetadata}->>'supervisorId'`, supervisorIds),
);

/** Nome e foto que a supervisora salvou no perfil da equipe; sem perfil, "Equipe <supervisora>". */
const teamJoin = and(eq(schema.supervisorTeams.supervisorId, schema.tenantMemberships.userId), eq(schema.supervisorTeams.tenantId, schema.tenantMemberships.tenantId));
const teamLabel = (teamName: string | null, supervisorName: string) => teamName?.trim() || `Equipe ${supervisorName}`;

export type TeamSummary = {
  supervisorId: string;
  teamName: string;
  teamImage: string | null;
  supervisorName: string;
  supervisorImage: string | null;
  branchName: string | null;
  brokers: number;
  companyOpen: number;
  listTotal: number;
  listPending: number;
  listReplied: number;
};

export async function listTeams(context: TenantContext): Promise<TeamSummary[]> {
  if (!canSeeTeams(context)) return [];
  const db = getDatabase();
  const supervisors = await db.select({
    id: schema.tenantMemberships.userId,
    name: schema.user.name,
    image: schema.user.image,
    branchName: schema.branches.name,
    teamName: schema.supervisorTeams.name,
    teamImage: schema.supervisorTeams.imageUrl,
  }).from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
    .leftJoin(schema.branches, eq(schema.branches.id, schema.tenantMemberships.branchId))
    .leftJoin(schema.supervisorTeams, teamJoin)
    .where(and(
      eq(schema.tenantMemberships.tenantId, context.tenantId),
      eq(schema.tenantMemberships.role, "supervisor"),
      eq(schema.tenantMemberships.status, "active"),
      branchScope(context),
    ))
    .orderBy(asc(schema.user.name));
  if (!supervisors.length) return [];
  const ids = supervisors.map((supervisor) => supervisor.id);

  const supervisorOfLead = sql<string>`${schema.leads.sourceMetadata}->>'supervisorId'`;
  const [brokerRows, companyRows, listRows] = await Promise.all([
    db.select({ supervisorId: schema.tenantMemberships.supervisorId, total: count() }).from(schema.tenantMemberships)
      .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.role, "broker"), eq(schema.tenantMemberships.status, "active"), inArray(schema.tenantMemberships.supervisorId, ids)))
      .groupBy(schema.tenantMemberships.supervisorId),
    db.select({ supervisorId: schema.tenantMemberships.supervisorId, total: count() }).from(schema.leads)
      .innerJoin(schema.tenantMemberships, and(eq(schema.tenantMemberships.userId, schema.leads.corretorId), eq(schema.tenantMemberships.tenantId, schema.leads.tenantId)))
      .where(and(eq(schema.leads.tenantId, context.tenantId), inArray(schema.tenantMemberships.supervisorId, ids), inArray(schema.leads.status, [...OPEN_STATUSES]), notTeamList, alive))
      .groupBy(schema.tenantMemberships.supervisorId),
    db.select({
      supervisorId: supervisorOfLead,
      total: count(),
      pending: sql<number>`count(*) filter (where ${schema.leads.corretorId} is null)`,
      replied: sql<number>`count(*) filter (where ${teamListClientReplied()})`,
    }).from(schema.leads)
      .where(and(eq(schema.leads.tenantId, context.tenantId), importedBy(ids), alive))
      .groupBy(supervisorOfLead),
  ]);
  const brokers = new Map(brokerRows.map((row) => [row.supervisorId, Number(row.total)]));
  const company = new Map(companyRows.map((row) => [row.supervisorId, Number(row.total)]));
  const lists = new Map(listRows.map((row) => [row.supervisorId, row]));
  return supervisors.map((supervisor) => {
    const list = lists.get(supervisor.id);
    return {
      supervisorId: supervisor.id,
      teamName: teamLabel(supervisor.teamName, supervisor.name),
      teamImage: supervisor.teamImage,
      supervisorName: supervisor.name,
      supervisorImage: supervisor.image,
      branchName: supervisor.branchName,
      brokers: brokers.get(supervisor.id) ?? 0,
      companyOpen: company.get(supervisor.id) ?? 0,
      listTotal: Number(list?.total ?? 0),
      listPending: Number(list?.pending ?? 0),
      listReplied: Number(list?.replied ?? 0),
    };
  });
}

export type TeamBroker = {
  id: string; name: string; email: string; availability: string; companyOpen: number; listOpen: number;
  /** WhatsApp no CRM (01/12/2026): conectado ou desde quando caiu (última mudança da conexão); null se nunca conectou. */
  whatsapp?: { connected: boolean; since: string | null };
  /** Temperatura dos leads da empresa em aberto com o corretor (01/12/2026). */
  temperature?: { hot: number; warm: number; cold: number };
  /** Convidado que ainda não concluiu o cadastro (10/12/2026): "pending" no prazo, "expired" com o convite vencido. */
  invite?: "pending" | "expired";
};
export type TeamLeadRow = { id: string; name: string; phone: string; status: string; brokerName: string | null; date: string; replied: boolean };
export type TeamDetail = {
  supervisor: { id: string; name: string; email: string; image: string | null; branchName: string | null; availability: string };
  team: { name: string; image: string | null; description: string };
  brokers: TeamBroker[];
  companyLeads: TeamLeadRow[];
  listLeads: TeamLeadRow[];
  totals: { company: number; list: number; listPending: number; listReplied: number };
};

export async function getTeamDetail(context: TenantContext, supervisorId: string): Promise<TeamDetail | null> {
  // Supervisor (1/12/2026): vê a própria equipe na versão completa (Minha equipe), nunca a de outro.
  const ownTeam = context.role === "supervisor" && Boolean(context.supervisorTeamScope) && supervisorId === context.userId;
  if (!canSeeTeams(context) && !ownTeam) return null;
  const db = getDatabase();
  const [supervisor] = await db.select({
    id: schema.tenantMemberships.userId,
    name: schema.user.name,
    email: schema.user.email,
    image: schema.user.image,
    branchName: schema.branches.name,
    availability: schema.tenantMemberships.availabilityStatus,
    teamName: schema.supervisorTeams.name,
    teamImage: schema.supervisorTeams.imageUrl,
    teamDescription: schema.supervisorTeams.description,
  }).from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
    .leftJoin(schema.branches, eq(schema.branches.id, schema.tenantMemberships.branchId))
    .leftJoin(schema.supervisorTeams, teamJoin)
    .where(and(
      eq(schema.tenantMemberships.tenantId, context.tenantId),
      eq(schema.tenantMemberships.userId, supervisorId),
      eq(schema.tenantMemberships.role, "supervisor"),
      branchScope(context),
    )).limit(1);
  if (!supervisor) return null;

  const members = await db.select({
    id: schema.tenantMemberships.userId,
    name: schema.user.name,
    email: schema.user.email,
    availability: schema.tenantMemberships.availabilityStatus,
  }).from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
    .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.supervisorId, supervisorId), eq(schema.tenantMemberships.role, "broker"), eq(schema.tenantMemberships.status, "active")))
    .orderBy(asc(schema.user.name));
  const brokerIds = members.map((member) => member.id);
  // Corretores convidados pela supervisão que ainda não concluíram o cadastro (10/12/2026). O convite guarda o
  // supervisor; a importação em lote guarda só o responsável no perfil, então vale um ou outro.
  const invited = await db.select({
    id: schema.brokerInvitations.id,
    name: schema.brokerProfiles.professionalName,
    email: sql<string | null>`coalesce(${schema.brokerInvitations.email}, ${schema.brokerProfiles.invitedEmail})`,
    expiresAt: schema.brokerInvitations.expiresAt,
  }).from(schema.brokerInvitations)
    .innerJoin(schema.brokerProfiles, eq(schema.brokerProfiles.id, schema.brokerInvitations.brokerProfileId))
    .where(and(
      eq(schema.brokerInvitations.tenantId, context.tenantId),
      eq(schema.brokerInvitations.status, "PENDING"),
      eq(schema.brokerInvitations.role, "broker"),
      or(eq(schema.brokerInvitations.supervisorId, supervisorId), eq(schema.brokerProfiles.managerId, supervisorId)),
    ))
    .orderBy(asc(schema.brokerProfiles.professionalName));
  const replied = teamListClientReplied();
  const ownList = and(eq(schema.leads.tenantId, context.tenantId), importedBy([supervisorId]), alive);

  const [perBroker, companyLeads, listLeads, [listTotals], [companyTotal], connections] = await Promise.all([
    brokerIds.length ? db.select({
      brokerId: schema.leads.corretorId,
      company: sql<number>`count(*) filter (where ${notTeamList})`,
      list: sql<number>`count(*) filter (where ${schema.leads.sourceChannel} = ${TEAM_LIST_SOURCE})`,
      hot: sql<number>`count(*) filter (where ${notTeamList} and ${schema.leads.qualificationStatus} = 'hot')`,
      warm: sql<number>`count(*) filter (where ${notTeamList} and ${schema.leads.qualificationStatus} = 'warm')`,
      cold: sql<number>`count(*) filter (where ${notTeamList} and ${schema.leads.qualificationStatus} = 'cold')`,
    }).from(schema.leads)
      .where(and(eq(schema.leads.tenantId, context.tenantId), inArray(schema.leads.corretorId, brokerIds), inArray(schema.leads.status, [...OPEN_STATUSES]), alive))
      .groupBy(schema.leads.corretorId) : Promise.resolve([]),
    brokerIds.length ? db.select({
      id: schema.leads.id, name: schema.leads.nome, phone: schema.leads.telefone, status: schema.leads.status,
      brokerName: schema.user.name, date: sql<Date>`coalesce(${schema.leads.assignedAt}, ${schema.leads.createdAt})`,
    }).from(schema.leads)
      .leftJoin(schema.user, eq(schema.user.id, schema.leads.corretorId))
      .where(and(eq(schema.leads.tenantId, context.tenantId), inArray(schema.leads.corretorId, brokerIds), notTeamList, alive))
      .orderBy(desc(sql`coalesce(${schema.leads.assignedAt}, ${schema.leads.createdAt})`))
      .limit(500) : Promise.resolve([]),
    db.select({
      id: schema.leads.id, name: schema.leads.nome, phone: schema.leads.telefone, status: schema.leads.status,
      brokerName: schema.user.name, date: schema.leads.createdAt, replied: sql<boolean>`${replied}`,
    }).from(schema.leads)
      .leftJoin(schema.user, eq(schema.user.id, schema.leads.corretorId))
      .where(ownList)
      .orderBy(desc(schema.leads.createdAt))
      .limit(2000),
    db.select({
      total: count(),
      pending: sql<number>`count(*) filter (where ${schema.leads.corretorId} is null)`,
      replied: sql<number>`count(*) filter (where ${replied})`,
    }).from(schema.leads).where(ownList),
    brokerIds.length ? db.select({ total: count() }).from(schema.leads)
      .where(and(eq(schema.leads.tenantId, context.tenantId), inArray(schema.leads.corretorId, brokerIds), notTeamList, alive)) : Promise.resolve([{ total: 0 }]),
    brokerIds.length ? db.select({ userId: schema.whatsappConnections.userId, status: schema.whatsappConnections.status, updatedAt: schema.whatsappConnections.updatedAt })
      .from(schema.whatsappConnections)
      .where(and(eq(schema.whatsappConnections.tenantId, context.tenantId), inArray(schema.whatsappConnections.userId, brokerIds))) : Promise.resolve([]),
  ]);
  const whatsappOf = (brokerId: string) => {
    const rows = connections.filter((row) => row.userId === brokerId);
    if (rows.some((row) => row.status === "ready")) return { connected: true, since: null };
    const last = rows.map((row) => row.updatedAt).filter((value): value is Date => Boolean(value)).sort((a, b) => b.getTime() - a.getTime())[0];
    return { connected: false, since: last ? last.toISOString() : null };
  };
  const counts = new Map(perBroker.map((row) => [row.brokerId, row]));
  const iso = (value: Date | string) => (value instanceof Date ? value.toISOString() : new Date(value).toISOString());
  return {
    supervisor: { id: supervisor.id, name: supervisor.name, email: supervisor.email, image: supervisor.image, branchName: supervisor.branchName, availability: supervisor.availability ?? "available" },
    team: { name: teamLabel(supervisor.teamName, supervisor.name), image: supervisor.teamImage, description: supervisor.teamDescription ?? "" },
    brokers: members.map((member): TeamBroker => ({
      ...member,
      availability: member.availability ?? "available",
      companyOpen: Number(counts.get(member.id)?.company ?? 0),
      listOpen: Number(counts.get(member.id)?.list ?? 0),
      whatsapp: whatsappOf(member.id),
      temperature: { hot: Number(counts.get(member.id)?.hot ?? 0), warm: Number(counts.get(member.id)?.warm ?? 0), cold: Number(counts.get(member.id)?.cold ?? 0) },
    })).concat(invited.map((row): TeamBroker => ({
      id: `convite:${row.id}`,
      name: row.name?.trim() || row.email || "Corretor convidado",
      email: row.email ?? "",
      availability: "offline",
      companyOpen: 0,
      listOpen: 0,
      invite: new Date(row.expiresAt).getTime() > Date.now() ? "pending" as const : "expired" as const,
    }))),
    companyLeads: companyLeads.map((lead) => ({ ...lead, date: iso(lead.date), replied: false })),
    listLeads: listLeads.map((lead) => ({ ...lead, date: iso(lead.date), replied: Boolean(lead.replied) })),
    totals: {
      company: Number(companyTotal?.total ?? 0),
      list: Number(listTotals?.total ?? 0),
      listPending: Number(listTotals?.pending ?? 0),
      listReplied: Number(listTotals?.replied ?? 0),
    },
  };
}

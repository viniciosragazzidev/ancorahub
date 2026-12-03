import "server-only";
import { isTeamListLead, teamListClientReplied } from "@/features/supervisor-workspace/lead-import/team-list-sql";

import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getSystemSetting } from "@/features/system-settings/queries";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import { buildMemberDutyDays, getMemberDutyDateWindow, type DutyLeadCount, type DutyOfferCount, type DutyPresenceCount } from "./member-duty-days";
import { addDays, zonedMidnight } from "@/features/lead-distribution/monthly-duty-plan";

import type { TenantRole } from "@/shared/db/schema";
import { inContextUnit } from "@/shared/auth/unit-scope";

const memberUserIdSchema = z.string().uuid();
/** Leads listed on the member profile (the counters above cover the whole portfolio). */
export const MEMBER_PROFILE_LEADS_LIMIT = 300;

type Viewer = { role: TenantRole; branchId: string | null; userId?: string; supervisorTeamScope?: boolean };

type LeadOfferStatusGroup = {
  status: string;
  total: number;
  overdue?: boolean;
};

export function summarizeLeadOfferPerformance(rows: LeadOfferStatusGroup[]) {
  const summary = {
    total: 0,
    accepted: 0,
    notAccepted: 0,
    declined: 0,
    expired: 0,
    pending: 0,
  };

  for (const row of rows) {
    const total = Number(row.total) || 0;
    if (row.status === "CANCELLED" || row.status === "LOST") continue;

    summary.total += total;
    if (row.status === "ACCEPTED") summary.accepted += total;
    else if (row.status === "DECLINED") {
      summary.declined += total;
      summary.notAccepted += total;
    } else if (row.status === "EXPIRED" || row.overdue) {
      summary.expired += total;
      summary.notAccepted += total;
    } else if (["PENDING", "SENT", "DELIVERED", "READ"].includes(row.status)) {
      summary.pending += total;
    }
  }

  return summary;
}

/** Managers use unit scope; supervisors use their team membership even across units. */
export function canViewTeamMemberProfile(viewer: Viewer, memberBranchId: string | null, memberSupervisorId?: string | null) {
  if (viewer.role === "director") return true;
  if (viewer.role === "manager") return viewer.branchId !== null && viewer.branchId === memberBranchId;
  return viewer.role === "supervisor"
    && viewer.supervisorTeamScope === true
    && Boolean(viewer.userId)
    && memberSupervisorId === viewer.userId;
}

export async function isTeamMemberProfileEnabled() {
  return (await getSystemSetting("feature_team_member_profile_enabled")) !== "false";
}

export async function getTeamMemberProfile(memberUserId: string) {
  const parsedUserId = memberUserIdSchema.safeParse(memberUserId);
  if (!parsedUserId.success) return null;

  const context = await getRequiredTenantContext();
  if (context.role !== "director" && context.role !== "manager" && context.role !== "supervisor") return null;
  if (!(await isTeamMemberProfileEnabled())) return null;

  const db = getDatabase();
  const managerScope = context.role === "manager"
    ? context.branchId ? inContextUnit(schema.tenantMemberships.branchId, context) : sql`false`
    : undefined;
  const brokerLeadUnitScope = context.role === "manager"
    ? context.branchId ? inContextUnit(schema.leads.branchId, context) : sql`false`
    : undefined;
  const [member] = await db.select({
    userId: schema.user.id,
    name: schema.user.name,
    email: schema.user.email,
    image: schema.user.image,
    userStatus: schema.user.status,
    role: schema.tenantMemberships.role,
    jobTitle: schema.tenantMemberships.jobTitle,
    availabilityStatus: schema.tenantMemberships.availabilityStatus,
    membershipStatus: schema.tenantMemberships.status,
    branchId: schema.tenantMemberships.branchId,
    supervisorId: schema.tenantMemberships.supervisorId,
    branchName: schema.branches.name,
    customRoleName: schema.customRoles.name,
    joinedAt: schema.tenantMemberships.createdAt,
    brokerCode: schema.brokerProfiles.internalCode,
    brokerPhone: schema.brokerProfiles.phone,
    brokerCpf: schema.brokerProfiles.cpf,
    brokerLifecycleStatus: schema.brokerProfiles.lifecycleStatus,
    activatedAt: schema.brokerProfiles.activatedAt,
  })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
    .leftJoin(schema.branches, eq(schema.tenantMemberships.branchId, schema.branches.id))
    .leftJoin(schema.customRoles, eq(schema.tenantMemberships.customRoleId, schema.customRoles.id))
    .leftJoin(schema.brokerProfiles, and(eq(schema.brokerProfiles.userId, schema.user.id), eq(schema.brokerProfiles.tenantId, context.tenantId)))
    .where(and(
      eq(schema.tenantMemberships.tenantId, context.tenantId),
      eq(schema.user.id, parsedUserId.data),
      managerScope,
      // Supervisor: only a broker of their team.
      context.role === "supervisor" ? (context.supervisorTeamScope ? eq(schema.tenantMemberships.supervisorId, context.userId) : sql`false`) : undefined,
    ))
    .limit(1);
  if (!member || !canViewTeamMemberProfile(context, member.branchId, member.supervisorId)) return null;

  const leadScope = and(
    eq(schema.leads.tenantId, context.tenantId),
    eq(schema.leads.corretorId, member.userId),
    brokerLeadUnitScope,
  );
  const salesScope = and(
    eq(schema.sales.tenantId, context.tenantId),
    eq(schema.sales.brokerId, member.userId),
    brokerLeadUnitScope,
  );
  const taskScope = and(
    eq(schema.leadTasks.tenantId, context.tenantId),
    eq(schema.leadTasks.assignedTo, member.userId),
    brokerLeadUnitScope,
  );
  const quoteScope = and(
    eq(schema.quotes.tenantId, context.tenantId),
    eq(schema.quotes.createdBy, member.userId),
    brokerLeadUnitScope,
  );
  const interactionScope = and(
    eq(schema.leads.tenantId, context.tenantId),
    eq(schema.leadInteractions.userId, member.userId),
    brokerLeadUnitScope,
  );
  const redistributionScope = and(
    eq(schema.leadDistributionEvents.tenantId, context.tenantId),
    eq(schema.leadDistributionEvents.previousOwnerId, member.userId),
    or(ne(schema.leadDistributionEvents.newOwnerId, member.userId), isNull(schema.leadDistributionEvents.newOwnerId)),
    brokerLeadUnitScope,
  );
  const offerScope = and(
    eq(schema.leadOffers.tenantId, context.tenantId),
    eq(schema.leadOffers.brokerId, member.userId),
    isNotNull(schema.leadOffers.outboundMessageId),
    inArray(schema.whatsappOutboundMessages.status, ["sent", "delivered", "read"]),
    brokerLeadUnitScope,
  );

  const dutyDateWindow = getMemberDutyDateWindow(new Date());
  const dutyFromAt = zonedMidnight(dutyDateWindow.fromDateKey, "America/Sao_Paulo");
  const dutyThroughAt = zonedMidnight(addDays(dutyDateWindow.throughDateKey, 1), "America/Sao_Paulo");
  const [leadMetrics, salesMetrics, taskMetrics, quoteMetrics, interactionMetrics, redistributionMetrics, offerStatusMetrics, recentLeads, recentRedistributions, dutyRosterRows] = await Promise.all([
    db.select({
      total: sql<number>`count(*)::int`,
      active: sql<number>`count(*) filter (where ${schema.leads.status} in ('distributed', 'in_contact', 'contacted', 'quote_sent', 'negotiation', 'documentation_pending', 'under_analysis', 'awaiting_reply'))::int`,
      // Qualificados (1/12/2026): lead da empresa qualificado; lead das listas só depois que o cliente respondeu (a
      // importação já grava todo contato como "qualified", e isso inflava a conta).
      qualified: sql<number>`count(*) filter (where ${schema.leads.qualificationStatus} in ('qualified', 'hot', 'warm') and (not ${isTeamListLead()} or ${teamListClientReplied()}))::int`,
      hot: sql<number>`count(*) filter (where ${schema.leads.qualificationStatus} = 'hot')::int`,
      warm: sql<number>`count(*) filter (where ${schema.leads.qualificationStatus} = 'warm')::int`,
      cold: sql<number>`count(*) filter (where ${schema.leads.qualificationStatus} = 'cold')::int`,
      unknown: sql<number>`count(*) filter (where ${schema.leads.qualificationStatus} is null or ${schema.leads.qualificationStatus} not in ('hot', 'warm', 'cold'))::int`,
      lost: sql<number>`count(*) filter (where ${schema.leads.status} = 'lost')::int`,
      withoutFirstContact: sql<number>`count(*) filter (where ${schema.leads.firstContactAt} is null and ${schema.leads.status} not in ('lost', 'converted'))::int`,
      converted: sql<number>`count(*) filter (where ${schema.leads.status} = 'converted')::int`,
    }).from(schema.leads).where(leadScope),
    db.select({
      total: sql<number>`count(*)::int`,
      active: sql<number>`count(*) filter (where ${schema.sales.status} = 'active')::int`,
      cancelled: sql<number>`count(*) filter (where ${schema.sales.status} <> 'active')::int`,
      volume: sql<string>`coalesce(sum(${schema.sales.saleValue}), 0)::text`,
    }).from(schema.sales).innerJoin(schema.leads, eq(schema.sales.leadId, schema.leads.id)).where(salesScope),
    db.select({
      total: sql<number>`count(*)::int`,
      completed: sql<number>`count(*) filter (where ${schema.leadTasks.completedAt} is not null)::int`,
      overdue: sql<number>`count(*) filter (where ${schema.leadTasks.completedAt} is null and ${schema.leadTasks.dueAt} < now())::int`,
      open: sql<number>`count(*) filter (where ${schema.leadTasks.completedAt} is null)::int`,
    }).from(schema.leadTasks).innerJoin(schema.leads, eq(schema.leadTasks.leadId, schema.leads.id)).where(taskScope),
    db.select({
      total: sql<number>`count(*)::int`,
      sent: sql<number>`count(*) filter (where ${schema.quotes.status} in ('shared', 'sent', 'accepted'))::int`,
      accepted: sql<number>`count(*) filter (where ${schema.quotes.status} = 'accepted')::int`,
    }).from(schema.quotes).innerJoin(schema.leads, eq(schema.quotes.leadId, schema.leads.id)).where(quoteScope),
    db.select({ total: sql<number>`count(*)::int` }).from(schema.leadInteractions).innerJoin(schema.leads, eq(schema.leadInteractions.leadId, schema.leads.id)).where(interactionScope),
    db.select({
      total: sql<number>`count(*)::int`,
      withoutFirstContact: sql<number>`count(*) filter (where ${schema.leads.firstContactAt} is null)::int`,
    }).from(schema.leadDistributionEvents).innerJoin(schema.leads, eq(schema.leadDistributionEvents.leadId, schema.leads.id)).where(redistributionScope),
    db.select({
      status: schema.leadOffers.status,
      overdue: sql<boolean>`${schema.leadOffers.expiresAt} <= now()`,
      total: sql<number>`count(*)::int`,
    }).from(schema.leadOffers)
      .innerJoin(schema.leads, eq(schema.leadOffers.leadId, schema.leads.id))
      .innerJoin(schema.whatsappOutboundMessages, and(
        eq(schema.leadOffers.outboundMessageId, schema.whatsappOutboundMessages.id),
        eq(schema.whatsappOutboundMessages.tenantId, context.tenantId),
      ))
      .where(offerScope)
      .groupBy(schema.leadOffers.status, sql`${schema.leadOffers.expiresAt} <= now()`),
    db.select({ id: schema.leads.id, name: schema.leads.nome, phone: schema.leads.telefone, status: schema.leads.status, assignedAt: schema.leads.assignedAt, firstContactAt: schema.leads.firstContactAt, createdAt: schema.leads.createdAt, temperature: schema.leads.qualificationStatus, queueName: schema.leadQueues.name, sourceChannel: schema.leads.sourceChannel })
      // The whole portfolio, newest handed-out first (it used to stop at the 6 last updated).
      .from(schema.leads).leftJoin(schema.leadQueues, and(eq(schema.leadQueues.id, schema.leads.queueId), eq(schema.leadQueues.tenantId, context.tenantId))).where(leadScope).orderBy(sql`${schema.leads.assignedAt} desc nulls last`, desc(schema.leads.createdAt)).limit(MEMBER_PROFILE_LEADS_LIMIT),
    db.select({ id: schema.leadDistributionEvents.id, leadName: schema.leads.nome, action: schema.leadDistributionEvents.action, reason: schema.leadDistributionEvents.reason, createdAt: schema.leadDistributionEvents.createdAt })
      .from(schema.leadDistributionEvents).innerJoin(schema.leads, eq(schema.leadDistributionEvents.leadId, schema.leads.id)).where(redistributionScope).orderBy(desc(schema.leadDistributionEvents.createdAt)).limit(6),
    member.role === "broker" ? db.select({
      assignmentId: schema.dutyRosterAssignments.id,
      assignmentStatus: schema.dutyRosterAssignments.status,
      assignmentDayOfWeek: schema.dutyRosterAssignments.dayOfWeek,
      assignmentStartsAt: schema.dutyRosterAssignments.startsAt,
      assignmentEndsAt: schema.dutyRosterAssignments.endsAt,
      assignmentValidFrom: schema.dutyRosterAssignments.validFrom,
      assignmentValidUntil: schema.dutyRosterAssignments.validUntil,
      dutyDate: schema.dutyRosterAssignments.dutyDate,
      scheduleId: schema.unitDutySchedules.id,
      scheduleName: schema.unitDutySchedules.name,
      scheduleDayOfWeek: schema.unitDutySchedules.dayOfWeek,
      scheduleStartsAt: schema.unitDutySchedules.startsAt,
      scheduleTimezone: schema.unitDutySchedules.timezone,
      scheduleValidFrom: schema.unitDutySchedules.validFrom,
      scheduleValidUntil: schema.unitDutySchedules.validUntil,
      scheduleStatus: schema.unitDutySchedules.status,
      // The broker's own mode in the plantão: the per-assignment override wins (same rule as effectiveAttendanceMode).
      attendanceMode: sql<string>`coalesce(${schema.dutyRosterAssignments.attendanceMode}, ${schema.unitDutySchedules.attendanceMode})`,
      typeName: schema.dutyScheduleTypes.name,
      typeHue: schema.dutyScheduleTypes.colorHue,
    }).from(schema.dutyRosterAssignments)
      .innerJoin(schema.unitDutySchedules, and(eq(schema.unitDutySchedules.id, schema.dutyRosterAssignments.scheduleId), eq(schema.unitDutySchedules.tenantId, context.tenantId)))
      .leftJoin(schema.dutyScheduleTypes, and(eq(schema.dutyScheduleTypes.id, schema.unitDutySchedules.typeId), eq(schema.dutyScheduleTypes.tenantId, context.tenantId)))
      .where(and(eq(schema.dutyRosterAssignments.tenantId, context.tenantId), eq(schema.dutyRosterAssignments.brokerId, member.userId), eq(schema.dutyRosterAssignments.status, "active"), ne(schema.unitDutySchedules.status, "archived"), context.role === "manager" ? context.branchId ? inContextUnit(schema.unitDutySchedules.branchId, context) : sql`false` : undefined, or(isNull(schema.dutyRosterAssignments.dutyDate), and(gte(schema.dutyRosterAssignments.dutyDate, dutyDateWindow.fromDateKey), lte(schema.dutyRosterAssignments.dutyDate, dutyDateWindow.throughDateKey))))) : Promise.resolve([]),
  ]);

  let dutyDays: ReturnType<typeof buildMemberDutyDays> = [];
  if (member.role === "broker" && dutyRosterRows.length) {
    const scheduleIds = [...new Set(dutyRosterRows.map((row) => row.scheduleId))];
    const dutyDateKeys: string[] = [];
    for (let date = dutyDateWindow.fromDateKey; date <= dutyDateWindow.throughDateKey; date = addDays(date, 1)) dutyDateKeys.push(date);
    const assignedDate = sql<string>`to_char(${schema.leads.assignedAt} at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')`;
    const offeredDate = sql<string>`to_char(${schema.leadOffers.offeredAt} at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')`;
    let leadDutyCounts: DutyLeadCount[] = [];
    let offerDutyCounts: DutyOfferCount[] = [];
    let presenceCounts: DutyPresenceCount[] = [];
    if (scheduleIds.length) {
      [leadDutyCounts, offerDutyCounts, presenceCounts] = await Promise.all([
        db.select({ scheduleId: schema.leads.dutyScheduleId, date: assignedDate, total: sql<number>`count(*)::int` }).from(schema.leads)
          .where(and(eq(schema.leads.tenantId, context.tenantId), eq(schema.leads.corretorId, member.userId), gte(schema.leads.assignedAt, dutyFromAt), lt(schema.leads.assignedAt, dutyThroughAt), or(inArray(schema.leads.dutyScheduleId, scheduleIds), isNull(schema.leads.dutyScheduleId)), brokerLeadUnitScope))
          .groupBy(schema.leads.dutyScheduleId, assignedDate),
        db.select({ scheduleId: schema.leadOffers.dutyScheduleId, date: offeredDate, sent: sql<number>`count(*)::int`, accepted: sql<number>`count(*) filter (where ${schema.leadOffers.status} = 'ACCEPTED')::int` })
          .from(schema.leadOffers).innerJoin(schema.leads, and(eq(schema.leads.id, schema.leadOffers.leadId), eq(schema.leads.tenantId, context.tenantId)))
          .where(and(eq(schema.leadOffers.tenantId, context.tenantId), eq(schema.leadOffers.brokerId, member.userId), inArray(schema.leadOffers.dutyScheduleId, scheduleIds), ne(schema.leadOffers.status, "CANCELLED"), gte(schema.leadOffers.offeredAt, dutyFromAt), lt(schema.leadOffers.offeredAt, dutyThroughAt), brokerLeadUnitScope))
          .groupBy(schema.leadOffers.dutyScheduleId, offeredDate),
        db.select({ scheduleId: schema.dutyPresenceConfirmations.scheduleId, date: sql<string>`${schema.dutyPresenceConfirmations.dutyDate}::text`, status: schema.dutyPresenceConfirmations.status, total: sql<number>`count(*)::int` })
          .from(schema.dutyPresenceConfirmations)
          .where(and(eq(schema.dutyPresenceConfirmations.tenantId, context.tenantId), eq(schema.dutyPresenceConfirmations.brokerId, member.userId), inArray(schema.dutyPresenceConfirmations.scheduleId, scheduleIds), inArray(schema.dutyPresenceConfirmations.dutyDate, dutyDateKeys)))
          .groupBy(schema.dutyPresenceConfirmations.scheduleId, schema.dutyPresenceConfirmations.dutyDate, schema.dutyPresenceConfirmations.status),
      ]);
    }
    dutyDays = buildMemberDutyDays({ ...dutyDateWindow, rosterRows: dutyRosterRows, leadCounts: leadDutyCounts, offerCounts: offerDutyCounts, presenceCounts });
  }

  await db.insert(schema.auditLogs).values({
    id: randomUUID(), userId: context.userId, entidade: "team_member_profile", entidadeId: member.userId, acao: "team_member_profile.viewed",
  });

  if (member.jobTitle !== "broker") {
    member.brokerCode = null;
  }
  const offerPerformance = summarizeLeadOfferPerformance(offerStatusMetrics);
  const normalizedRecentLeads = recentLeads.map((lead) => ({
    ...lead,
    temperature: lead.temperature === "hot" || lead.temperature === "warm" || lead.temperature === "cold" ? lead.temperature : null,
  }));

  return {
    member,
    metrics: {
      leads: leadMetrics[0] ?? { total: 0, active: 0, qualified: 0, lost: 0, withoutFirstContact: 0, converted: 0 },
      temperature: { hot: leadMetrics[0]?.hot ?? 0, warm: leadMetrics[0]?.warm ?? 0, cold: leadMetrics[0]?.cold ?? 0, unknown: leadMetrics[0]?.unknown ?? 0 },
      sales: salesMetrics[0] ?? { total: 0, active: 0, cancelled: 0, volume: "0" },
      tasks: taskMetrics[0] ?? { total: 0, completed: 0, overdue: 0, open: 0 },
      quotes: quoteMetrics[0] ?? { total: 0, sent: 0, accepted: 0 },
      interactions: interactionMetrics[0]?.total ?? 0,
      offers: offerPerformance,
      redistributions: redistributionMetrics[0]?.total ?? 0,
      redistributionsWithoutFirstContact: redistributionMetrics[0]?.withoutFirstContact ?? 0,
    },
    recentLeads: normalizedRecentLeads,
    recentRedistributions,
    dutyDays,
  };
}

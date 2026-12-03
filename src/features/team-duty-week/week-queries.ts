import "server-only";

import { and, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";

import { getDatabase, schema } from "@/shared/db";

import { buildTeamDutyWeek, teamDutyWeekDays, type PendingInviteRow, type PresenceRow, type SwapRow, type TeamDutyWeek } from "./week-domain";
import { inContextUnit } from "@/shared/auth/unit-scope";

/**
 * Equipe do supervisor, com a mesma regra do painel dele (supervisor-workspace/queries.ts): corretores ativos ligados a
 * ele e, se ele tem unidade, só os dessa unidade (vínculo antigo nunca aumenta a equipe).
 */
export async function getSupervisorTeamBrokerIds(context: { tenantId: string; userId: string; branchId: string | null }) {
  const memberships = schema.tenantMemberships;
  const rows = await getDatabase()
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(
      eq(memberships.tenantId, context.tenantId),
      eq(memberships.supervisorId, context.userId),
      eq(memberships.status, "active"),
      eq(memberships.role, "broker"),
      context.branchId ? inContextUnit(memberships.branchId, context) : undefined,
    ));
  return rows.map((row) => row.userId);
}

/** Força de cada situação quando o mesmo corretor tem mais de um turno no mesmo plantão e dia. */
const PRESENCE_RANK: Record<string, number> = { absent: 4, confirmed: 3, pending: 2, expired: 1 };

/**
 * A semana de plantões dos corretores dados (equipe do supervisor ou unidade do gestor). Nunca traz nome nem
 * situação de quem está fora da lista. Convites pendentes só com `inviteBranchId` (o gestor vê os da unidade dele).
 */
export async function getTeamDutyWeek(input: {
  tenantId: string;
  brokerIds: readonly string[];
  requestedWeek?: string | null;
  now?: Date;
  inviteBranchId?: string | null;
}): Promise<TeamDutyWeek> {
  const week = teamDutyWeekDays(input.requestedWeek, input.now ?? new Date());
  const brokerIds = [...new Set(input.brokerIds)];
  if (!brokerIds.length) return buildTeamDutyWeek({ rows: [], brokerIds, week, presence: [], swaps: [], invites: [] });
  const first = week.days[0]!;
  const last = week.days[week.days.length - 1]!;
  const db = getDatabase();

  const rows = await db
    .select({
      assignmentId: schema.dutyRosterAssignments.id,
      scheduleId: schema.unitDutySchedules.id,
      scheduleName: schema.unitDutySchedules.name,
      scheduleValidFrom: schema.unitDutySchedules.validFrom,
      scheduleValidUntil: schema.unitDutySchedules.validUntil,
      brokerId: schema.dutyRosterAssignments.brokerId,
      brokerName: schema.user.name,
      dutyDate: sql<string | null>`${schema.dutyRosterAssignments.dutyDate}::text`,
      dayOfWeek: schema.dutyRosterAssignments.dayOfWeek,
      startsAt: schema.dutyRosterAssignments.startsAt,
      endsAt: schema.dutyRosterAssignments.endsAt,
      validFrom: schema.dutyRosterAssignments.validFrom,
      validUntil: schema.dutyRosterAssignments.validUntil,
      pausedAt: schema.dutyRosterAssignments.pausedAt,
    })
    .from(schema.dutyRosterAssignments)
    .innerJoin(schema.unitDutySchedules, and(
      eq(schema.unitDutySchedules.id, schema.dutyRosterAssignments.scheduleId),
      eq(schema.unitDutySchedules.tenantId, schema.dutyRosterAssignments.tenantId),
    ))
    .innerJoin(schema.user, eq(schema.user.id, schema.dutyRosterAssignments.brokerId))
    .where(and(
      eq(schema.dutyRosterAssignments.tenantId, input.tenantId),
      eq(schema.dutyRosterAssignments.status, "active"),
      eq(schema.unitDutySchedules.status, "active"),
      inArray(schema.dutyRosterAssignments.brokerId, brokerIds),
      or(
        isNull(schema.dutyRosterAssignments.dutyDate),
        and(gte(schema.dutyRosterAssignments.dutyDate, first), lte(schema.dutyRosterAssignments.dutyDate, last)),
      ),
    ));

  const assignmentIds = [...new Set(rows.map((row) => row.assignmentId))];
  const scheduleIds = [...new Set(rows.map((row) => row.scheduleId))];

  const [presenceRows, swapRows, inviteRows] = await Promise.all([
    assignmentIds.length
      ? db.select({
        assignmentId: schema.dutyPresenceConfirmations.assignmentId,
        dutyDate: sql<string>`${schema.dutyPresenceConfirmations.dutyDate}::text`,
        status: schema.dutyPresenceConfirmations.status,
        confirmedAt: schema.dutyPresenceConfirmations.confirmedAt,
        confirmedBy: schema.dutyPresenceConfirmations.confirmedBy,
        brokerId: schema.dutyPresenceConfirmations.brokerId,
        photoStorageKey: schema.dutyPresenceConfirmations.photoStorageKey,
        notificationStatus: schema.dutyPresenceConfirmations.notificationStatus,
      })
        .from(schema.dutyPresenceConfirmations)
        .where(and(
          eq(schema.dutyPresenceConfirmations.tenantId, input.tenantId),
          inArray(schema.dutyPresenceConfirmations.assignmentId, assignmentIds),
          gte(schema.dutyPresenceConfirmations.dutyDate, first),
          lte(schema.dutyPresenceConfirmations.dutyDate, last),
        ))
      : Promise.resolve([]),
    assignmentIds.length
      ? db.select({
        assignmentAId: schema.dutyRosterSwaps.assignmentAId,
        assignmentBId: schema.dutyRosterSwaps.assignmentBId,
        brokerAId: schema.dutyRosterSwaps.brokerAId,
        brokerBId: schema.dutyRosterSwaps.brokerBId,
        dutyDateA: sql<string>`${schema.dutyRosterSwaps.dutyDateA}::text`,
        dutyDateB: sql<string>`${schema.dutyRosterSwaps.dutyDateB}::text`,
      })
        .from(schema.dutyRosterSwaps)
        .where(and(
          eq(schema.dutyRosterSwaps.tenantId, input.tenantId),
          or(inArray(schema.dutyRosterSwaps.assignmentAId, assignmentIds), inArray(schema.dutyRosterSwaps.assignmentBId, assignmentIds)),
        ))
      : Promise.resolve([]),
    input.inviteBranchId && scheduleIds.length
      ? db.select({ scheduleId: schema.dutyRosterPending.scheduleId, name: schema.brokerProfiles.professionalName, invitedAt: schema.brokerProfiles.invitedAt })
        .from(schema.dutyRosterPending)
        .innerJoin(schema.brokerProfiles, eq(schema.brokerProfiles.id, schema.dutyRosterPending.brokerProfileId))
        .where(and(
          eq(schema.dutyRosterPending.tenantId, input.tenantId),
          inArray(schema.dutyRosterPending.scheduleId, scheduleIds),
          eq(schema.brokerProfiles.branchId, input.inviteBranchId),
          isNull(schema.brokerProfiles.userId),
        ))
      : Promise.resolve([]),
  ]);

  // Uma situação por corretor, plantão e dia: a mais forte entre os turnos.
  const best = new Map<string, PresenceRow>();
  for (const row of presenceRows) {
    const key = `${row.assignmentId}|${row.dutyDate}`;
    const current = best.get(key);
    if (current && (PRESENCE_RANK[current.status] ?? 0) >= (PRESENCE_RANK[row.status] ?? 0)) continue;
    best.set(key, { assignmentId: row.assignmentId, dutyDate: row.dutyDate, status: row.status, confirmedAt: row.confirmedAt, confirmedBy: row.confirmedBy, brokerId: row.brokerId, photo: Boolean(row.photoStorageKey), notificationStatus: row.notificationStatus });
  }

  // Nome de quem trocou: só o primeiro nome aparece, e só de quem está na troca com um corretor da lista.
  const swapPeople = [...new Set(swapRows.flatMap((row) => [row.brokerAId, row.brokerBId]))];
  const names = swapPeople.length
    ? new Map((await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(and(inArray(schema.user.id, swapPeople), isNotNull(schema.user.name)))).map((row) => [row.id, row.name]))
    : new Map<string, string>();
  const swaps: SwapRow[] = swapRows.map((row) => ({
    assignmentAId: row.assignmentAId,
    assignmentBId: row.assignmentBId,
    brokerAName: names.get(row.brokerAId) ?? "outro corretor",
    brokerBName: names.get(row.brokerBId) ?? "outro corretor",
    dutyDateA: row.dutyDateA,
    dutyDateB: row.dutyDateB,
  }));
  const invites: PendingInviteRow[] = inviteRows.map((row) => ({ scheduleId: row.scheduleId, name: row.name, invitedAt: row.invitedAt }));

  return buildTeamDutyWeek({ rows, brokerIds, week, presence: [...best.values()], swaps, invites });
}

import "server-only";

import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { TenantContext } from "@/shared/auth/types";
import { AuthorizationError } from "@/shared/auth/errors";
import { getDatabase, schema } from "@/shared/db";
import { getFeatureFlag, FEATURE_FLAGS } from "@/features/system-settings/queries";
import { selectEffectiveDutyAssignments } from "./dated-duty-roster";
import { loadDutyPhotoRules } from "./duty-photo-setting";
import { exclusiveScheduleIdsForManager } from "./manager-unit-scope-server";
import { getSystemSetting } from "@/features/system-settings/queries";
import { dutyLeadsCutSettingKey, dutyLeadsSinceStart, parseDutyLeadsCut, effectiveAttendanceMode, getDutyOccurrenceLeadWindow, getDutyWindowOnDate, getRelevantDutyWindow, SELF_CONFIRM_OPENS_MINUTES, presenceOccurrenceKey, resolveDutyLeadWindowBounds, type DutyLeadsSinceOption } from "./duty-presence-domain";
import { getSaoPauloDateKey } from "./dated-duty-roster";
import { firstValidShift } from "./monthly-duty-plan";
import { normalizeOfferPacing } from "./offer-pacing";
import { assignmentShift } from "./duty-shifts";
import { classifyBrokerLiveOfferStatus, combineLiveStatusAcrossQueues } from "./duty-roster-live-status";
import { countBrokerLeadsByShift, isManagementInvestigation } from "./duty-leads-shift-groups";
import { inferLegacyLeadDutyScheduleId, selectLeadsForDutySchedule } from "./shared-duty-roster";
import { readColdAgeRelease } from "./cold-age-release";
import { coldReleaseCutoff, todayKeyInSaoPaulo } from "./cold-age-release-rules";
import { effectiveSwapDate } from "./duty-swap";
import { dutyStartIntervalReleaseAt, resolveDutyStartInterval } from "./duty-start-interval";
import { isDutyStartOfferIntervalEnabled, loadDutyStartIntervalAnchors } from "./duty-start-interval-server";

// Upper bound on how far back a lead can show even when the schedule has no
// completed occurrence yet (brand-new schedule) — keeps the query sane.
export const DUTY_PROFILE_LEADS_LIMIT = 200;

export type DutyScheduleProfile = Awaited<ReturnType<typeof getDutyScheduleProfile>>;

/**
 * Full picture of one plantão occurrence-family: the schedule itself, who is
 * scheduled on it right now, which queues route leads into it (legacy single
 * link, current plural link, or the schedule's own legacy queueId — a plantão
 * can be wired to a queue through any of the three), and the leads that
 * actually landed with one of its rostered brokers recently.
 */
export async function getDutyScheduleProfile(context: TenantContext, scheduleId: string, options: { leadsSince?: DutyLeadsSinceOption; /** "Personalizado": início escolhido à mão (vence a opção). */ leadsSinceAt?: Date | null; branchScopeId?: string | null } = {}) {
  const db = getDatabase();

  const [schedule] = await db
    .select({
      id: schema.unitDutySchedules.id,
      tenantId: schema.unitDutySchedules.tenantId,
      branchId: schema.unitDutySchedules.branchId,
      branchName: schema.branches.name,
      legacyQueueId: schema.unitDutySchedules.queueId,
      legacyQueueName: schema.leadQueues.name,
      name: schema.unitDutySchedules.name,
      dayOfWeek: schema.unitDutySchedules.dayOfWeek,
      startsAt: schema.unitDutySchedules.startsAt,
      endsAt: schema.unitDutySchedules.endsAt,
      priority: schema.unitDutySchedules.priority,
      minimumBrokers: schema.unitDutySchedules.minimumBrokers,
      maxLeadsPerBroker: schema.unitDutySchedules.maxLeadsPerBroker,
      shiftSplitAt: schema.unitDutySchedules.shiftSplitAt,
      attendanceMode: schema.unitDutySchedules.attendanceMode,
      status: schema.unitDutySchedules.status,
      timezone: schema.unitDutySchedules.timezone,
      validFrom: schema.unitDutySchedules.validFrom,
      validUntil: schema.unitDutySchedules.validUntil,
      // Página do plantão no Lite (27/11/2026): o selo do tipo com o ponto na cor dele.
      typeName: schema.dutyScheduleTypes.name,
      typeHue: schema.dutyScheduleTypes.colorHue,
    })
    .from(schema.unitDutySchedules)
    .leftJoin(schema.branches, eq(schema.unitDutySchedules.branchId, schema.branches.id))
    .leftJoin(schema.leadQueues, eq(schema.unitDutySchedules.queueId, schema.leadQueues.id))
    .leftJoin(schema.dutyScheduleTypes, eq(schema.unitDutySchedules.typeId, schema.dutyScheduleTypes.id))
    .where(and(eq(schema.unitDutySchedules.id, scheduleId), eq(schema.unitDutySchedules.tenantId, context.tenantId)))
    .limit(1);
  if (!schedule) throw new Error("Plantão não encontrado.");
  // Gestor (05/11): só plantão exclusivo da unidade dele (nem da empresa toda, nem com outra unidade).
  if (context.role === "manager" && !(await exclusiveScheduleIdsForManager(db, context, [schedule.id])).has(schedule.id)) {
    throw new AuthorizationError("Este plantão está fora da sua unidade.");
  }

  // Weekly rows plus published monthly rows (duty_date); the occurrence below picks which apply.
  const rosterRows = await db
    .select({
      id: schema.dutyRosterAssignments.id,
      dutyDate: sql<string | null>`${schema.dutyRosterAssignments.dutyDate}::text`,
      brokerId: schema.dutyRosterAssignments.brokerId,
      brokerName: schema.user.name,
      createdAt: schema.user.createdAt,
      branchName: schema.branches.name,
      branchId: options.branchScopeId
        ? sql<string | null>`coalesce(${schema.dutyRosterAssignments.branchId}, ${schema.tenantMemberships.branchId})`
        : schema.dutyRosterAssignments.branchId,
      internalCode: schema.brokerProfiles.internalCode,
      phone: schema.brokerProfiles.phone,
      userActive: schema.user.active,
      membershipStatus: schema.tenantMemberships.status,
      availabilityStatus: schema.tenantMemberships.availabilityStatus,
      status: schema.dutyRosterAssignments.status,
      pausedAt: schema.dutyRosterAssignments.pausedAt,
      dayOfWeek: schema.dutyRosterAssignments.dayOfWeek,
      startsAt: schema.dutyRosterAssignments.startsAt,
      endsAt: schema.dutyRosterAssignments.endsAt,
      validFrom: schema.dutyRosterAssignments.validFrom,
      validUntil: schema.dutyRosterAssignments.validUntil,
      assignmentAttendanceMode: schema.dutyRosterAssignments.attendanceMode,
    })
    .from(schema.dutyRosterAssignments)
    .innerJoin(schema.user, eq(schema.dutyRosterAssignments.brokerId, schema.user.id))
    .leftJoin(schema.brokerProfiles, and(eq(schema.brokerProfiles.userId, schema.user.id), eq(schema.brokerProfiles.tenantId, context.tenantId)))
    .leftJoin(schema.tenantMemberships, and(eq(schema.tenantMemberships.userId, schema.user.id), eq(schema.tenantMemberships.tenantId, context.tenantId)))
    .leftJoin(schema.branches, and(eq(schema.branches.id, schema.tenantMemberships.branchId), eq(schema.branches.tenantId, context.tenantId)))
    .where(and(
      eq(schema.dutyRosterAssignments.tenantId, context.tenantId),
      eq(schema.dutyRosterAssignments.scheduleId, scheduleId),
      eq(schema.dutyRosterAssignments.status, "active"),
      options.branchScopeId
        ? or(
          eq(schema.dutyRosterAssignments.branchId, options.branchScopeId),
          and(isNull(schema.dutyRosterAssignments.branchId), eq(schema.tenantMemberships.branchId, options.branchScopeId)),
        )
        : undefined,
    ))
    .orderBy(asc(schema.user.name));

  const linkedQueues = await db
    .select({
      id: schema.leadQueues.id,
      branchId: schema.leadQueues.branchId,
      name: schema.leadQueues.name,
      branchName: schema.branches.name,
      assignmentMode: schema.leadQueues.assignmentMode,
      assignmentStrategy: schema.leadQueues.assignmentStrategy,
      capacityEnabled: schema.leadQueues.capacityEnabled,
      capacityPerBroker: schema.leadQueues.capacityPerBroker,
      offerIntervalMinutes: schema.leadQueues.offerIntervalMinutes,
      maxPendingOffersPerBroker: schema.leadQueues.maxPendingOffersPerBroker,
      exclusiveDutyScheduleId: schema.leadQueues.exclusiveDutyScheduleId,
      exclusiveDutyScheduleIds: schema.leadQueues.exclusiveDutyScheduleIds,
      holdColdLeads: sql<boolean>`${schema.leadDistributionPolicies.policy} ->> 'holdColdLeads' = 'true'`,
    })
    .from(schema.leadQueues)
    .leftJoin(schema.branches, eq(schema.leadQueues.branchId, schema.branches.id))
    .leftJoin(schema.leadDistributionPolicies, and(
      eq(schema.leadDistributionPolicies.tenantId, context.tenantId),
      eq(schema.leadDistributionPolicies.queueId, schema.leadQueues.id),
      isNull(schema.leadDistributionPolicies.profileKey),
    ))
    .where(and(
      eq(schema.leadQueues.tenantId, context.tenantId),
      isNull(schema.leadQueues.deletedAt),
      options.branchScopeId
        ? or(isNull(schema.leadQueues.branchId), eq(schema.leadQueues.branchId, options.branchScopeId))
        : undefined,
      or(
        eq(schema.leadQueues.exclusiveDutyScheduleId, scheduleId),
        sql`${schema.leadQueues.exclusiveDutyScheduleIds} @> ${JSON.stringify([scheduleId])}::jsonb`,
        schedule.legacyQueueId ? eq(schema.leadQueues.id, schedule.legacyQueueId) : sql`false`,
      ),
    ));
  // The queue the live offer status is computed against: the first automatic
  // one if there is any (matches what the distribution engine actually runs),
  // otherwise the first linked queue so a manual-only plantão still shows
  // capacity, just with no pacing countdown to expect.
  const operatingQueue = linkedQueues.find((queue) => queue.assignmentMode === "automatic") ?? linkedQueues[0] ?? null;
  const pacing = normalizeOfferPacing(operatingQueue ? { intervalMinutes: operatingQueue.offerIntervalMinutes, maxPending: operatingQueue.maxPendingOffersPerBroker } : null);
  // The counter follows this plantão's own limit (leads each broker receives
  // in the occurrence), the same rule the distribution applies.
  const operatingCapacity = schedule.maxLeadsPerBroker ?? null;

  const queueIds = linkedQueues.map((queue) => queue.id);
  const now = new Date();

  // A plantão is commonly one row per weekday sharing the same queue(s)
  // (Mon..Fri as five separate schedules). The lower bound of "leads that
  // belong to this occurrence" needs every sibling in that rotation to find
  // the *actual* previous occurrence — usually a different weekday's
  // schedule (yesterday's close), not this same schedule a week back.
  const familyScheduleIds = new Set<string>([scheduleId]);
  for (const queue of linkedQueues) {
    if (queue.exclusiveDutyScheduleId) familyScheduleIds.add(queue.exclusiveDutyScheduleId);
    for (const id of queue.exclusiveDutyScheduleIds ?? []) familyScheduleIds.add(id);
  }
  const familySchedules = familyScheduleIds.size > 1
    ? await db.select({ id: schema.unitDutySchedules.id, branchId: schema.unitDutySchedules.branchId, dayOfWeek: schema.unitDutySchedules.dayOfWeek, startsAt: schema.unitDutySchedules.startsAt, endsAt: schema.unitDutySchedules.endsAt, timezone: schema.unitDutySchedules.timezone, attendanceMode: schema.unitDutySchedules.attendanceMode, status: schema.unitDutySchedules.status, validFrom: schema.unitDutySchedules.validFrom, validUntil: schema.unitDutySchedules.validUntil })
      .from(schema.unitDutySchedules)
      .where(and(eq(schema.unitDutySchedules.tenantId, context.tenantId), inArray(schema.unitDutySchedules.id, [...familyScheduleIds])))
    : [{ id: schedule.id, branchId: schedule.branchId, dayOfWeek: schedule.dayOfWeek, startsAt: schedule.startsAt, endsAt: schedule.endsAt, timezone: schedule.timezone, attendanceMode: schedule.attendanceMode, status: schedule.status, validFrom: schedule.validFrom, validUntil: schedule.validUntil }];
  const hasOverlappingSiblingSchedule = familySchedules.some((candidate) => candidate.id !== scheduleId
    && candidate.status === "active"
    && candidate.validFrom <= now
    && (!candidate.validUntil || candidate.validUntil > now)
    && candidate.dayOfWeek === schedule.dayOfWeek
    && candidate.startsAt < schedule.endsAt
    && candidate.endsAt > schedule.startsAt);

  // Only leads that actually belong to this specific occurrence: the one
  // currently running (open-ended — still collecting) or, once it's closed,
  // bounded to exactly its own start/end. Without the upper bound, an
  // already-closed occurrence's page kept absorbing whatever arrived after
  // it ended — including a different day's own leads.
  // The occurrence must be one the plantão really has: a one-day plantão still
  // ahead ("PME 28/09" seen on 26/09) shows its own date, and an ended one is
  // read as of its last valid moment — never last week's same weekday.
  // Horário de corte deste plantão (padrão 19:00), escolhido na página do plantão.
  const leadsCutAt = parseDutyLeadsCut(await getSystemSetting(dutyLeadsCutSettingKey(schedule.id)).catch(() => null));
  const firstShift = firstValidShift(schedule);
  const referenceNow = schedule.validUntil && now >= schedule.validUntil ? new Date(schedule.validUntil.getTime() - 1) : now;
  const occurrenceWindow: { since: Date; until: Date | null; upcomingStartsAt?: Date } = firstShift && firstShift.start > referenceNow
    ? { since: firstShift.start, until: firstShift.end, upcomingStartsAt: firstShift.start }
    : getDutyOccurrenceLeadWindow({ dayOfWeek: schedule.dayOfWeek, startsAt: schedule.startsAt, endsAt: schedule.endsAt, timezone: schedule.timezone }, familySchedules, referenceNow, leadsCutAt);
  // The manager may widen or narrow it ("considerar leads a partir de"): then
  // every lead since that moment counts, with no end.
  const leadsSinceOverride = options.leadsSinceAt ?? dutyLeadsSinceStart(options.leadsSince ?? "plantao", now, schedule.timezone ?? undefined, leadsCutAt);
  const windowBounds = leadsSinceOverride ? { since: leadsSinceOverride, until: null } : resolveDutyLeadWindowBounds(occurrenceWindow, now);
  // A plantão fed only by queues with "Liberação dos leads frios" switched on has no time
  // window (23/10): those leads go out at 2 days old, always before the occurrence, so the
  // window hid all of them. The switch decides, not the queue name.
  const coldReleaseConfigs = await Promise.all(linkedQueues.map((queue) => readColdAgeRelease(queue.id, queue.name)));
  const coldQueueWithoutWindow = linkedQueues.length > 0 && coldReleaseConfigs.every((config) => config.enabled);
  // Only the cold leads the 2-day rule already lets out (same cut as the distribution).
  const coldReleaseCut = coldReleaseCutoff(now, coldReleaseConfigs.some((config) => config.releasedEarlyOn === todayKeyInSaoPaulo(now)));
  const { since, until } = coldQueueWithoutWindow ? { since: new Date(0), until: null } : windowBounds;
  const upcomingStartsAt = occurrenceWindow.upcomingStartsAt ?? null;

  // Same rule as the distribution (2026-10-09, weekly and published ADD UP): on a
  // date with a published escala, its brokers plus the weekly ones not already in
  // it; any other date keeps the weekly roster. (It used to replace the weekly
  // roster here, so weekly brokers vanished from this page while still receiving leads.)
  const monthlyEnabled = (await getFeatureFlag(FEATURE_FLAGS.DUTY_MONTHLY_SCHEDULING)) === "true";
  const occurrenceStart = upcomingStartsAt ?? getRelevantDutyWindow(schedule, referenceNow, 0)?.startsAt ?? since;
  const occurrenceDate = getSaoPauloDateKey(occurrenceStart);
  const publishedHere = monthlyEnabled ? rosterRows.filter((row) => row.dutyDate === occurrenceDate) : [];
  const publishedBrokers = new Set(publishedHere.map((row) => row.brokerId));
  const roster = [...publishedHere, ...rosterRows.filter((row) => row.dutyDate === null && !publishedBrokers.has(row.brokerId))];

  // Before dutyScheduleId was persisted, shared queues still have enough
  // context to restore assigned leads to one occurrence: the broker's roster,
  // branch and check-in. Exact new attributions always override this fallback.
  const attributionSchedules = familySchedules.filter((candidate) => candidate.status === "active"
    && candidate.validFrom <= occurrenceStart
    && (!candidate.validUntil || candidate.validUntil > occurrenceStart)
    && candidate.dayOfWeek === schedule.dayOfWeek
    && candidate.startsAt < schedule.endsAt
    && candidate.endsAt > schedule.startsAt);
  const attributionScheduleIds = attributionSchedules.map((candidate) => candidate.id);
  const siblingAssignmentRows = attributionScheduleIds.length
    ? await db.select({
      id: schema.dutyRosterAssignments.id,
      scheduleId: schema.dutyRosterAssignments.scheduleId,
      brokerId: schema.dutyRosterAssignments.brokerId,
      branchId: schema.dutyRosterAssignments.branchId,
      dutyDate: sql<string | null>`${schema.dutyRosterAssignments.dutyDate}::text`,
      validFrom: schema.dutyRosterAssignments.validFrom,
      validUntil: schema.dutyRosterAssignments.validUntil,
      attendanceMode: schema.dutyRosterAssignments.attendanceMode,
    }).from(schema.dutyRosterAssignments).where(and(
      eq(schema.dutyRosterAssignments.tenantId, context.tenantId),
      eq(schema.dutyRosterAssignments.status, "active"),
      inArray(schema.dutyRosterAssignments.scheduleId, attributionScheduleIds),
      options.branchScopeId ? eq(schema.dutyRosterAssignments.branchId, options.branchScopeId) : undefined,
      or(isNull(schema.dutyRosterAssignments.dutyDate), eq(schema.dutyRosterAssignments.dutyDate, occurrenceDate)),
      lte(schema.dutyRosterAssignments.validFrom, occurrenceStart),
      or(isNull(schema.dutyRosterAssignments.validUntil), gt(schema.dutyRosterAssignments.validUntil, occurrenceStart)),
    ))
    : [];
  const assignmentsBySchedule = new Map<string, typeof siblingAssignmentRows>();
  for (const row of siblingAssignmentRows) {
    const rows = assignmentsBySchedule.get(row.scheduleId) ?? [];
    rows.push(row);
    assignmentsBySchedule.set(row.scheduleId, rows);
  }
  // Same add-up rule for the sibling plantões used to attribute old leads.
  const attributionAssignments = selectEffectiveDutyAssignments(
    siblingAssignmentRows,
    occurrenceDate,
    monthlyEnabled ? new Set([...assignmentsBySchedule].filter(([, rows]) => rows.some((candidate) => candidate.dutyDate === occurrenceDate)).map(([id]) => id)) : null,
  );
  const attributionAssignmentIds = attributionAssignments.map((row) => row.id);
  const attributionPresenceRows = attributionAssignmentIds.length
    ? await db.select({
      assignmentId: schema.dutyPresenceConfirmations.assignmentId,
      scheduleId: schema.dutyPresenceConfirmations.scheduleId,
      dutyDate: schema.dutyPresenceConfirmations.dutyDate,
      status: schema.dutyPresenceConfirmations.status,
      confirmedBy: schema.dutyPresenceConfirmations.confirmedBy,
      shiftStartsAt: schema.dutyPresenceConfirmations.shiftStartsAt,
      shiftEndsAt: schema.dutyPresenceConfirmations.shiftEndsAt,
    }).from(schema.dutyPresenceConfirmations).where(and(
      eq(schema.dutyPresenceConfirmations.tenantId, context.tenantId),
      inArray(schema.dutyPresenceConfirmations.assignmentId, attributionAssignmentIds),
      eq(schema.dutyPresenceConfirmations.dutyDate, occurrenceDate),
    ))
    : [];
  const confirmedAssignmentIds = new Set(attributionPresenceRows.flatMap((row) => {
    const candidate = attributionSchedules.find((item) => item.id === row.scheduleId);
    const window = candidate ? getDutyWindowOnDate(candidate, occurrenceDate) : null;
    return window && row.status === "confirmed" && row.confirmedBy
      && row.shiftStartsAt.getTime() === window.startsAt.getTime()
      && row.shiftEndsAt.getTime() === window.endsAt.getTime()
      ? [row.assignmentId]
      : [];
  }));
  const attributionPresenceRequired = (await getFeatureFlag(FEATURE_FLAGS.DUTY_PRESENCE_CONFIRMATION)) === "true";
  // "Exigir foto na confirmação" (25/11): a mesma regra da distribuição.
  const photoRules = await loadDutyPhotoRules(context.tenantId, [schedule.id, ...attributionSchedules.map((candidate) => candidate.id)], [...attributionAssignmentIds, ...roster.map((entry) => entry.id)]);
  const candidateById = new Map(attributionSchedules.map((candidate) => [candidate.id, candidate]));
  const attributionEligibleIds = new Set(attributionAssignments.flatMap((row) => {
    const candidate = candidateById.get(row.scheduleId);
    return candidate && (!(attributionPresenceRequired || effectiveAttendanceMode(row.attendanceMode, candidate.attendanceMode, photoRules.get(candidate.id, row.id)) === "presencial") || confirmedAssignmentIds.has(row.id))
      ? [row.id]
      : [];
  }));
  const activeAttributionScheduleIds = new Set(attributionSchedules.map((candidate) => candidate.id));
  const attributionAssignmentsForSelection = attributionAssignments.map((row) => ({ id: row.id, brokerId: row.brokerId, scheduleId: row.scheduleId, branchId: row.branchId }));
  const branchIdBySchedule = new Map(attributionSchedules.map((candidate) => [candidate.id, candidate.branchId]));

  // Every lead routed through this plantão's queues — waiting, offered,
  // distributed or in service — not only the ones already with a rostered broker.
  const queriedLeads = await db
      .select({
        id: schema.leads.id,
        externalId: schema.leads.externalId,
        nome: schema.leads.nome,
        telefone: schema.leads.telefone,
        email: schema.leads.email,
        origem: schema.leads.origem,
        tipo: schema.leads.tipo,
        sourceChannel: schema.leads.sourceChannel,
        sourceCampaign: schema.leads.sourceCampaign,
        sourceMetadata: schema.leads.sourceMetadata,
        qualificationDetails: schema.leads.qualificationDetails,
        qualificationState: schema.leads.qualificationState,
        status: schema.leads.status,
        distributionStatus: schema.leads.distributionStatus,
        qualificationStatus: schema.leads.qualificationStatus,
        corretorId: schema.leads.corretorId,
        brokerName: schema.user.name,
        branchId: schema.leads.branchId,
        branchName: schema.branches.name,
        queueId: schema.leads.queueId,
        dutyScheduleId: schema.leads.dutyScheduleId,
        queueName: schema.leadQueues.name,
        queueColorHue: schema.leadQueues.colorHue,
        assignedAt: schema.leads.assignedAt,
        createdAt: schema.leads.createdAt,
        stageEnteredAt: schema.leads.stageEnteredAt,
        serviceStartedAt: schema.leads.serviceStartedAt,
        firstContactAt: schema.leads.firstContactAt,
        distributionRemovalReason: schema.leads.distributionRemovalReason,
        distributionRemovalNote: schema.leads.distributionRemovalNote,
      })
      .from(schema.leads)
      .leftJoin(schema.user, eq(schema.leads.corretorId, schema.user.id))
      .leftJoin(schema.branches, eq(schema.leads.branchId, schema.branches.id))
      .leftJoin(schema.leadQueues, eq(schema.leads.queueId, schema.leadQueues.id))
      .where(and(
        eq(schema.leads.tenantId, context.tenantId),
        options.branchScopeId ? eq(schema.leads.branchId, options.branchScopeId) : undefined,
        or(
          and(
            queueIds.length ? inArray(schema.leads.queueId, queueIds) : sql`false`,
            hasOverlappingSiblingSchedule ? or(eq(schema.leads.dutyScheduleId, scheduleId), isNull(schema.leads.dutyScheduleId)) : undefined,
          ),
          eq(schema.leads.dutyScheduleId, scheduleId),
        ),
        coldQueueWithoutWindow
          // Leads Frios: every lead still without a broker, from any date; handed-out ones
          // stay limited to this occurrence (old assigned leads would fill the 200 rows).
          ? or(
            and(isNull(schema.leads.corretorId), lt(schema.leads.createdAt, coldReleaseCut)),
            and(gte(schema.leads.assignedAt, windowBounds.since), windowBounds.until ? lte(schema.leads.assignedAt, windowBounds.until) : undefined),
          )
          : or(
            and(gte(schema.leads.createdAt, since), until ? lte(schema.leads.createdAt, until) : undefined),
            and(gte(schema.leads.assignedAt, since), until ? lte(schema.leads.assignedAt, until) : undefined),
          ),
        isNull(schema.leads.deletedAt),
        isNull(schema.leads.archivedAt),
        // Removed from distribution without a broker: out of the plantão.
        or(isNull(schema.leads.distributionRemovedAt), isNotNull(schema.leads.corretorId)),
      ))
      .orderBy(desc(schema.leads.createdAt))
      .limit(DUTY_PROFILE_LEADS_LIMIT)
    ;

  // Leads taken "para investigação" by a director/manager leave the plantão list.
  const investigationOwnerIds = [...new Set(queriedLeads.filter((lead) => lead.status === "under_analysis" && lead.corretorId).map((lead) => lead.corretorId!))];
  const managementUserIds = new Set(investigationOwnerIds.length
    ? (await db.select({ userId: schema.tenantMemberships.userId }).from(schema.tenantMemberships).where(and(
      eq(schema.tenantMemberships.tenantId, context.tenantId),
      inArray(schema.tenantMemberships.userId, investigationOwnerIds),
      inArray(schema.tenantMemberships.role, ["director", "manager"]),
    ))).map((row) => row.userId)
    : []);
  const legacyScheduleForLead = (lead: (typeof queriedLeads)[number]) => inferLegacyLeadDutyScheduleId({
    brokerId: lead.corretorId,
    leadBranchId: lead.branchId,
    assignments: attributionAssignmentsForSelection,
    activeScheduleIds: activeAttributionScheduleIds,
    eligibleAssignmentIds: attributionEligibleIds,
    confirmedPresenceAssignmentIds: confirmedAssignmentIds,
    branchIdBySchedule,
  });
  const leads = selectLeadsForDutySchedule(queriedLeads, scheduleId, false, legacyScheduleForLead)
    .filter((lead) => !isManagementInvestigation(lead, managementUserIds));
  const leadsByShift = countBrokerLeadsByShift(leads, schedule.shiftSplitAt);

  const leadsPerBroker = new Map<string, number>();
  for (const lead of leads) {
    if (!lead.corretorId) continue;
    leadsPerBroker.set(lead.corretorId, (leadsPerBroker.get(lead.corretorId) ?? 0) + 1);
  }

  const presenceEnabled = attributionPresenceRequired;
  const occurrenceByAssignment = new Map(roster.flatMap((entry) => {
    const occurrence = getRelevantDutyWindow({
      dayOfWeek: entry.dayOfWeek,
      startsAt: entry.startsAt,
      endsAt: entry.endsAt,
      timezone: schedule.timezone,
    }, now, 24 * 60);
    return occurrence && occurrence.startsAt >= entry.validFrom && (!entry.validUntil || occurrence.startsAt < entry.validUntil)
      ? [[entry.id, occurrence] as const]
      : [];
  }));
  const dutyDates = [...new Set([...occurrenceByAssignment.values()].map((occurrence) => occurrence.dutyDate))];
  const presenceRows = dutyDates.length
    ? await db.select({
      assignmentId: schema.dutyPresenceConfirmations.assignmentId,
      dutyDate: schema.dutyPresenceConfirmations.dutyDate,
      shiftStartsAt: schema.dutyPresenceConfirmations.shiftStartsAt,
      shiftEndsAt: schema.dutyPresenceConfirmations.shiftEndsAt,
      status: schema.dutyPresenceConfirmations.status,
      confirmedBy: schema.dutyPresenceConfirmations.confirmedBy,
      confirmedAt: schema.dutyPresenceConfirmations.confirmedAt,
      releasedByName: sql<string | null>`(select u.name from "user" u where u.id = ${schema.dutyPresenceConfirmations.confirmedBy})`,
      confirmationId: schema.dutyPresenceConfirmations.id,
      hasPhoto: sql<boolean>`${schema.dutyPresenceConfirmations.photoStorageKey} is not null`,
      photoTakenAt: schema.dutyPresenceConfirmations.photoTakenAt,
      releaseNote: schema.dutyPresenceConfirmations.releaseNote,
      notificationStatus: schema.dutyPresenceConfirmations.notificationStatus,
      notificationErrorCode: schema.dutyPresenceConfirmations.notificationErrorCode,
    }).from(schema.dutyPresenceConfirmations).where(and(
      eq(schema.dutyPresenceConfirmations.tenantId, context.tenantId),
      eq(schema.dutyPresenceConfirmations.scheduleId, scheduleId),
      inArray(schema.dutyPresenceConfirmations.assignmentId, [...occurrenceByAssignment.keys()]),
      inArray(schema.dutyPresenceConfirmations.dutyDate, dutyDates),
    ))
    : [];
  // The shift's own row, never the night extra's (same assignment and day).
  const presenceByAssignment = new Map(presenceRows.map((row) => [
    presenceOccurrenceKey(row.assignmentId, { dutyDate: row.dutyDate, startsAt: row.shiftStartsAt, endsAt: row.shiftEndsAt }), row,
  ]));

  // Live offer status: offers in the pacing lookback window. The capacity
  // counter uses the leads each broker received in this plantão (see above).
  const brokerIds = roster.map((entry) => entry.brokerId);
  // Each automatic queue paces its own offers (interval, pending limit). The
  // status considers every queue of the plantão that has a lead waiting, the
  // way the distribution does: reading only the first queue showed brokers
  // "ready" while the queue with the waiting leads held them (45 min interval).
  const automaticQueues = linkedQueues.filter((queue) => queue.assignmentMode === "automatic");
  const pacedQueues = automaticQueues.length ? automaticQueues : operatingQueue ? [operatingQueue] : [];
  const waitingQueueIds = new Set(leads
    .filter((lead) => !lead.corretorId && ["queued", "unassigned", "returned_to_queue"].includes(lead.distributionStatus))
    .map((lead) => lead.queueId)
    .filter((queueId): queueId is string => Boolean(queueId)));
  // A plantão with no queue of its own (e.g. PRESENCIAL TARDE) still receives
  // the leads of shared queues: their pacing is what holds the brokers, so
  // read it from the queues of the leads waiting on this page.
  const linkedWaitingQueues = pacedQueues.filter((queue) => waitingQueueIds.has(queue.id));
  const unlinkedWaitingIds = [...waitingQueueIds].filter((queueId) => !linkedQueues.some((queue) => queue.id === queueId));
  const sharedWaitingQueues = !linkedWaitingQueues.length && unlinkedWaitingIds.length
    ? await db.select({
      id: schema.leadQueues.id,
      offerIntervalMinutes: schema.leadQueues.offerIntervalMinutes,
      maxPendingOffersPerBroker: schema.leadQueues.maxPendingOffersPerBroker,
    }).from(schema.leadQueues).where(and(
      eq(schema.leadQueues.tenantId, context.tenantId),
      inArray(schema.leadQueues.id, unlinkedWaitingIds),
      eq(schema.leadQueues.assignmentMode, "automatic"),
      isNull(schema.leadQueues.deletedAt),
    ))
    : [];
  const statusQueues: { id: string; offerIntervalMinutes: number | null; maxPendingOffersPerBroker: number | null }[] = linkedWaitingQueues.length
    ? linkedWaitingQueues
    : sharedWaitingQueues.length ? sharedWaitingQueues : pacedQueues;
  const pacingByQueue = new Map(statusQueues.map((queue) => [queue.id, normalizeOfferPacing({ intervalMinutes: queue.offerIntervalMinutes, maxPending: queue.maxPendingOffersPerBroker })]));
  const lookbackMinutes = Math.max(1, ...[...pacingByQueue.values()].map((config) => config.intervalMinutes));
  const recentOfferRows = statusQueues.length && brokerIds.length
    ? await db.select({ brokerId: schema.leadOffers.brokerId, queueId: schema.leads.queueId, status: schema.leadOffers.status, offeredAt: schema.leadOffers.offeredAt, expiresAt: schema.leadOffers.expiresAt })
      .from(schema.leadOffers)
      .innerJoin(schema.leads, eq(schema.leadOffers.leadId, schema.leads.id))
      .where(and(
        eq(schema.leadOffers.tenantId, context.tenantId),
        inArray(schema.leads.queueId, statusQueues.map((queue) => queue.id)),
        inArray(schema.leadOffers.brokerId, brokerIds),
        or(
          gte(schema.leadOffers.offeredAt, new Date(now.getTime() - lookbackMinutes * 60_000)),
          gt(schema.leadOffers.expiresAt, now),
        ),
      ))
    : [];
  const recentAssignmentRows = brokerIds.length
    ? await db.select({ brokerId: schema.leads.corretorId, assignedAt: schema.leads.assignedAt })
      .from(schema.leads)
      .where(and(
        eq(schema.leads.tenantId, context.tenantId),
        inArray(schema.leads.corretorId, brokerIds),
        or(statusQueues.length ? inArray(schema.leads.queueId, statusQueues.map((queue) => queue.id)) : sql`false`, eq(schema.leads.dutyScheduleId, scheduleId)),
        gte(schema.leads.assignedAt, new Date(now.getTime() - lookbackMinutes * 60_000)),
        lte(schema.leads.assignedAt, now),
        isNull(schema.leads.deletedAt),
        isNull(schema.leads.archivedAt),
      ))
    : [];
  const assignmentAtByBroker = new Map<string, Date>();
  for (const row of recentAssignmentRows) {
    if (!row.brokerId || !row.assignedAt) continue;
    const current = assignmentAtByBroker.get(row.brokerId);
    if (!current || row.assignedAt > current) assignmentAtByBroker.set(row.brokerId, row.assignedAt);
  }
  const offersByBrokerQueue = new Map<string, typeof recentOfferRows>();
  for (const offer of recentOfferRows) {
    const key = `${offer.brokerId}:${offer.queueId}`;
    const list = offersByBrokerQueue.get(key);
    if (list) list.push(offer); else offersByBrokerQueue.set(key, [offer]);
  }

  const profile = {
    schedule: {
      ...schedule,
      queueName: schedule.legacyQueueName ?? (linkedQueues.length ? linkedQueues.map((queue) => queue.name).join(", ") : "Nenhuma fila vinculada"),
    },
    presenceEnabled,
    roster: roster.map(({ phone, userActive, membershipStatus, startsAt, endsAt, assignmentAttendanceMode, ...entry }) => {
      // The mode this broker works the occurrence in: online inside a presencial plantão when the director said so (20/10).
      const attendanceMode = effectiveAttendanceMode(assignmentAttendanceMode, schedule.attendanceMode);
      // A confirmação (com ou sem foto) segue "Exigir foto na confirmação"; a modalidade mostrada não muda (25/11).
      const confirmMode = effectiveAttendanceMode(assignmentAttendanceMode, schedule.attendanceMode, photoRules.get(schedule.id, entry.id));
      // Which shift this broker works (morning, afternoon, whole day) on a split plantão.
      const shift = assignmentShift(schedule, { startsAt, endsAt });
      const occurrence = occurrenceByAssignment.get(entry.id);
      const presence = occurrence ? presenceByAssignment.get(presenceOccurrenceKey(entry.id, occurrence)) : null;
      // Same prerequisites the distribution engine applies before offering a lead.
      const blockedReason = presence?.status === "absent" ? "Falta registrada neste plantão" : !userActive || membershipStatus !== "active" ? "Conta inativa" : !phone ? "Sem telefone cadastrado (não recebe ofertas)" : confirmMode === "presencial" && (!presence || presence.status !== "confirmed" || !presence.confirmedBy) ? "Aguardando presença na unidade" : presenceEnabled && occurrence && presence?.status !== "confirmed" ? "Aguardando confirmação do plantão" : null;
      const absent = presence?.status === "absent";
      // Presencial starts paused (2026-10-12): paused until the photo of the place (or the manager) releases the broker.
      const onSitePending = confirmMode === "presencial" && Boolean(occurrence) && (!presence || presence.status !== "confirmed" || !presence.confirmedBy);
      // The manager can release from the same moment the broker can confirm (SELF_CONFIRM_OPENS_MINUTES before the start).
      const onSiteReleaseOpen = onSitePending && Boolean(occurrence && occurrence.startsAt <= new Date(now.getTime() + SELF_CONFIRM_OPENS_MINUTES * 60_000));
      const liveStatus = combineLiveStatusAcrossQueues((statusQueues.length ? statusQueues : [null]).map((queue) => classifyBrokerLiveOfferStatus({
        paused: Boolean(entry.pausedAt) || onSitePending,
        blockedReason,
        capacity: operatingCapacity,
        activeLeads: leadsPerBroker.get(entry.brokerId) ?? 0,
        pacing: queue ? pacingByQueue.get(queue.id) ?? pacing : pacing,
        offers: queue ? offersByBrokerQueue.get(`${entry.brokerId}:${queue.id}`) ?? [] : [],
        lastAssignedAt: assignmentAtByBroker.get(entry.brokerId) ?? null,
        now,
      })));
      return {
      ...entry,
      phone,
      attendanceMode,
      /** Marked online by the director inside a presencial plantão. */
      onlineOverride: schedule.attendanceMode === "presencial" && attendanceMode === "online",
      // Presencial confirmed by the broker with a photo of the place (2026-10-12).
      presencePhotoId: presence?.hasPhoto ? presence.confirmationId : null,
      // Presencial released without the photo: the manager's written reason.
      presenceReleaseNote: presence?.releaseNote ?? null,
      shift,
      shiftStartsAt: startsAt.slice(0, 5),
      shiftEndsAt: endsAt.slice(0, 5),
      leadsInWindow: leadsPerBroker.get(entry.brokerId) ?? 0,
      leadsMorning: leadsByShift.get(entry.brokerId)?.manha ?? 0,
      leadsAfternoon: leadsByShift.get(entry.brokerId)?.tarde ?? 0,
      blockedReason,
      absent,
      onSitePending,
      onSiteReleaseOpen,
      presenceStatus: absent ? "absent" as const : !occurrence || (!presenceEnabled && confirmMode !== "presencial") ? "not_requested" as const : presence?.status === "confirmed" && !onSitePending ? "confirmed" as const : "pending" as const,
      confirmedAt: presence?.confirmedAt ?? null,
      /** When the presencial photo was sent: the arrival for the rotation and the wait for approval (30/10). */
      photoTakenAt: presence?.hasPhoto ? presence.photoTakenAt ?? null : null,
      /** Released by a director/manager (not the broker's own click). */
      releasedByName: presence?.releasedByName ?? null,
      notificationStatus: presence?.notificationStatus ?? null,
      notificationErrorCode: presence?.notificationErrorCode ?? null,
      dutyDate: occurrence?.dutyDate ?? null,
      occurrenceStartsAt: occurrence?.startsAt ?? null,
      occurrenceEndsAt: occurrence?.endsAt ?? null,
      /**
       * Date the swap works with: the row's published date, or the single date of a weekly row whose
       * plantão happens once (validity with one day of its weekday). Null = repeating weekly row, not swappable.
       */
      publishedDutyDate: effectiveSwapDate({
        dutyDate: entry.dutyDate,
        startsAt,
        timezone: schedule.timezone,
        weekly: { dayOfWeek: entry.dayOfWeek, validFrom: schedule.validFrom, validUntil: schedule.validUntil },
      }),
      liveStatus: liveStatus.status,
      nextEventAt: liveStatus.nextEventAt,
      activeLeads: leadsPerBroker.get(entry.brokerId) ?? 0,
      capacity: operatingCapacity,
      };
    }),
    linkedQueues,
    leads,
    coldQueueWithoutWindow,
    leadsSince: since,
    leadsUntil: until,
    leadsUpcomingStartsAt: upcomingStartsAt,
    leadsCutAt,
    liveStatusEnabled: Boolean(operatingQueue) || sharedWaitingQueues.length > 0,
  };
  // Intervalo de início de plantão (11/11): mesma regra da distribuição, para o cartão bater com ela.
  const startInterval = await resolveProfileDutyStartInterval({
    tenantId: context.tenantId,
    now,
    rows: profile.roster.map((row) => ({
      id: row.id,
      brokerId: row.brokerId,
      paused: Boolean(row.pausedAt),
      presenceStatus: row.presenceStatus,
      blocked: Boolean(row.blockedReason) || row.onSitePending,
      occurrence: occurrenceByAssignment.get(row.id) ?? null,
    })),
  });
  return {
    ...profile,
    startInterval: startInterval ? { endsAt: startInterval.endsAt, confirmed: startInterval.confirmed, pending: startInterval.pending } : null,
    roster: profile.roster.map((row) => {
      const retryAt = startInterval?.retryAtByBroker.get(row.brokerId);
      return retryAt && (row.liveStatus === "ready" || row.liveStatus === "cooldown")
        ? { ...row, liveStatus: "start_interval" as const, nextEventAt: retryAt }
        : row;
    }),
  };
}

/** Confirmados e pendentes da ocorrência rodando agora, e quem está no intervalo de início. Fail-open. */
async function resolveProfileDutyStartInterval(input: {
  tenantId: string;
  now: Date;
  rows: { id: string; brokerId: string; paused: boolean; presenceStatus: string; blocked: boolean; occurrence: { startsAt: Date; endsAt: Date } | null }[];
}) {
  try {
    const running = input.rows.filter((row) => !row.paused && row.occurrence && row.occurrence.startsAt <= input.now && row.occurrence.endsAt > input.now);
    if (!running.length || !(await isDutyStartOfferIntervalEnabled())) return null;
    const confirmed = running.filter((row) => !row.blocked && row.presenceStatus !== "absent");
    const pending = running.filter((row) => row.blocked && row.presenceStatus === "pending");
    const startsAt = running.reduce((earliest, row) => (row.occurrence!.startsAt < earliest ? row.occurrence!.startsAt : earliest), running[0].occurrence!.startsAt);
    const state = resolveDutyStartInterval({ occurrenceStartsAt: startsAt, now: input.now, confirmedCount: confirmed.length, pendingCount: pending.length });
    if (!state.active) return null;
    const anchors = await loadDutyStartIntervalAnchors(getDatabase(), { tenantId: input.tenantId, brokerIds: confirmed.map((row) => row.brokerId), now: input.now });
    const retryAtByBroker = new Map<string, Date>();
    for (const row of confirmed) {
      const anchor = anchors.get(row.brokerId);
      const retryAt = anchor ? dutyStartIntervalReleaseAt({ ...anchor, now: input.now, intervalEndsAt: state.endsAt }) : null;
      if (retryAt) retryAtByBroker.set(row.brokerId, retryAt);
    }
    return { endsAt: state.endsAt, confirmed: state.confirmedCount, pending: state.pendingCount, retryAtByBroker };
  } catch (error) {
    console.error("[plantao] start_interval_profile_failed", { error: error instanceof Error ? error.name : "UnknownError" });
    return null;
  }
}

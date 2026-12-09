import "server-only";

import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lte, max, ne, not, or, sql } from "drizzle-orm";
import { operationDayStart } from "./broker-day-history";
import { getDatabase, schema } from "@/shared/db";
import { AuthorizationError } from "@/shared/auth/errors";
import type { TenantContext } from "@/shared/auth/types";
import { automaticDistributionHoldReason, calculateBrokerRankingScore, canRotateProvisionalLeadOwner, COLD_HELD_BY_QUEUE_REASON, defaultIntelligentDistributionPolicy, describeNoEligibleBroker, type EligibleBrokersEmptyCause, isAutomaticDistributionBranch, isHeldByRunningQualification, isPlantaoOnlyBranch, resolveDistributionCandidate, resolveWeightedDistributionCandidate, resolveDistributionPolicyScope, resolveDutyFallbackDecision, resolveLeadOfferCycle, resolveQueueCandidateBranchIds, reserveDistributionBranch, shouldHoldColdLead, type IntelligentDistributionPolicy } from "./domain";
import { isHotLeadEarlyDistributionEnabled } from "./qualification-hold";
import { resolvePlantaoPriority } from "./plantao-priority";
import type { PlantaoPriorityOfferInput } from "./plantao-priority-core";
import { traceLeadStep } from "./distribution-trace";
import type { AssignmentSource, DutyFallbackPolicy, LeadAssignmentResult, LeadRoutingResult } from "./types";
import { enqueueLeadEffectTx } from "@/features/leads/webhooks/services/lead-effect-outbox";
import { createLeadOffersForBrokers, loadBrokerPacingOffers } from "./offers";
import { signalLeadOwnershipChange } from "./ownership-signal";
import { earliestPacingRetryAt, evaluateBrokerOfferPacing, isOfferPacingEnabled, normalizeOfferPacing, type OfferPacingDecision } from "./offer-pacing";
import { DDD_OUTCOME_LABELS, decideDddRouting } from "./ddd-routing";
import { getDddRoutingSettings } from "./ddd-routing-settings";
import { isPersonQueueName } from "./pme-queue-matching";
import { resolvePmeQueueFor } from "./pme-queue-routing";
import { isCompanyLeadType } from "@/features/leads/company-lead-detection";
import { selectMatchingDutyScheduleIds } from "./duty-roster-matching";
import { normalizeQueueSource } from "./routing-catalog";
import { findBrokerRunningDutyScheduleId, getActiveQueueDutyRoster } from "./active-queue-duty-roster";
import { countReceivedInDayByBroker, getDutyScheduleReceiptScope, NON_COUNTING_OFFER_STATUS, overnightExtraReceiptGap } from "./received-in-day";
import { filterPausedDutyAssignmentsBeforeResolution, getSaoPauloDateKey, resolveEffectiveDutyAssignments } from "./dated-duty-roster";
import { getOvernightExtraShiftSettings, getPresenceEligibleAssignments, isDutyRotationEnabled } from "./duty-presence";
import { leadWaitsDutyStartInterval } from "./duty-start-interval";
import { resolveDutyStartIntervalHolds, type DutyStartPresenceCount } from "./duty-start-interval-server";
import { rotationArrivalOrder } from "./duty-rotation";
import { extraShiftWindow, findRunningDutySchedule, getRelevantDutyWindow, isExtraShiftRecord, isOvernightLead, MORNING_SHIFT_STARTS_BEFORE, OVERNIGHT_LEADS_UNTIL } from "./duty-presence-domain";
import { getSystemSetting } from "@/features/system-settings/queries";
import { countLeadsReceivedInDuty, type DutyLeadCap } from "./duty-lead-cap";
import { selectBrokerDutyScheduleIds } from "./shared-duty-roster";
import { createDutyConfigCache } from "./duty-config-cache";
import { findBranchDefaultQueueName, findPostSaleExemptionQueueName, getQueueName, isPostSaleQueueName, postSaleTransferAuditAction } from "./post-sale-transfer";
import { createDistributionStepMemo, type AsyncStepMemo } from "./distribution-step-memo";
import { isContextUnit } from "@/shared/auth/unit-scope";

const activeCommercialStatuses = ["distributed", "in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply"] as const;

function canManage(context: TenantContext) {
  return context.role === "director" || context.role === "manager";
}

function assertBranchScope(context: TenantContext, branchId: string) {
  if (context.role === "manager" && !isContextUnit(context, branchId)) throw new AuthorizationError("Você só pode operar leads da sua unidade.");
}

import { getLocalDutyParts } from "@/features/leads/assignment";

type RosterResolution = {
  brokerIds: Set<string> | null;
  hasActiveSelectedSchedule: boolean;
  scheduleIdByBroker: Map<string, string>;
  brokersStoppedByDutyCap: number;
  manualRosterBrokerIdsBySchedule?: Map<string, string[]>;
  /** Rotation (29/10): eligible escalados of each plantão in order of arrival (presence confirmation). */
  rotationRosterBrokerIdsBySchedule?: Map<string, string[]>;
  dutyDateBySchedule?: Map<string, string>;
  /** Intervalo de início (11/11): confirmados e pendentes de cada ocorrência desta unidade. */
  startPresenceBySchedule?: Map<string, DutyStartPresenceCount>;
};

type DistributionStepMemo = {
  rosters: AsyncStepMemo<RosterResolution>;
  fallbackBranches: AsyncStepMemo<string[]>;
};

async function getRosterBrokerIds(
  tenantId: string,
  branchId: string,
  date = new Date(),
  webhookCredentialId?: string | null,
  exclusiveScheduleIds?: string[] | null,
  dutyFallbackPolicy: DutyFallbackPolicy = "unit_roster",
  dutyLeadCaps?: ReadonlyMap<string, DutyLeadCap>,
  leadCreatedAt?: Date | null,
): Promise<RosterResolution> {
  const db = getDatabase();
  const local = getLocalDutyParts(date);

  // 1. Find plantões active right now for this branch. The weekday's schedules are
  // cached for a few seconds (egress 15/11); the clock and validity filters run here.
  const weekdaySchedules = await branchWeekdaySchedulesCache.get(`${tenantId}|${branchId}|${local.weekday}`, () => db.select({
    id: schema.unitDutySchedules.id,
    webhookCredentialId: schema.unitDutySchedules.webhookCredentialId,
    dayOfWeek: schema.unitDutySchedules.dayOfWeek,
    startsAt: schema.unitDutySchedules.startsAt,
    endsAt: schema.unitDutySchedules.endsAt,
    timezone: schema.unitDutySchedules.timezone,
    attendanceMode: schema.unitDutySchedules.attendanceMode,
    validFrom: schema.unitDutySchedules.validFrom,
    validUntil: schema.unitDutySchedules.validUntil,
  })
    .from(schema.unitDutySchedules)
    .where(and(
      eq(schema.unitDutySchedules.tenantId, tenantId),
      or(eq(schema.unitDutySchedules.branchId, branchId), isNull(schema.unitDutySchedules.branchId)),
      eq(schema.unitDutySchedules.dayOfWeek, local.weekday),
      eq(schema.unitDutySchedules.status, "active"),
    )));
  const activeSchedules = selectSchedulesRunningAt(weekdaySchedules, local.time, date);

  const scopedSchedules = exclusiveScheduleIds?.length
    ? activeSchedules.filter((schedule) => exclusiveScheduleIds.includes(schedule.id))
    : activeSchedules;

  // DEC-152: no plantão running yet, but a lead of the night (19:00 to 08:00) inside the extra window
  // goes to the morning plantões of this queue, only to the brokers who confirmed the extra link.
  if (!scopedSchedules.length && leadCreatedAt) {
    const extra = await resolveOvernightExtraRoster({ tenantId, branchId, date, local, webhookCredentialId, exclusiveScheduleIds, leadCreatedAt });
    if (extra) return extra;
  }

  // No plantões at all → fallback to all brokers (legacy behavior). A queue
  // with explicit exclusivity is different: no active selected schedule means
  // no eligible broker, so the lead remains queued for a later retry.
  const fallbackDecision = resolveDutyFallbackDecision({
    policy: dutyFallbackPolicy,
    hasExplicitSchedule: Boolean(exclusiveScheduleIds?.length),
    hasActiveSelectedSchedule: scopedSchedules.length > 0,
  });
  if (fallbackDecision === "use_unit_roster") return { brokerIds: null, hasActiveSelectedSchedule: false, scheduleIdByBroker: new Map(), brokersStoppedByDutyCap: 0 };
  if (!scopedSchedules.length) return { brokerIds: new Set<string>(), hasActiveSelectedSchedule: false, scheduleIdByBroker: new Map(), brokersStoppedByDutyCap: 0 };

  // 2. Filter plantões by credential if the lead has a source
  const matchingScheduleIds = selectMatchingDutyScheduleIds(scopedSchedules, webhookCredentialId);

  // Plantões exist for this branch but none match the credential → no brokers eligible
  if (!matchingScheduleIds.length) return { brokerIds: new Set<string>(), hasActiveSelectedSchedule: true, scheduleIdByBroker: new Map(), brokersStoppedByDutyCap: 0 };

  // 3. Get brokers assigned to matching plantões right now
  const assignments = await db.select({
    id: schema.dutyRosterAssignments.id,
    brokerId: schema.dutyRosterAssignments.brokerId,
    scheduleId: schema.dutyRosterAssignments.scheduleId,
    dayOfWeek: schema.dutyRosterAssignments.dayOfWeek,
    startsAt: schema.dutyRosterAssignments.startsAt,
    endsAt: schema.dutyRosterAssignments.endsAt,
    pausedAt: schema.dutyRosterAssignments.pausedAt,
    validFrom: schema.dutyRosterAssignments.validFrom,
    validUntil: schema.dutyRosterAssignments.validUntil,
    branchId: schema.dutyRosterAssignments.branchId,
    dutyDate: schema.dutyRosterAssignments.dutyDate,
    attendanceMode: schema.dutyRosterAssignments.attendanceMode,
  })
    .from(schema.dutyRosterAssignments)
    .where(and(
      eq(schema.dutyRosterAssignments.tenantId, tenantId),
      eq(schema.dutyRosterAssignments.branchId, branchId),
      eq(schema.dutyRosterAssignments.dayOfWeek, local.weekday),
      eq(schema.dutyRosterAssignments.status, "active"),
      lte(schema.dutyRosterAssignments.startsAt, local.time),
      gt(schema.dutyRosterAssignments.endsAt, local.time),
      lte(schema.dutyRosterAssignments.validFrom, date),
      isNull(schema.dutyRosterAssignments.pausedAt),
      or(isNull(schema.dutyRosterAssignments.validUntil), gt(schema.dutyRosterAssignments.validUntil, date)),
      inArray(schema.dutyRosterAssignments.scheduleId, matchingScheduleIds),
    ));

  const effectiveAssignments = await resolveEffectiveDutyAssignments(tenantId, filterPausedDutyAssignmentsBeforeResolution(assignments), date);
  const manualRosterBrokerIdsBySchedule = new Map<string, string[]>();
  for (const assignment of effectiveAssignments) {
    const roster = manualRosterBrokerIdsBySchedule.get(assignment.scheduleId) ?? [];
    if (!roster.includes(assignment.brokerId)) roster.push(assignment.brokerId);
    manualRosterBrokerIdsBySchedule.set(assignment.scheduleId, roster);
  }
  const dutyDateBySchedule = new Map(scopedSchedules.map((schedule) => [
    schedule.id,
    findRunningDutySchedule([schedule], date)?.window.dutyDate ?? getSaoPauloDateKey(date),
  ]));

  // A matching plantão without escalated brokers has no eligible broker. It must
  // remain queued instead of silently falling back to the whole unit roster.
  const presence = await getPresenceEligibleAssignments({
    tenantId,
    assignments: effectiveAssignments,
    schedules: activeSchedules.filter((schedule) => matchingScheduleIds.includes(schedule.id)),
    now: date,
  });
  const eligibleBeforeCap = new Set(presence.eligibleAssignmentIds);
  const eligibleAfterCap = new Set(presence.eligibleAssignmentIds);
  const receivedBySchedule = new Map<string, Map<string, number>>();
  await Promise.all([...(dutyLeadCaps?.values() ?? [])].map(async (cap) => {
    const brokerIds = [...new Set(effectiveAssignments
      .filter((assignment) => assignment.scheduleId === cap.scheduleId && presence.eligibleAssignmentIds.has(assignment.id))
      .map((assignment) => assignment.brokerId))];
    if (brokerIds.length) receivedBySchedule.set(cap.scheduleId, await countLeadsReceivedInDuty(db, tenantId, cap, brokerIds));
  }));
  if (dutyLeadCaps?.size) {
    for (const assignment of effectiveAssignments) {
      const cap = dutyLeadCaps.get(assignment.scheduleId);
      if (cap && (receivedBySchedule.get(cap.scheduleId)?.get(assignment.brokerId) ?? 0) >= cap.limit) eligibleAfterCap.delete(assignment.id);
    }
  }
  const rotationRosterBrokerIdsBySchedule = new Map<string, string[]>();
  for (const scheduleId of new Set(effectiveAssignments.map((assignment) => assignment.scheduleId))) {
    rotationRosterBrokerIdsBySchedule.set(scheduleId, rotationArrivalOrder(effectiveAssignments
      .filter((assignment) => assignment.scheduleId === scheduleId && eligibleBeforeCap.has(assignment.id))
      .map((assignment) => ({ brokerId: assignment.brokerId, arrivedAt: presence.arrivedAtByAssignment.get(assignment.id) ?? null }))));
  }
  const brokersBeforeCap = new Set(effectiveAssignments.filter((assignment) => eligibleBeforeCap.has(assignment.id)).map((assignment) => assignment.brokerId));
  const brokersAfterCap = new Set(effectiveAssignments.filter((assignment) => eligibleAfterCap.has(assignment.id)).map((assignment) => assignment.brokerId));
  const brokersStoppedByDutyCap = [...brokersBeforeCap].filter((brokerId) => !brokersAfterCap.has(brokerId)).length;
  const scheduleIdByBroker = selectBrokerDutyScheduleIds(
    effectiveAssignments.map((assignment) => ({ id: assignment.id, brokerId: assignment.brokerId, scheduleId: assignment.scheduleId })),
    new Set(matchingScheduleIds),
    eligibleAfterCap,
    presence.confirmedPresenceAssignmentIds,
  );
  const startPresenceBySchedule = new Map<string, DutyStartPresenceCount>();
  for (const assignment of effectiveAssignments) {
    const startsAt = presence.occurrenceStartsAtByAssignment.get(assignment.id);
    if (!startsAt) continue;
    const count = startPresenceBySchedule.get(assignment.scheduleId) ?? { startsAt, confirmed: 0, pending: 0 };
    if (startsAt < count.startsAt) count.startsAt = startsAt;
    if (eligibleBeforeCap.has(assignment.id)) count.confirmed += 1;
    else if (presence.pendingAssignmentIds.has(assignment.id)) count.pending += 1;
    startPresenceBySchedule.set(assignment.scheduleId, count);
  }
  return { brokerIds: new Set(scheduleIdByBroker.keys()), hasActiveSelectedSchedule: true, scheduleIdByBroker, brokersStoppedByDutyCap, manualRosterBrokerIdsBySchedule, rotationRosterBrokerIdsBySchedule, dutyDateBySchedule, startPresenceBySchedule };
}

/**
 * Plantão extra dos leads da noite (DEC-152). Null when it does not apply (switch off, before the extra
 * start, no morning plantão of the queue today, or the lead is not from the night), so the caller keeps
 * its usual behavior. When it applies, only brokers with a confirmed extra occurrence are eligible; with
 * nobody confirmed yet the lead waits and is woken by the confirmation.
 */
async function resolveOvernightExtraRoster(input: {
  tenantId: string;
  branchId: string;
  date: Date;
  local: { weekday: number; time: string };
  webhookCredentialId?: string | null;
  exclusiveScheduleIds?: string[] | null;
  leadCreatedAt: Date;
}): Promise<RosterResolution | null> {
  const settings = await getOvernightExtraShiftSettings();
  if (!settings.enabled || input.local.time < settings.startsAt) return null;
  const db = getDatabase();
  const { tenantId, branchId, date, local } = input;

  const morningSchedules = await db.select({
    id: schema.unitDutySchedules.id,
    webhookCredentialId: schema.unitDutySchedules.webhookCredentialId,
    dayOfWeek: schema.unitDutySchedules.dayOfWeek,
    startsAt: schema.unitDutySchedules.startsAt,
    endsAt: schema.unitDutySchedules.endsAt,
    timezone: schema.unitDutySchedules.timezone,
  })
    .from(schema.unitDutySchedules)
    .where(and(
      eq(schema.unitDutySchedules.tenantId, tenantId),
      or(eq(schema.unitDutySchedules.branchId, branchId), isNull(schema.unitDutySchedules.branchId)),
      eq(schema.unitDutySchedules.dayOfWeek, local.weekday),
      eq(schema.unitDutySchedules.status, "active"),
      gt(schema.unitDutySchedules.startsAt, local.time),
      sql`${schema.unitDutySchedules.startsAt} < ${MORNING_SHIFT_STARTS_BEFORE}`,
      lte(schema.unitDutySchedules.validFrom, date),
      or(isNull(schema.unitDutySchedules.validUntil), gt(schema.unitDutySchedules.validUntil, date)),
    ));
  const inExtraWindow = morningSchedules.filter((schedule) => {
    if (input.exclusiveScheduleIds?.length && !input.exclusiveScheduleIds.includes(schedule.id)) return false;
    const occurrence = getRelevantDutyWindow(schedule, date, 6 * 60);
    const extra = occurrence ? extraShiftWindow(occurrence, schedule.timezone, settings.startsAt) : null;
    return Boolean(occurrence && extra && date >= extra.startsAt && date < extra.endsAt
      && isOvernightLead(input.leadCreatedAt, occurrence.dutyDate, schedule.timezone));
  });
  if (!inExtraWindow.length) return null;

  const matchingScheduleIds = selectMatchingDutyScheduleIds(inExtraWindow, input.webhookCredentialId);
  if (!matchingScheduleIds.length) return { brokerIds: new Set<string>(), hasActiveSelectedSchedule: true, scheduleIdByBroker: new Map(), brokersStoppedByDutyCap: 0 };

  const assignments = await db.select({
    id: schema.dutyRosterAssignments.id,
    brokerId: schema.dutyRosterAssignments.brokerId,
    scheduleId: schema.dutyRosterAssignments.scheduleId,
    dayOfWeek: schema.dutyRosterAssignments.dayOfWeek,
    startsAt: schema.dutyRosterAssignments.startsAt,
    endsAt: schema.dutyRosterAssignments.endsAt,
    validFrom: schema.dutyRosterAssignments.validFrom,
    validUntil: schema.dutyRosterAssignments.validUntil,
    branchId: schema.dutyRosterAssignments.branchId,
    dutyDate: schema.dutyRosterAssignments.dutyDate,
    attendanceMode: schema.dutyRosterAssignments.attendanceMode,
  })
    .from(schema.dutyRosterAssignments)
    .where(and(
      eq(schema.dutyRosterAssignments.tenantId, tenantId),
      eq(schema.dutyRosterAssignments.branchId, branchId),
      eq(schema.dutyRosterAssignments.dayOfWeek, local.weekday),
      eq(schema.dutyRosterAssignments.status, "active"),
      isNull(schema.dutyRosterAssignments.pausedAt),
      gt(schema.dutyRosterAssignments.startsAt, local.time),
      lte(schema.dutyRosterAssignments.validFrom, date),
      or(isNull(schema.dutyRosterAssignments.validUntil), gt(schema.dutyRosterAssignments.validUntil, date)),
      inArray(schema.dutyRosterAssignments.scheduleId, matchingScheduleIds),
    ));
  const effectiveAssignments = await resolveEffectiveDutyAssignments(tenantId, assignments, date);
  if (!effectiveAssignments.length) return { brokerIds: new Set<string>(), hasActiveSelectedSchedule: true, scheduleIdByBroker: new Map(), brokersStoppedByDutyCap: 0 };

  const timezoneBySchedule = new Map(inExtraWindow.map((schedule) => [schedule.id, schedule.timezone]));
  const confirmations = await db.select({
    assignmentId: schema.dutyPresenceConfirmations.assignmentId,
    shiftEndsAt: schema.dutyPresenceConfirmations.shiftEndsAt,
  })
    .from(schema.dutyPresenceConfirmations)
    .where(and(
      eq(schema.dutyPresenceConfirmations.tenantId, tenantId),
      inArray(schema.dutyPresenceConfirmations.assignmentId, effectiveAssignments.map((assignment) => assignment.id)),
      eq(schema.dutyPresenceConfirmations.status, "confirmed"),
      lte(schema.dutyPresenceConfirmations.shiftStartsAt, date),
      gt(schema.dutyPresenceConfirmations.shiftEndsAt, date),
    ));
  const assignmentById = new Map(effectiveAssignments.map((assignment) => [assignment.id, assignment]));
  const confirmedExtra = new Set(confirmations.flatMap((confirmation) => {
    const assignment = confirmation.assignmentId ? assignmentById.get(confirmation.assignmentId) : undefined;
    if (!assignment) return [];
    const timezone = timezoneBySchedule.get(assignment.scheduleId) ?? "America/Sao_Paulo";
    return isExtraShiftRecord({ shiftEndsAt: confirmation.shiftEndsAt, assignmentStartsAt: assignment.startsAt, timezone }) ? [assignment.id] : [];
  }));
  const scheduleIdByBroker = selectBrokerDutyScheduleIds(
    effectiveAssignments.map((assignment) => ({ id: assignment.id, brokerId: assignment.brokerId, scheduleId: assignment.scheduleId })),
    new Set(matchingScheduleIds),
    confirmedExtra,
    confirmedExtra,
  );
  return { brokerIds: new Set(scheduleIdByBroker.keys()), hasActiveSelectedSchedule: true, scheduleIdByBroker, brokersStoppedByDutyCap: 0 };
}

export async function ensureDefaultQueue(tenantId: string, branchId: string, actorId: string) {
  const db = getDatabase();
  await db.insert(schema.leadQueues).values({ id: randomUUID(), tenantId, branchId, name: "Fila geral", slug: "geral", isDefault: true, createdAt: new Date(), updatedAt: new Date() }).onConflictDoNothing();
  const [queue] = await db.select({ id: schema.leadQueues.id }).from(schema.leadQueues).where(and(eq(schema.leadQueues.tenantId, tenantId), eq(schema.leadQueues.branchId, branchId), eq(schema.leadQueues.isDefault, true), eq(schema.leadQueues.status, "active"))).orderBy(asc(schema.leadQueues.createdAt)).limit(1);
  if (!queue) throw new Error("A unidade não possui uma fila ativa. Crie uma fila para a unidade antes de enviar leads.");
  void actorId;
  return queue.id;
}

function readDistributionPolicy(value: unknown): IntelligentDistributionPolicy {
  if (!value || typeof value !== "object" || Array.isArray(value)) return defaultIntelligentDistributionPolicy;
  const raw = value as Partial<IntelligentDistributionPolicy>;
  return {
    excludedBrokerIds: Array.isArray(raw.excludedBrokerIds) ? raw.excludedBrokerIds.filter((id): id is string => typeof id === "string") : [],
    excludedBranchIds: Array.isArray(raw.excludedBranchIds) ? raw.excludedBranchIds.filter((id): id is string => typeof id === "string") : [],
    allowedBrokerIds: Array.isArray(raw.allowedBrokerIds) ? raw.allowedBrokerIds.filter((id): id is string => typeof id === "string") : [],
    allowedBranchIds: Array.isArray(raw.allowedBranchIds) ? raw.allowedBranchIds.filter((id): id is string => typeof id === "string") : [],
    allowedSourceIds: Array.isArray(raw.allowedSourceIds) ? raw.allowedSourceIds.filter((id): id is string => typeof id === "string") : [],
    holdColdLeads: raw.holdColdLeads === true,
    coldLeadRequalification: {
      enabled: raw.coldLeadRequalification?.enabled === true,
      intervalMinutes: Number.isInteger(raw.coldLeadRequalification?.intervalMinutes) ? Math.max(15, Math.min(1440, raw.coldLeadRequalification!.intervalMinutes)) : 120,
      maxAttempts: Number.isInteger(raw.coldLeadRequalification?.maxAttempts) ? Math.max(1, Math.min(10, raw.coldLeadRequalification!.maxAttempts)) : 3,
    },
    ranking: { ...defaultIntelligentDistributionPolicy.ranking, ...(raw.ranking ?? {}) },
  };
}

async function loadDistributionPolicy(tenantId: string, queueId: string | null, profileKey: string | null) {
  const scope = resolveDistributionPolicyScope(queueId, profileKey);
  const [row] = await getDatabase().select({ enabled: schema.leadDistributionPolicies.enabled, policy: schema.leadDistributionPolicies.policy })
    .from(schema.leadDistributionPolicies)
    .where(and(
      eq(schema.leadDistributionPolicies.tenantId, tenantId),
      scope.queueId
        ? eq(schema.leadDistributionPolicies.queueId, scope.queueId)
        : isNull(schema.leadDistributionPolicies.queueId),
      scope.profileKey
        ? eq(schema.leadDistributionPolicies.profileKey, scope.profileKey)
        : isNull(schema.leadDistributionPolicies.profileKey),
    ))
    .orderBy(asc(schema.leadDistributionPolicies.createdAt)).limit(1);
  return { enabled: row?.enabled ?? true, value: readDistributionPolicy(row?.policy) };
}

/** "Segurar frios" of the lead's queue; only read for a cold lead (a lead with no queue is never held). */
async function queueHoldsColdLeads(tenantId: string, queueId: string | null, qualificationStatus: string | null) {
  if (!queueId || qualificationStatus !== "cold") return false;
  return (await loadDistributionPolicy(tenantId, queueId, null)).value.holdColdLeads;
}

export async function validateCampaignQueueRoute(
  db: ReturnType<typeof getDatabase>,
  tenantId: string,
  leadId: string,
  targetQueueId: string,
): Promise<{ allowed: boolean; reason?: string }> {
  const [lead] = await db
    .select({
      id: schema.leads.id,
      metaCampaignId: schema.leads.metaCampaignId,
      sourceCampaign: schema.leads.sourceCampaign,
    })
    .from(schema.leads)
    .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, tenantId)))
    .limit(1);

  if (!lead) return { allowed: true };

  const campaignId = lead.metaCampaignId || lead.sourceCampaign;
  if (!campaignId) return { allowed: true };

  const [route] = await db
    .select({
      queueId: schema.metaCampaignQueueRoutes.queueId,
      enabled: schema.metaCampaignQueueRoutes.enabled,
    })
    .from(schema.metaCampaignQueueRoutes)
    .where(
      and(
        eq(schema.metaCampaignQueueRoutes.tenantId, tenantId),
        eq(schema.metaCampaignQueueRoutes.campaignId, campaignId),
      ),
    )
    .limit(1);

  if (route && route.enabled && route.queueId && route.queueId !== targetQueueId) {
    const [targetQueue] = await db
      .select({ name: schema.leadQueues.name })
      .from(schema.leadQueues)
      .where(and(eq(schema.leadQueues.id, targetQueueId), eq(schema.leadQueues.tenantId, tenantId)))
      .limit(1);

    return {
      allowed: false,
      reason: `Bloqueio de Regra: A campanha "${campaignId}" está vinculada exclusivamente a outra fila. Vincule a campanha à fila "${targetQueue?.name ?? "de destino"}" antes de transferir.`,
    };
  }

  return { allowed: true };
}

export async function routeLeadToBranch(context: TenantContext, leadId: string, branchId: string, reason = "Distribuição manual para unidade", overrideCampaign = false): Promise<LeadRoutingResult> {
  if (!canManage(context)) throw new AuthorizationError("Apenas Gestores e Diretores podem distribuir leads.");
  assertBranchScope(context, branchId);
  const db = getDatabase();
  const [branch] = await db.select({ id: schema.branches.id, acceptingLeads: schema.branches.acceptingLeads, status: schema.branches.status, isDistributionHub: schema.branches.isDistributionHub }).from(schema.branches).where(and(eq(schema.branches.id, branchId), eq(schema.branches.tenantId, context.tenantId))).limit(1);
  if (!branch) return { status: "failed", code: "BRANCH_NOT_ACCEPTING_LEADS" };
  if (branch.isDistributionHub && context.role !== "director") throw new AuthorizationError("Somente Diretores podem encaminhar leads para a Central de redistribuição.");
  const queueId = await ensureDefaultQueue(context.tenantId, branchId, context.userId);
  const [lead] = await db.select({ id: schema.leads.id, branchId: schema.leads.branchId, queueId: schema.leads.queueId, corretorId: schema.leads.corretorId, status: schema.leads.status, firstContactAt: schema.leads.firstContactAt, serviceStartedAt: schema.leads.serviceStartedAt, metaCampaignId: schema.leads.metaCampaignId, sourceCampaign: schema.leads.sourceCampaign, archivedAt: schema.leads.archivedAt }).from(schema.leads).where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, context.tenantId), isNull(schema.leads.deletedAt), isNull(schema.leads.archivedAt))).limit(1);
  if (!lead) return { status: "failed", code: "LEAD_NOT_FOUND" };
  // DEC-133 (Pós Venda): com a fila de origem OU de destino na Pós Venda, a
  // isenção total dispensa os bloqueios de negócio da transferência: rota de
  // campanha, exigência de unidade ativa/aceitando leads e o estado do
  // atendimento (lead em contato pode mudar de unidade). Salvaguardas de
  // identidade permanecem; a Central de redistribuição segue só para Diretor.
  const postSaleExemptQueueName = await findPostSaleExemptionQueueName({
    tenantId: context.tenantId,
    originQueueId: lead.queueId,
    targetQueueId: queueId,
  }).catch(() => null);
  const postSaleExempt = postSaleExemptQueueName !== null;
  if (!postSaleExempt && (branch.status !== "active" || (!branch.isDistributionHub && !branch.acceptingLeads))) return { status: "failed", code: "BRANCH_NOT_ACCEPTING_LEADS" };
  if (!postSaleExempt) {
    if (overrideCampaign && ["lost", "converted"].includes(lead.status)) return { status: "conflict", code: "LEAD_ALREADY_IN_SERVICE" };
    const canMovePendingAssignment = overrideCampaign || !lead.corretorId || ((lead.status === "new" || lead.status === "distributed") && !lead.firstContactAt && !lead.serviceStartedAt);
    if (!canMovePendingAssignment) return { status: "conflict", code: "LEAD_ALREADY_IN_SERVICE" };
    if (queueId && !overrideCampaign) {
      const campaignCheck = await validateCampaignQueueRoute(db, context.tenantId, leadId, queueId);
      if (!campaignCheck.allowed) {
        const campaignId = lead.metaCampaignId || lead.sourceCampaign;
        const [targetQueue] = queueId ? await db.select({ name: schema.leadQueues.name }).from(schema.leadQueues).where(and(eq(schema.leadQueues.id, queueId), eq(schema.leadQueues.tenantId, context.tenantId))).limit(1) : [];
        return { status: "campaign_conflict", campaignId: campaignId ?? "unknown", queueName: targetQueue?.name ?? null, targetBranchId: branchId };
      }
    }
  }

  const routedAt = new Date();
  const updated = await db.transaction(async (tx) => {
    const updateData: Record<string, unknown> = {
      branchId,
      corretorId: null,
      dutyScheduleId: null,
      ...(overrideCampaign ? {
        status: "distributed",
        firstContactAt: null,
        serviceStartedAt: null,
        serviceStartedBy: null,
        assignedAt: null,
        stageEnteredAt: routedAt,
      } : {}),
      distributionStatus: queueId ? "queued" : "unassigned",
      distributionOrigin: context.role === "director" ? "parent" : "unit",
      unitAssignedAt: routedAt,
      assignmentSource: context.role === "director" ? "manual_director" : "manual_manager",
      assignmentStrategy: "manual",
      distributionUpdatedAt: routedAt,
      updatedAt: routedAt,
    };
    // Só vincula fila quando existe; sem fila, o lead fica aguardando fila/unidade
    if (queueId) updateData.queueId = queueId;
    const result = await tx.update(schema.leads).set(updateData).where(and(
      eq(schema.leads.id, leadId),
      eq(schema.leads.tenantId, context.tenantId),
      isNull(schema.leads.deletedAt),
      isNull(schema.leads.archivedAt),
      overrideCampaign
        ? (lead.corretorId ? eq(schema.leads.corretorId, lead.corretorId) : isNull(schema.leads.corretorId))
        : or(isNull(schema.leads.corretorId), and(inArray(schema.leads.status, ["new", "distributed"]), isNull(schema.leads.firstContactAt), isNull(schema.leads.serviceStartedAt))),
    )).returning({ id: schema.leads.id });
    if (!result.length) return false;
    if (overrideCampaign) {
      // Explicit manual routing supersedes any pending assignment and offer.
      await tx.update(schema.leadAssignmentAttempts).set({ status: "released", releasedAt: routedAt, releaseReason: "Transferência manual para outra unidade; atendimento e SLA reiniciados." }).where(and(
        eq(schema.leadAssignmentAttempts.tenantId, context.tenantId), eq(schema.leadAssignmentAttempts.leadId, leadId), eq(schema.leadAssignmentAttempts.status, "open"),
      ));
      await tx.update(schema.leadOffers).set({ status: "CANCELLED", updatedAt: routedAt }).where(and(
        eq(schema.leadOffers.tenantId, context.tenantId), eq(schema.leadOffers.leadId, leadId), inArray(schema.leadOffers.status, ["PENDING", "SENT", "DELIVERED", "READ"]),
      ));
    }
    await tx.insert(schema.leadDistributionEvents).values({ id: randomUUID(), tenantId: context.tenantId, leadId, fromBranchId: lead.branchId, toBranchId: branchId, fromQueueId: lead.queueId, toQueueId: queueId, previousOwnerId: lead.corretorId, newOwnerId: null, action: "routed_to_unit", source: context.role === "director" ? "manual_director" : "manual_manager", strategy: "manual", reason, metadata: postSaleExempt ? { assignmentScope: "post_sale_transfer_exemption", exemptionQueueName: postSaleExemptQueueName, overrideCampaign, previousStatus: lead.status, previousFirstContactAt: lead.firstContactAt?.toISOString() ?? null, previousServiceStartedAt: lead.serviceStartedAt?.toISOString() ?? null, serviceRestarted: true } : overrideCampaign ? { assignmentScope: "manual_cross_unit_override", previousStatus: lead.status, previousFirstContactAt: lead.firstContactAt?.toISOString() ?? null, previousServiceStartedAt: lead.serviceStartedAt?.toISOString() ?? null, serviceRestarted: true } : null, actorId: context.userId, createdAt: routedAt });
    await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "lead_distribution", entidadeId: leadId, acao: postSaleExempt ? postSaleTransferAuditAction(postSaleExemptQueueName) : "lead.routed_to_unit" });
    return true;
  });
  return updated ? { status: "routed", branchId, queueId, strategy: "manual" } : { status: "conflict", code: "LEAD_ALREADY_ASSIGNED" };
}

export async function routeLeadToBranchAndAssignBroker(
  context: TenantContext,
  leadId: string,
  branchId: string,
  brokerId: string,
  reason = "Roteamento e atribuição pelo diretor",
): Promise<LeadAssignmentResult> {
  if (context.role !== "director") throw new AuthorizationError("Apenas Diretores podem rotear e atribuir em uma única operação.");
  const db = getDatabase();

  // 1. Verify branch
  const [branch] = await db
    .select({ id: schema.branches.id, acceptingLeads: schema.branches.acceptingLeads, status: schema.branches.status, isDistributionHub: schema.branches.isDistributionHub })
    .from(schema.branches)

    .where(and(eq(schema.branches.id, branchId), eq(schema.branches.tenantId, context.tenantId)))
    .limit(1);
  if (!branch)
    return { status: "conflict", leadId, reason: "A unidade não pode receber leads agora." };

  // 2. Get lead
  const [lead] = await db
    .select({ id: schema.leads.id, nome: schema.leads.nome, branchId: schema.leads.branchId, queueId: schema.leads.queueId, corretorId: schema.leads.corretorId, archivedAt: schema.leads.archivedAt })
    .from(schema.leads)
    .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, context.tenantId), isNull(schema.leads.archivedAt)))
    .limit(1);
  if (!lead) return { status: "conflict", leadId, reason: "Lead não encontrado." };
  if (lead.corretorId) return { status: "conflict", leadId, reason: "Este lead já possui um corretor." };
  // DEC-133 (Pós Venda): com origem OU destino na Pós Venda, a unidade de
  // destino não precisa estar ativa/aceitando leads (nem deixar de ser Central);
  // as salvaguardas de identidade do corretor permanecem.
  const targetQueueId = await ensureDefaultQueue(context.tenantId, branchId, context.userId);
  const postSaleExemptQueueName = await findPostSaleExemptionQueueName({
    tenantId: context.tenantId,
    originQueueId: lead.queueId,
    targetQueueId,
  }).catch(() => null);
  if (postSaleExemptQueueName === null && (branch.status !== "active" || !branch.acceptingLeads || branch.isDistributionHub))
    return { status: "conflict", leadId, reason: "A unidade não pode receber leads agora." };

  // 3. Verify broker belongs to the target branch
  const [broker] = await db
    .select({ id: schema.user.id })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
    .where(
      and(
        eq(schema.tenantMemberships.tenantId, context.tenantId),
        eq(schema.tenantMemberships.userId, brokerId),
        eq(schema.tenantMemberships.branchId, branchId),
        eq(schema.tenantMemberships.role, "broker"),
        eq(schema.tenantMemberships.jobTitle, "broker"),
        eq(schema.tenantMemberships.status, "active"),
        eq(schema.user.active, true),
        eq(schema.user.status, "active"),
      ),
    )
    .limit(1);

  if (!broker) return { status: "conflict", leadId, reason: "Corretor indisponível ou não pertence a esta unidade." };

  const queueId = targetQueueId;
  const dutyScheduleId = null;
  const assignmentEventId = randomUUID();

  const assigned = await db.transaction(async (tx) => {
    const result = await tx
      .update(schema.leads)
      .set({
        branchId,
        queueId,
        dutyScheduleId,
        corretorId: brokerId,
        status: "distributed",
        distributionStatus: "assigned",
        distributionOrigin: "parent",
        unitAssignedAt: new Date(),
        assignedAt: new Date(),
        firstContactAt: null,
        serviceStartedAt: null,
        serviceStartedBy: null,
        stageEnteredAt: new Date(),
        assignmentSource: "manual_director",
        assignmentStrategy: "manual",
        distributionUpdatedAt: new Date(),
      })
      .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, context.tenantId), isNull(schema.leads.corretorId), isNull(schema.leads.archivedAt)))
      .returning({ id: schema.leads.id });

    if (!result.length) return false;

    await tx.insert(schema.leadDistributionEvents).values({
      id: assignmentEventId,
      tenantId: context.tenantId,
      leadId,
      fromBranchId: lead.branchId,
      toBranchId: branchId,
      fromQueueId: lead.queueId,
      toQueueId: queueId,
      previousOwnerId: lead.corretorId,
      newOwnerId: brokerId,
      action: "routed_and_assigned",
      source: "manual_director",
      strategy: "manual",
      reason,
      actorId: context.userId,
      metadata: dutyScheduleId ? { dutyScheduleId } : null,
      createdAt: new Date(),
    });
    await tx.insert(schema.auditLogs).values({
      id: randomUUID(),
      userId: context.userId,
      entidade: "lead_distribution",
      entidadeId: leadId,
      acao: postSaleExemptQueueName !== null ? postSaleTransferAuditAction(postSaleExemptQueueName) : "lead.routed_and_assigned",
    });
    await enqueueLeadEffectTx(tx, {
      tenantId: context.tenantId,
      leadId,
      type: "NOTIFY_LEAD_ASSIGNED",
      idempotencyKey: `lead-assigned:${assignmentEventId}`,
      payload: { branchId, brokerId, leadName: lead.nome, isRedistribution: "false" },
    });

    return true;
  });

  if (assigned) await signalLeadOwnershipChange({ tenantId: context.tenantId, leadId, brokerIds: [brokerId, lead.corretorId] });
  return assigned
    ? { status: "assigned", leadId, brokerId, strategy: "manual" }
    : { status: "conflict", leadId, reason: "Este lead já foi atribuído. Atualize a fila." };
}

export async function assignLeadToBroker(context: TenantContext, leadId: string, brokerId: string, source?: AssignmentSource, reason = "Atribuição manual", excludeBrokerId?: string | null, targetBranchId?: string, options?: { skipBrokerWhatsApp?: boolean; requireUnassigned?: boolean; manualTransferOverride?: boolean; dutyScheduleId?: string }): Promise<LeadAssignmentResult> {
  if (!canManage(context)) throw new AuthorizationError("Apenas Gestores e Diretores podem atribuir leads.");
  const db = getDatabase();
  const [lead] = await db.select({ id: schema.leads.id, nome: schema.leads.nome, branchId: schema.leads.branchId, queueId: schema.leads.queueId, webhookCredentialId: schema.leads.webhookCredentialId, corretorId: schema.leads.corretorId, distributionOrigin: schema.leads.distributionOrigin, status: schema.leads.status, firstContactAt: schema.leads.firstContactAt, serviceStartedAt: schema.leads.serviceStartedAt, archivedAt: schema.leads.archivedAt }).from(schema.leads).where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, context.tenantId), isNull(schema.leads.archivedAt), isNull(schema.leads.deletedAt))).limit(1);
  if (!lead) return { status: "conflict", leadId, reason: "Lead não encontrado." };
  if (options?.requireUnassigned && lead.corretorId) return { status: "conflict", leadId, reason: "Esta escolha só pode ser usada em leads sem corretor." };
  if (lead.corretorId === brokerId) return { status: "conflict", leadId, reason: "O lead já está atribuído a este corretor." };
  if (!lead.branchId && !targetBranchId) return { status: "conflict", leadId, reason: "Envie o lead para uma unidade antes de atribuir um corretor." };

  // Atribuir owner preserva a fila; a rota de campanha só deve bloquear uma
  // operação que realmente transfira o lead para outra fila.
  const assignmentBranchId = targetBranchId ?? lead.branchId!;
  assertBranchScope(context, assignmentBranchId);
  // DEC-133 (Pós Venda): com origem OU destino na Pós Venda, a isenção total
  // dispensa os bloqueios de negócio na atribuição/transferência manual:
  // disponibilidade, pausa e a exigência de unidade ativa/aceitando leads.
  // Salvaguardas de identidade (vínculo ativo no tenant, conta ativa) ficam.
  // A fila padrão do destino é consultada sem criar (peek) para a decisão.
  const [originQueueName, targetDefaultQueueName] = await Promise.all([
    getQueueName(context.tenantId, lead.queueId),
    options?.manualTransferOverride ? findBranchDefaultQueueName(context.tenantId, assignmentBranchId) : Promise.resolve(null),
  ]);
  const postSaleExemptQueueName = isPostSaleQueueName(originQueueName)
    ? originQueueName
    : isPostSaleQueueName(targetDefaultQueueName)
      ? targetDefaultQueueName
      : null;
  const postSaleExempt = postSaleExemptQueueName !== null;
  // Pós Venda (2026-10-08): lead vendido/perdido também se move; o status é preservado.
  const isClosedLead = ["lost", "converted"].includes(lead.status);
  if (options?.manualTransferOverride && isClosedLead && !postSaleExempt) return { status: "conflict", leadId, reason: "Leads encerrados não podem ser reatribuídos." };
  const keepsClosedStatus = postSaleExempt && isClosedLead;
  if (options?.manualTransferOverride) {
    const [branch] = await db.select({ id: schema.branches.id, status: schema.branches.status, acceptingLeads: schema.branches.acceptingLeads, isDistributionHub: schema.branches.isDistributionHub }).from(schema.branches)
      .where(and(eq(schema.branches.id, assignmentBranchId), eq(schema.branches.tenantId, context.tenantId))).limit(1);
    if (!branch || (!postSaleExempt && (branch.status !== "active" || !branch.acceptingLeads || branch.isDistributionHub))) return { status: "conflict", leadId, reason: "A unidade de destino não está ativa e apta a receber leads." };
  }
  const assignmentQueueId = options?.manualTransferOverride
    // Unidade sem fila padrão ativa não trava a transferência manual: fica na fila atual (Vinicios, 14/11).
    ? await ensureDefaultQueue(context.tenantId, assignmentBranchId, context.userId).catch((error: unknown) => {
      if (error instanceof Error && error.message.startsWith("A unidade não possui uma fila ativa")) return lead.queueId;
      throw error;
    })
    : lead.queueId;
  const [broker] = await db.select({ id: schema.user.id, branchId: schema.tenantMemberships.branchId }).from(schema.tenantMemberships).innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id)).where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), eq(schema.tenantMemberships.userId, brokerId), postSaleExempt || options?.dutyScheduleId ? undefined : eq(schema.tenantMemberships.branchId, assignmentBranchId), eq(schema.tenantMemberships.role, "broker"), postSaleExempt || options?.dutyScheduleId ? undefined : eq(schema.tenantMemberships.jobTitle, "broker"), eq(schema.tenantMemberships.status, "active"), !postSaleExempt && !options?.manualTransferOverride && !options?.dutyScheduleId ? eq(schema.tenantMemberships.availabilityStatus, "available") : undefined, eq(schema.user.active, true), eq(schema.user.status, "active"))).limit(1);
  if (!broker) return { status: "conflict", leadId, reason: "O corretor não está elegível nesta unidade." };
  if (options?.dutyScheduleId) {
    const [roster] = await db.select({ assignmentId: schema.dutyRosterAssignments.id, legacyQueueId: schema.unitDutySchedules.queueId }).from(schema.dutyRosterAssignments)
      .innerJoin(schema.unitDutySchedules, eq(schema.unitDutySchedules.id, schema.dutyRosterAssignments.scheduleId))
      .where(and(eq(schema.dutyRosterAssignments.tenantId, context.tenantId), eq(schema.dutyRosterAssignments.scheduleId, options.dutyScheduleId), eq(schema.dutyRosterAssignments.brokerId, brokerId), eq(schema.dutyRosterAssignments.status, "active"), eq(schema.unitDutySchedules.tenantId, context.tenantId), eq(schema.unitDutySchedules.status, "active"))).limit(1);
    const [linkedQueue] = lead.queueId ? await db.select({ id: schema.leadQueues.id }).from(schema.leadQueues).where(and(eq(schema.leadQueues.id, lead.queueId), eq(schema.leadQueues.tenantId, context.tenantId), isNull(schema.leadQueues.deletedAt), or(eq(schema.leadQueues.exclusiveDutyScheduleId, options.dutyScheduleId), sql`${schema.leadQueues.exclusiveDutyScheduleIds} @> ${JSON.stringify([options.dutyScheduleId])}::jsonb`))).limit(1) : [];
    if (!roster) return { status: "conflict", leadId, reason: "Corretor fora da escala." };
    if (!linkedQueue && roster.legacyQueueId !== lead.queueId) return { status: "conflict", leadId, reason: "A fila não está vinculada ao plantão." };
  }
  const activeDutyRoster = !options?.manualTransferOverride && !postSaleExempt && assignmentQueueId ? await getActiveQueueDutyRoster({ tenantId: context.tenantId, queueId: assignmentQueueId, webhookCredentialId: lead.webhookCredentialId, respectDutyCap: false, includePaused: true }) : null;
  // Todo lead enviado manualmente conta em "leads recebidos no plantão" do
  // corretor (regra do Vinicios, 21/10), inclusive Pós Venda e transferência
  // em lote; só a transferência de lead já encerrado (Pós Venda) não é recebimento.
  const dutyScheduleId = options?.dutyScheduleId
    ?? (options?.manualTransferOverride ? null : activeDutyRoster?.brokers.find((candidate) => candidate.id === brokerId)?.scheduleId)
    ?? (keepsClosedStatus ? null : await findBrokerRunningDutyScheduleId({ tenantId: context.tenantId, brokerId, leadBranchId: assignmentBranchId }));
  if (excludeBrokerId && brokerId === excludeBrokerId) return { status: "conflict", leadId, reason: "O corretor que perdeu o SLA não pode receber este lead novamente." };
  const [tenantPolicy] = await db.select({ feedbackRequiredEnabled: schema.tenants.feedbackRequiredEnabled, feedbackGraceMinutes: schema.tenants.feedbackGraceMinutes, slaFirstContactMinutes: schema.tenants.slaFirstContactMinutes }).from(schema.tenants).where(eq(schema.tenants.id, context.tenantId)).limit(1);
  const assignedAt = new Date();
  const assignmentEventId = randomUUID();
  const feedbackDueAt = new Date(assignedAt.getTime() + ((Number.parseInt(tenantPolicy?.slaFirstContactMinutes ?? "15", 10) || 15) + (Number.parseInt(tenantPolicy?.feedbackGraceMinutes ?? "5", 10) || 5)) * 60_000);
  const assigned = await db.transaction(async (tx) => {
    const result = await tx.update(schema.leads).set({ branchId: assignmentBranchId, queueId: assignmentQueueId, corretorId: brokerId, dutyScheduleId, ...(keepsClosedStatus ? {} : { status: "distributed" as const }), distributionStatus: "assigned", distributionOrigin: source === "manual_director" ? "parent" : source === "manual_manager" ? "unit" : lead.distributionOrigin ?? (context.role === "director" ? "parent" : "unit"), assignedAt, assignmentSource: source ?? (context.role === "director" ? "manual_director" : "manual_manager"), assignmentStrategy: "manual", distributionUpdatedAt: assignedAt, ...(keepsClosedStatus ? {} : { firstContactAt: null, serviceStartedAt: null, serviceStartedBy: null, stageEnteredAt: assignedAt, motivoPerda: null }) }).where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, context.tenantId), isNull(schema.leads.archivedAt), lead.corretorId ? eq(schema.leads.corretorId, lead.corretorId) : isNull(schema.leads.corretorId))).returning({ id: schema.leads.id });
    if (!result.length) return false;
    if (options?.manualTransferOverride) await tx.update(schema.leadAssignmentAttempts).set({ status: "released", releasedAt: assignedAt, releaseReason: "Transferência manual entre unidade e corretor; atendimento reiniciado." }).where(and(
      eq(schema.leadAssignmentAttempts.tenantId, context.tenantId), eq(schema.leadAssignmentAttempts.leadId, leadId), eq(schema.leadAssignmentAttempts.status, "open"),
    ));
    if (options?.manualTransferOverride) await tx.update(schema.leadOffers).set({ status: "CANCELLED", updatedAt: assignedAt }).where(and(
      eq(schema.leadOffers.tenantId, context.tenantId), eq(schema.leadOffers.leadId, leadId), inArray(schema.leadOffers.status, ["PENDING", "SENT", "DELIVERED", "READ"]),
    ));
    if (tenantPolicy?.feedbackRequiredEnabled !== false && !keepsClosedStatus) {
      const [attemptCount] = await tx.select({ total: count(schema.leadAssignmentAttempts.id) }).from(schema.leadAssignmentAttempts).where(and(eq(schema.leadAssignmentAttempts.tenantId, context.tenantId), eq(schema.leadAssignmentAttempts.leadId, leadId)));
      await tx.insert(schema.leadAssignmentAttempts).values({ id: randomUUID(), tenantId: context.tenantId, leadId, brokerId, dutyScheduleId, sequence: Number(attemptCount?.total ?? 0) + 1, assignedAt, feedbackDueAt, status: "open", createdAt: assignedAt });
    }
    await tx.insert(schema.leadDistributionEvents).values({ id: assignmentEventId, tenantId: context.tenantId, leadId, fromBranchId: lead.branchId, toBranchId: assignmentBranchId, fromQueueId: lead.queueId, toQueueId: assignmentQueueId, previousOwnerId: lead.corretorId, newOwnerId: brokerId, action: "assigned", source: source ?? "manual_manager", strategy: "manual", reason, actorId: context.userId, metadata: postSaleExempt ? { assignmentScope: "post_sale_transfer_exemption", exemptionQueueName: postSaleExemptQueueName, manualTransferOverride: Boolean(options?.manualTransferOverride), previousStatus: lead.status, previousFirstContactAt: lead.firstContactAt?.toISOString() ?? null, previousServiceStartedAt: lead.serviceStartedAt?.toISOString() ?? null, serviceRestarted: !keepsClosedStatus } : options?.manualTransferOverride ? { assignmentScope: "manual_cross_unit_override", previousStatus: lead.status, previousFirstContactAt: lead.firstContactAt?.toISOString() ?? null, previousServiceStartedAt: lead.serviceStartedAt?.toISOString() ?? null, serviceRestarted: true } : dutyScheduleId ? { dutyScheduleId } : null, createdAt: assignedAt });
    await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "lead_distribution", entidadeId: leadId, acao: postSaleExempt ? postSaleTransferAuditAction(postSaleExemptQueueName) : "lead.assigned" });
    await enqueueLeadEffectTx(tx, {
      tenantId: context.tenantId,
      leadId,
      type: "NOTIFY_LEAD_ASSIGNED",
      idempotencyKey: `lead-assigned:${assignmentEventId}`,
      payload: {
        branchId: assignmentBranchId,
        brokerId,
        leadName: lead.nome,
        isRedistribution: lead.corretorId ? "true" : "false",
        ...(options?.skipBrokerWhatsApp ? { skipBrokerWhatsapp: "true" } : {}),
      },
    });
    return true;
  });
  if (assigned) await signalLeadOwnershipChange({ tenantId: context.tenantId, leadId, brokerIds: [brokerId, lead.corretorId] });
  return assigned
    ? { status: "assigned", leadId, brokerId, strategy: "manual" }
    : { status: "conflict", leadId, reason: "Este lead já foi atribuído. Atualize a fila." };
}

/**
 * Automatic distribution only takes leads created from this moment on: older
 * ones (before 02/10/2026) were held for manual assignment and should not
 * flood the brokers. Change it with the system setting
 * distribution_auto_min_created_at (ISO date; "off" removes the cut).
 */
const DEFAULT_AUTO_DISTRIBUTION_START = "2026-10-02T00:00:00-03:00";
const AUTO_DISTRIBUTION_START_LABEL = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

async function getAutoDistributionStart(): Promise<Date | null> {
  const configured = (await getSystemSetting("distribution_auto_min_created_at"))?.trim();
  if (configured === "off") return null;
  const value = new Date(configured || DEFAULT_AUTO_DISTRIBUTION_START);
  return Number.isNaN(value.getTime()) ? new Date(DEFAULT_AUTO_DISTRIBUTION_START) : value;
}

export async function processQueuedLead(
  context: TenantContext,
  leadId: string,
  excludeBrokerId?: string | null,
  fallbackDepth = 0,
  stepMemoInput?: DistributionStepMemo,
): Promise<LeadAssignmentResult> {
  if (!canManage(context)) throw new AuthorizationError("Você não pode executar a distribuição automática.");
  // Every re-evaluation inside one pass (contingency queue, a new offer cycle, a broker with no offer created)
  // counts here (27/11/2026). Before, the last two started again at 0 and excluded only the latest broker,
  // so two brokers without a created offer alternated for up to 6 minutes per lead, holding the job queue.
  if (fallbackDepth > 3) return { status: "queued", leadId, reason: "A distribuição reavaliou este lead várias vezes nesta rodada; tenta de novo em instantes.", retryAt: new Date(Date.now() + 60_000) };
  const stepMemo = stepMemoInput ?? createDistributionStepMemo<RosterResolution>();
  traceLeadStep(leadId, `start:${fallbackDepth}`);
  const db = getDatabase();
  const [lead] = await db.select({
    id: schema.leads.id,
    nome: schema.leads.nome,
    telefone: schema.leads.telefone,
    branchId: schema.leads.branchId,
    queueId: schema.leads.queueId,
    webhookCredentialId: schema.leads.webhookCredentialId,
    qualificationProfileKey: schema.leads.qualificationProfileKey,
    qualificationState: schema.leads.qualificationState,
    qualificationStatus: schema.leads.qualificationStatus,
    tipo: schema.leads.tipo,
    origem: schema.leads.origem,
    sourceChannel: schema.leads.sourceChannel,
    formData: schema.leads.formData,
    distributionUpdatedAt: schema.leads.distributionUpdatedAt,
    distributionRemovedAt: schema.leads.distributionRemovedAt,
    distributionStatus: schema.leads.distributionStatus,
    corretorId: schema.leads.corretorId,
    assignmentSource: schema.leads.assignmentSource,
    status: schema.leads.status,
    firstContactAt: schema.leads.firstContactAt,
    serviceStartedAt: schema.leads.serviceStartedAt,
    deletedAt: schema.leads.deletedAt,
    archivedAt: schema.leads.archivedAt,
    createdAt: schema.leads.createdAt,
  }).from(schema.leads).where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, context.tenantId))).limit(1);
  if (!lead) return { status: "queued", leadId, reason: "Lead não encontrado." };
  // Call Âncora: o lead reservado para uma ligação não é entregue a ninguém até a reserva acabar.
  {
    const { isLeadHeldByCallAncora, CALL_ANCORA_HOLD_REASON } = await import("@/features/call-ancora/cold-base");
    if (isLeadHeldByCallAncora(context.tenantId, leadId)) {
      return { status: "queued", leadId, reason: CALL_ANCORA_HOLD_REASON, retryAt: new Date(Date.now() + 10 * 60_000) };
    }
  }
  // Leads older than the cut-off stay for manual assignment; everything from
  // it on is handed out automatically (setting distribution_auto_min_created_at).
  traceLeadStep(leadId, "load_lead");
  const autoFrom = await getAutoDistributionStart();
  if (autoFrom && lead.createdAt < autoFrom) {
    return { status: "queued", leadId, reason: `Lead anterior a ${AUTO_DISTRIBUTION_START_LABEL.format(autoFrom)}: fica para atribuição manual.` };
  }
  if (lead.distributionRemovedAt && !lead.corretorId) {
    return { status: "manual_required", leadId, reason: "Lead removido da distribuição; só uma atribuição manual o leva a um corretor." };
  }
  if (lead.distributionStatus === "manual_hold") {
    return { status: "manual_required", leadId, reason: "A atribuição foi removida manualmente; o lead aguarda uma nova ação manual." };
  }
  // Venda Automatizada (DEC-182): enquanto a negociação está aberta, só o gestor entrega o lead.
  const { isLeadInActiveAutoSale } = await import("@/features/auto-sale/repository");
  if (await isLeadInActiveAutoSale(context.tenantId, leadId)) {
    return { status: "manual_required", leadId, reason: "Lead na Venda Automatizada: só o gestor entrega a um corretor." };
  }
  // Venda Automatizada aguardando o próximo quente: captura antes de oferecer a qualquer corretor.
  if (lead.qualificationStatus === "hot" && !lead.corretorId) {
    const { tryCaptureHotLead } = await import("@/features/auto-sale/watch");
    if (await tryCaptureHotLead(context.tenantId, leadId)) {
      return { status: "manual_required", leadId, reason: "Lead quente capturado pela Venda Automatizada." };
    }
  }
  const qualificationHoldReason = automaticDistributionHoldReason(lead.qualificationStatus, lead.qualificationState, await queueHoldsColdLeads(context.tenantId, lead.queueId, lead.qualificationStatus));
  if (qualificationHoldReason) {
    return { status: "manual_required", leadId, reason: qualificationHoldReason };
  }
  if (lead.deletedAt || lead.archivedAt || !["new", "distributed", "in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply"].includes(lead.status)) {
    return { status: "manual_required", leadId, reason: "Lead inativo; distribuição bloqueada." };
  }
  if (lead.corretorId && (lead.firstContactAt || lead.serviceStartedAt || !["new", "distributed"].includes(lead.status))) {
    return { status: "manual_required", leadId, reason: "Atendimento já iniciado; a atribuição atual está protegida contra redistribuição automática." };
  }
  if (lead.assignmentSource === "manual_offer" && lead.corretorId) {
    const [manualOffer] = await db.select({ brokerId: schema.leadOffers.brokerId, expiresAt: schema.leadOffers.expiresAt })
      .from(schema.leadOffers).where(and(
        eq(schema.leadOffers.tenantId, context.tenantId),
        eq(schema.leadOffers.leadId, leadId),
        eq(schema.leadOffers.brokerId, lead.corretorId),
        inArray(schema.leadOffers.status, ["PENDING", "SENT", "DELIVERED", "READ"]),
        gt(schema.leadOffers.expiresAt, new Date()),
      )).limit(1);
    if (manualOffer) return {
      status: "offered",
      leadId,
      brokerId: manualOffer.brokerId,
      expiresAt: manualOffer.expiresAt,
      reason: "Oferta manual aguardando resposta do corretor.",
    };
  }
  // Synthetic records created from internal/team WhatsApp messages are not
  // customer leads and must never enter the broker offer cycle.
  if (/^Lead WhatsApp\s*\(/i.test(lead.nome?.trim() ?? "")) {
    return { status: "manual_required", leadId, reason: "Mensagem interna sem lead válido; distribuição ignorada." };
  }
  const canRotateCurrentOwner = canRotateProvisionalLeadOwner({
    corretorId: lead.corretorId,
    assignmentSource: lead.assignmentSource,
    excludeBrokerId,
    status: lead.status,
    firstContactAt: lead.firstContactAt,
    serviceStartedAt: lead.serviceStartedAt,
  });
  if (lead.corretorId && !canRotateCurrentOwner) {
    return { status: "conflict", leadId, reason: "Lead já possui corretor confirmado." };
  }
  // Pós-venda (24/11): o lead tirado de um corretor por falta de contato nunca volta para ele.
  // O evento "returned_to_queue" de origem "post_sale" guarda o corretor antigo; vale por 30 dias.
  // Mesma regra para o vigia "Ninguém fica sem resposta" (origem "customer_waiting", 27/11).
  if (!excludeBrokerId && !lead.corretorId && lead.assignmentSource === "redistribution") {
    const [handoff] = await db.select({ previousOwnerId: schema.leadDistributionEvents.previousOwnerId })
      .from(schema.leadDistributionEvents)
      .where(and(
        eq(schema.leadDistributionEvents.tenantId, context.tenantId),
        eq(schema.leadDistributionEvents.leadId, leadId),
        inArray(schema.leadDistributionEvents.source, ["post_sale", "customer_waiting"]),
        eq(schema.leadDistributionEvents.action, "returned_to_queue"),
        gte(schema.leadDistributionEvents.createdAt, new Date(Date.now() - 30 * 86_400_000)),
      ))
      .orderBy(desc(schema.leadDistributionEvents.createdAt))
      .limit(1);
    if (handoff?.previousOwnerId) excludeBrokerId = handoff.previousOwnerId;
  }
  const brokerToExclude = excludeBrokerId ?? (lead.assignmentSource === "automatic_offer" || lead.assignmentSource === "manual_offer" ? lead.corretorId : null);
  if (isHeldByRunningQualification(lead.qualificationStatus, lead.qualificationState, await isHotLeadEarlyDistributionEnabled())) {
    return { status: "queued", leadId, reason: "O lead está em processo de qualificação por IA e aguarda a finalização ou tempo limite para ser distribuído." };
  }
  // Regra de DDD (Matriz de Roteamento): each situation — valid DDD, invalid
  // DDD, no identifiable DDD — may send the lead to a configured queue before
  // any offer. Idempotent: once in that queue the lead is not moved again.
  const sourceQueueId = lead.queueId;
  // Queue-level holdColdLeads stays active when the rest of distribution policy is paused.
  if (sourceQueueId && shouldHoldColdLead(lead.qualificationStatus, (await loadDistributionPolicy(context.tenantId, sourceQueueId, null)).value.holdColdLeads)) {
    return { status: "queued", leadId, reason: COLD_HELD_BY_QUEUE_REASON };
  }
  // Lead empresa (tipo PJ/PME, pelo anúncio ou pela qualificação da IA) numa
  // fila PF/Premium vai para a fila PME antes de qualquer oferta (Vinicios, 16/10).
  const isCompanyLead = isCompanyLeadType(lead.tipo);
  const pmeQueue = isCompanyLead ? await resolvePmeQueueFor(context.tenantId, lead.queueId) : null;
  if (pmeQueue) {
    const previousQueueId = lead.queueId;
    const routedAt = new Date();
    const moved = await db.transaction(async (tx) => {
      const [updated] = await tx.update(schema.leads).set({ queueId: pmeQueue.id, distributionUpdatedAt: routedAt, updatedAt: routedAt })
        .where(and(
          eq(schema.leads.id, leadId),
          eq(schema.leads.tenantId, context.tenantId),
          previousQueueId ? eq(schema.leads.queueId, previousQueueId) : isNull(schema.leads.queueId),
        ))
        .returning({ id: schema.leads.id });
      if (!updated) return false;
      await tx.insert(schema.leadDistributionEvents).values({ id: randomUUID(), tenantId: context.tenantId, leadId, fromBranchId: lead.branchId, toBranchId: lead.branchId, fromQueueId: previousQueueId, toQueueId: pmeQueue.id, action: "company_pme_routed", source: "company_rule", strategy: "automatic", reason: `Lead é empresa (tipo ${lead.tipo}): vai para a fila ${pmeQueue.name}.`, actorId: context.userId, createdAt: routedAt });
      return true;
    });
    if (moved) lead.queueId = pmeQueue.id;
  }
  const dddDecision = decideDddRouting(await getDddRoutingSettings(context.tenantId), lead.telefone);
  if (dddDecision?.queueId && dddDecision.queueId !== lead.queueId) {
    const [dddQueue] = await db.select({ id: schema.leadQueues.id, name: schema.leadQueues.name }).from(schema.leadQueues)
      .where(and(eq(schema.leadQueues.id, dddDecision.queueId), eq(schema.leadQueues.tenantId, context.tenantId), eq(schema.leadQueues.status, "active")))
      .limit(1);
    // A regra de DDD não devolve um lead empresa para uma fila PF/Premium.
    if (dddQueue && !(isCompanyLead && isPersonQueueName(dddQueue.name))) {
      const previousQueueId = lead.queueId;
      const routedAt = new Date();
      const moved = await db.transaction(async (tx) => {
        const [updated] = await tx.update(schema.leads).set({ queueId: dddQueue.id, distributionUpdatedAt: routedAt, updatedAt: routedAt })
          .where(and(
            eq(schema.leads.id, leadId),
            eq(schema.leads.tenantId, context.tenantId),
            previousQueueId ? eq(schema.leads.queueId, previousQueueId) : isNull(schema.leads.queueId),
          ))
          .returning({ id: schema.leads.id });
        if (!updated) return false;
        await tx.insert(schema.leadDistributionEvents).values({ id: randomUUID(), tenantId: context.tenantId, leadId, fromBranchId: lead.branchId, toBranchId: lead.branchId, fromQueueId: previousQueueId, toQueueId: dddQueue.id, action: "ddd_routed", source: "ddd_rule", strategy: "automatic", reason: `${DDD_OUTCOME_LABELS[dddDecision.outcome]}: ${dddDecision.reason}.`, actorId: context.userId, createdAt: routedAt });
        return true;
      });
      if (moved) lead.queueId = dddQueue.id;
    }
  }
  if (lead.queueId && lead.queueId !== sourceQueueId && shouldHoldColdLead(lead.qualificationStatus, (await loadDistributionPolicy(context.tenantId, lead.queueId, null)).value.holdColdLeads)) {
    return { status: "queued", leadId, reason: COLD_HELD_BY_QUEUE_REASON };
  }
  // Leads Frios: a lead goes to a broker only from 9h of the day it turns 2 days old (23/10).
  if (lead.queueId) {
    const { coldAgeReleaseHold } = await import("./cold-age-release");
    const coldHold = await coldAgeReleaseHold(context.tenantId, lead.queueId, lead.createdAt);
    if (coldHold) return { status: "queued", leadId, reason: coldHold.reason, retryAt: coldHold.retryAt };
  }
  const [queue] = lead.queueId ? await db.select({ branchId: schema.leadQueues.branchId, strategy: schema.leadQueues.assignmentStrategy, mode: schema.leadQueues.assignmentMode, capacityEnabled: schema.leadQueues.capacityEnabled, capacity: schema.leadQueues.capacityPerBroker, offerIntervalMinutes: schema.leadQueues.offerIntervalMinutes, maxPendingOffers: schema.leadQueues.maxPendingOffersPerBroker, exclusiveDutyScheduleId: schema.leadQueues.exclusiveDutyScheduleId, exclusiveDutyScheduleIds: schema.leadQueues.exclusiveDutyScheduleIds, dutyFallbackPolicy: schema.leadQueues.dutyFallbackPolicy, dutyFallbackQueueId: schema.leadQueues.dutyFallbackQueueId }).from(schema.leadQueues).where(and(eq(schema.leadQueues.id, lead.queueId), eq(schema.leadQueues.tenantId, context.tenantId), eq(schema.leadQueues.status, "active"))).limit(1) : [];
  if (lead.queueId && !queue) {
    const staleQueueId = lead.queueId;
    const repairedAt = new Date();
    await db.transaction(async (tx) => {
      await tx.update(schema.leads).set({ queueId: null, distributionUpdatedAt: repairedAt, updatedAt: repairedAt })
        .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, context.tenantId), eq(schema.leads.queueId, staleQueueId)));
      await tx.insert(schema.leadDistributionEvents).values({ id: randomUUID(), tenantId: context.tenantId, leadId, fromBranchId: lead.branchId, toBranchId: lead.branchId, fromQueueId: staleQueueId, toQueueId: null, action: "inactive_queue_repaired", source: "system_recovery", strategy: "automatic", reason: "Fila inativa removida para permitir recuperação automática.", actorId: context.userId, createdAt: repairedAt });
      await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "lead_distribution", entidadeId: leadId, acao: "lead.inactive_queue_repaired" });
    });
    lead.queueId = null;
  }
  if (queue?.mode === "manual") return { status: "queued", leadId, reason: "A fila está em modo manual." };
  if (queue?.branchId) {
    if (lead.branchId && queue.branchId !== lead.branchId) return { status: "queued", leadId, reason: "A fila configurada pertence a outra unidade." };
    assertBranchScope(context, queue.branchId);
  }
  traceLeadStep(leadId, "policy");
  const intelligentPolicy = await loadDistributionPolicy(context.tenantId, lead.queueId, lead.qualificationProfileKey);
  if (!intelligentPolicy.enabled) {
    return { status: "queued", leadId, reason: "A política de distribuição está pausada para esta fila." };
  }
  const allowedSourceIds = intelligentPolicy.value.allowedSourceIds ?? [];
  if (allowedSourceIds.length) {
    const source = normalizeQueueSource(lead.sourceChannel, lead.origem, Boolean(lead.webhookCredentialId));
    if (!allowedSourceIds.includes(source)) {
      return { status: "queued", leadId, reason: `A origem ${source} não está habilitada nesta fila.` };
    }
  }
  if (queue?.branchId && intelligentPolicy.value.excludedBranchIds.includes(queue.branchId)) {
    return { status: "queued", leadId, reason: "A política de distribuição está pausada para esta unidade." };
  }
  const policyBranchIds = (intelligentPolicy.value.allowedBranchIds ?? [])
    .filter((branchId) => !intelligentPolicy.value.excludedBranchIds.includes(branchId));
  // An unbound queue with no allow-list means “todas as unidades”. Do not
  // collapse that scope to the lead's current unit; the tenant-wide selector
  // below will choose the least-loaded eligible unit in rotation.
  const configuredBranchIds = resolveQueueCandidateBranchIds({
    queueBranchId: queue?.branchId ?? null,
    allowedBranchIds: policyBranchIds,
    leadBranchId: queue?.branchId || policyBranchIds.length ? lead.branchId : null,
  });
  let requestedBranchIds = context.role === "manager" && context.branchId
    ? configuredBranchIds.filter((branchId) => isContextUnit(context, branchId))
    : configuredBranchIds;
  if (!requestedBranchIds.length) {
    if (context.role === "manager" && context.branchId) {
      requestedBranchIds.push(context.branchId);
    }
  }
  let balanceAcrossBranches = requestedBranchIds.length === 0 || requestedBranchIds.length > 1;
  // In a duty-exclusive queue the plantão rule prevails: an escalado receives
  // even when their unit's "distribuição automática" is off (that switch only
  // governs the unit's own, non-plantão distribution).
  const dutyExclusiveQueue = Boolean(queue?.exclusiveDutyScheduleIds?.length || queue?.exclusiveDutyScheduleId);
  if (!requestedBranchIds.length) {
    const tenantWideBranches = await db.select({ id: schema.branches.id })
      .from(schema.branches)
      .where(and(
        eq(schema.branches.tenantId, context.tenantId),
        eq(schema.branches.status, "active"),
        // Plantão-exclusive: every active unit, the ones off automatic distribution only through their escalados.
        dutyExclusiveQueue ? undefined : eq(schema.branches.acceptingLeads, true),
        dutyExclusiveQueue ? undefined : eq(schema.branches.autoDistribute, true),
        dutyExclusiveQueue ? undefined : eq(schema.branches.isDistributionHub, false),
        intelligentPolicy.value.excludedBranchIds.length
          ? not(inArray(schema.branches.id, intelligentPolicy.value.excludedBranchIds))
          : undefined,
      ));
    requestedBranchIds = tenantWideBranches.map((branch) => branch.id);
    balanceAcrossBranches = requestedBranchIds.length > 1;
  }
  const activeBranches = await db.select({ id: schema.branches.id, status: schema.branches.status, acceptingLeads: schema.branches.acceptingLeads, autoDistribute: schema.branches.autoDistribute, isDistributionHub: schema.branches.isDistributionHub }).from(schema.branches).where(and(eq(schema.branches.tenantId, context.tenantId), inArray(schema.branches.id, requestedBranchIds)));
  const configuredTargetBranchId = queue?.branchId ?? lead.branchId;
  const branchToActivate = configuredTargetBranchId
    ? activeBranches.find((branch) => branch.id === configuredTargetBranchId && branch.status === "active" && branch.acceptingLeads && !branch.isDistributionHub && !branch.autoDistribute)
    : null;
  if (branchToActivate) {
    await db.transaction(async (tx) => {
      await tx.update(schema.branches).set({ autoDistribute: true, updatedAt: new Date() })
        .where(and(eq(schema.branches.id, branchToActivate.id), eq(schema.branches.tenantId, context.tenantId)));
      await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "branch", entidadeId: branchToActivate.id, acao: "branch.auto_distribution_enabled_by_intake" });
    });
    branchToActivate.autoDistribute = true;
  }
  let targetBranchIds = activeBranches
    .filter((branch) => isAutomaticDistributionBranch(branch) || (dutyExclusiveQueue && isPlantaoOnlyBranch(branch)))
    .map((branch) => branch.id);
  // Units off automatic distribution (switch off, not taking leads, or the hub) only take part
  // through the plantão: there, just the escalados of a running plantão are eligible (never the
  // whole unit, e.g. when no plantão is running and the unit roster applies).
  const rosterOnlyBranchIds = new Set(dutyExclusiveQueue ? activeBranches.filter(isPlantaoOnlyBranch).map((branch) => branch.id) : []);
  if (!targetBranchIds.length) {
    return { status: "queued", leadId, reason: "Nenhuma unidade elegível está ativa para esta fila." };
  }
  const allowedBrokerSet = intelligentPolicy.value.allowedBrokerIds?.length ? new Set(intelligentPolicy.value.allowedBrokerIds) : null;
  const exclusiveScheduleIds = queue?.exclusiveDutyScheduleIds?.length
    ? queue.exclusiveDutyScheduleIds
    : queue?.exclusiveDutyScheduleId
      ? [queue.exclusiveDutyScheduleId]
      : null;

  // Duty-exclusive queues only distribute what belongs to the occurrence
  // currently running: a lead that arrived before it started (still queued
  // from an earlier, already-closed occurrence that never got to it) is not
  // swept into today's roster just because capacity freed up later — it sits
  // out of automatic distribution entirely until someone assigns it by hand.
  // Per-plantão cap on leads each broker receives in the running occurrence.
  const dutyLeadCaps = new Map<string, DutyLeadCap>();
  if (exclusiveScheduleIds?.length) {
    const dutySchedules = await db.select({
      id: schema.unitDutySchedules.id,
      maxLeadsPerBroker: schema.unitDutySchedules.maxLeadsPerBroker,
      dayOfWeek: schema.unitDutySchedules.dayOfWeek,
      startsAt: schema.unitDutySchedules.startsAt,
      endsAt: schema.unitDutySchedules.endsAt,
      timezone: schema.unitDutySchedules.timezone,
      status: schema.unitDutySchedules.status,
      validFrom: schema.unitDutySchedules.validFrom,
      validUntil: schema.unitDutySchedules.validUntil,
    }).from(schema.unitDutySchedules).where(and(
      eq(schema.unitDutySchedules.tenantId, context.tenantId),
      inArray(schema.unitDutySchedules.id, exclusiveScheduleIds),
    ));
    const activeNow = new Date();
    // Only the plantão valid today: next Monday's (same weekday and hours,
    // maybe with a different cap) is not the one running now.
    const running = findRunningDutySchedule(dutySchedules, activeNow);
    const activeSchedule = running?.schedule;
    if (activeSchedule) {
      // Any lead waiting in the queue goes to a broker, in order of importance
      // (hot, warm, cold; oldest first) — a lead that arrived before this
      // plantão's window is no longer held for manual assignment.
      const occurrence = running.window;
      if (activeSchedule.maxLeadsPerBroker) {
        dutyLeadCaps.set(activeSchedule.id, { scheduleId: activeSchedule.id, limit: activeSchedule.maxLeadsPerBroker, startsAt: occurrence.startsAt, endsAt: occurrence.endsAt });
      }
    }
    for (const schedule of dutySchedules) {
      const occurrence = findRunningDutySchedule([schedule], activeNow)?.window;
      if (occurrence && schedule.maxLeadsPerBroker) dutyLeadCaps.set(schedule.id, { scheduleId: schedule.id, limit: schedule.maxLeadsPerBroker, startsAt: occurrence.startsAt, endsAt: occurrence.endsAt });
    }
  }
  let brokersStoppedByDutyCap = 0;

  const loadEligibleBrokers = async (branchIds: string[]) => {
    traceLeadStep(leadId, "roster");
    const rosterResults = await Promise.all(branchIds.map(async (branchId) => {
      // One processQueuedLead step uses one roster snapshot; only the no-channel re-entry shares it.
      const result = await stepMemo.rosters(branchId, () => getRosterBrokerIds(
        context.tenantId,
        branchId,
        new Date(),
        lead.webhookCredentialId,
        exclusiveScheduleIds,
        (queue?.dutyFallbackPolicy as DutyFallbackPolicy | undefined) ?? (exclusiveScheduleIds?.length ? "wait_next_duty" : "unit_roster"),
        dutyLeadCaps,
        lead.createdAt,
      ));
      return [branchId, result] as const;
    }));
    // A broker on the plantão receives its leads whatever unit their membership
    // is in (22/10, case Kelven: escalado e confirmado no PRESENCIAL TARDE de
    // outra unidade, never offered a lead). The plantão's unit is theirs here.
    const plantaoBranchOf = new Map<string, string>();
    for (const [branchId, result] of rosterResults) {
      for (const brokerId of result.brokerIds ?? []) if (!plantaoBranchOf.has(brokerId)) plantaoBranchOf.set(brokerId, branchId);
    }
    // When every unit resolved to a plantão roster, only rostered brokers can
    // pass the filter below, so load just those instead of the whole unit
    // (egress 16/11: ~217 rows per step, ~160k steps a day). Same result.
    const rosterOnlyLoad = rosterResults.every(([, result]) => result.brokerIds !== null);
    const membershipBrokers = rosterOnlyLoad && !plantaoBranchOf.size ? [] : await db
      .select({
        id: schema.user.id,
        branchId: schema.tenantMemberships.branchId,
        createdAt: schema.user.createdAt,
      })
      .from(schema.tenantMemberships)
      .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
      .innerJoin(
        schema.brokerProfiles,
        and(
          eq(schema.brokerProfiles.userId, schema.user.id),
          eq(schema.brokerProfiles.tenantId, context.tenantId),
          isNotNull(schema.brokerProfiles.phone),
        ),
      )
      .where(and(
        eq(schema.tenantMemberships.tenantId, context.tenantId),
        rosterOnlyLoad
          ? inArray(schema.user.id, [...plantaoBranchOf.keys()])
          : plantaoBranchOf.size
            ? or(inArray(schema.tenantMemberships.branchId, branchIds), inArray(schema.user.id, [...plantaoBranchOf.keys()]))
            : inArray(schema.tenantMemberships.branchId, branchIds),
        eq(schema.tenantMemberships.role, "broker"),
        eq(schema.tenantMemberships.status, "active"),
        eq(schema.tenantMemberships.availabilityStatus, "available"),
        eq(schema.user.active, true),
        eq(schema.user.status, "active"),
      ))
      .orderBy(asc(schema.user.createdAt));
    const allBrokers = membershipBrokers.map((broker) => ({ ...broker, branchId: plantaoBranchOf.get(broker.id) ?? broker.branchId }));
    const rosterByBranch = new Map(rosterResults.map(([branchId, result]) => [branchId, result.brokerIds] as const));
    const scheduleIdByBroker = new Map(rosterResults.flatMap(([, result]) => [...result.scheduleIdByBroker]));
    const manualRosterBrokerIdsBySchedule = new Map<string, string[]>();
    const rotationRosterBrokerIdsBySchedule = new Map<string, string[]>();
    const dutyDateBySchedule = new Map<string, string>();
    const startPresenceBySchedule = new Map<string, DutyStartPresenceCount>();
    for (const [, result] of rosterResults) {
      // Um plantão de várias unidades soma as contagens de cada uma (as escalas não se repetem).
      for (const [scheduleId, count] of result.startPresenceBySchedule ?? []) {
        const current = startPresenceBySchedule.get(scheduleId);
        startPresenceBySchedule.set(scheduleId, current
          ? { startsAt: count.startsAt < current.startsAt ? count.startsAt : current.startsAt, confirmed: current.confirmed + count.confirmed, pending: current.pending + count.pending }
          : { ...count });
      }
      for (const [scheduleId, brokerIds] of result.manualRosterBrokerIdsBySchedule ?? []) {
        const roster = manualRosterBrokerIdsBySchedule.get(scheduleId) ?? [];
        for (const brokerId of brokerIds) if (!roster.includes(brokerId)) roster.push(brokerId);
        manualRosterBrokerIdsBySchedule.set(scheduleId, roster);
      }
      for (const [scheduleId, brokerIds] of result.rotationRosterBrokerIdsBySchedule ?? []) {
        const roster = rotationRosterBrokerIdsBySchedule.get(scheduleId) ?? [];
        for (const brokerId of brokerIds) if (!roster.includes(brokerId)) roster.push(brokerId);
        rotationRosterBrokerIdsBySchedule.set(scheduleId, roster);
      }
      for (const [scheduleId, dutyDate] of result.dutyDateBySchedule ?? []) dutyDateBySchedule.set(scheduleId, dutyDate);
    }
    const hasActiveSelectedSchedule = rosterResults.some(([, result]) => result.hasActiveSelectedSchedule);
    brokersStoppedByDutyCap = rosterResults.reduce((total, [, result]) => total + result.brokersStoppedByDutyCap, 0);
    const eligibleBrokers = (ignoreExclusion: boolean) => allBrokers.filter((broker) => {
      const rosterBrokerIds = broker.branchId ? rosterByBranch.get(broker.branchId) : null;
      if (!rosterBrokerIds && broker.branchId && rosterOnlyBranchIds.has(broker.branchId)) return false;
      return (!rosterBrokerIds || rosterBrokerIds.has(broker.id)) && (ignoreExclusion || broker.id !== brokerToExclude) && !intelligentPolicy.value.excludedBrokerIds.includes(broker.id) && (!allowedBrokerSet || allowedBrokerSet.has(broker.id));
    });
    let rosterBrokers = eligibleBrokers(false);
    // 09/12/2026: quem já teve o lead só fica de fora enquanto houver outro corretor liberado. Se ele for o único, o lead
    // volta para ele em vez de ficar parado para sempre (caso dos 7 devolvidos da fila Alessandra Leads).
    if (!rosterBrokers.length && brokerToExclude) rosterBrokers = eligibleBrokers(true);
    // 04/12: "Nenhum corretor elegível" sem causa deixou o diretor horas sem saber o que barrava a Carmen.
    // Guarda em que filtro a lista esvaziou, para o motivo do job dizer.
    const emptyCause: EligibleBrokersEmptyCause | null = rosterBrokers.length ? null
      : rosterResults.some(([, result]) => result.brokerIds !== null) && !hasActiveSelectedSchedule && !plantaoBranchOf.size
        ? "no_running_duty"
        : rosterResults.some(([, result]) => result.brokerIds !== null) && !plantaoBranchOf.size
          ? "no_released_roster"
          : !membershipBrokers.length
            ? "roster_unavailable"
            : brokerToExclude && allBrokers.some((broker) => broker.id === brokerToExclude)
              ? "only_previous_owner"
              : "policy";
    return { brokers: rosterBrokers, rosterByBranch, scheduleIdByBroker, manualRosterBrokerIdsBySchedule, rotationRosterBrokerIdsBySchedule, dutyDateBySchedule, startPresenceBySchedule, hasActiveSelectedSchedule, emptyCause };
  };

  traceLeadStep(leadId, "eligible_brokers");
  let { brokers, rosterByBranch, scheduleIdByBroker, manualRosterBrokerIdsBySchedule, rotationRosterBrokerIdsBySchedule, dutyDateBySchedule, startPresenceBySchedule, hasActiveSelectedSchedule, emptyCause } = await loadEligibleBrokers(targetBranchIds);
  // Everyone on duty reached this plantão's cap: the lead waits (the queue's
  // "no broker" rules are for an empty roster, not for a full one).
  if (!brokers.length && brokersStoppedByDutyCap > 0) {
    return { status: "queued", leadId, reason: "Todos os corretores escalados atingiram o limite de leads deste plantão; o lead aguarda." };
  }
  const dutyFallbackPolicy = (queue?.dutyFallbackPolicy as DutyFallbackPolicy | undefined)
    ?? (exclusiveScheduleIds?.length ? "wait_next_duty" : "unit_roster");
  if (!brokers.length && exclusiveScheduleIds?.length && !hasActiveSelectedSchedule && dutyFallbackPolicy === "fallback_queue") {
    const fallbackQueueId = queue?.dutyFallbackQueueId;
    if (!fallbackQueueId || fallbackQueueId === lead.queueId) {
      return { status: "queued", leadId, reason: "A fila de contingência não está configurada corretamente." };
    }
    const fallbackQueue = await db
      .select({ id: schema.leadQueues.id, branchId: schema.leadQueues.branchId })
      .from(schema.leadQueues)
      .where(and(
        eq(schema.leadQueues.id, fallbackQueueId),
        eq(schema.leadQueues.tenantId, context.tenantId),
        eq(schema.leadQueues.status, "active"),
        isNull(schema.leadQueues.deletedAt),
      ))
      .limit(1);
    if (!fallbackQueue[0]) return { status: "queued", leadId, reason: "A fila de contingência não está ativa." };
    const routedAt = new Date();
    await db.transaction(async (tx) => {
      await tx.update(schema.leads)
        .set({ queueId: fallbackQueue[0].id, distributionUpdatedAt: routedAt, updatedAt: routedAt })
        .where(and(
          eq(schema.leads.id, leadId),
          eq(schema.leads.tenantId, context.tenantId),
          lead.queueId ? eq(schema.leads.queueId, lead.queueId) : isNull(schema.leads.queueId),
        ));
      await tx.insert(schema.leadDistributionEvents).values({
        id: randomUUID(),
        tenantId: context.tenantId,
        leadId,
        fromBranchId: lead.branchId,
        toBranchId: fallbackQueue[0].branchId ?? lead.branchId,
        fromQueueId: lead.queueId,
        toQueueId: fallbackQueue[0].id,
        action: "queue_duty_fallback",
        source: "automatic",
        strategy: "automatic",
        reason: "Nenhum plantão selecionado está ativo; lead encaminhado para a fila de contingência.",
        actorId: context.userId,
        metadata: { dutyFallbackPolicy, sourceQueueId: lead.queueId, fallbackQueueId: fallbackQueue[0].id },
        createdAt: routedAt,
      });
      await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "lead_distribution", entidadeId: leadId, acao: "lead.queue_duty_fallback" });
    });
    // Queue changed, so the next decision must read a fresh roster snapshot.
    return processQueuedLead(context, leadId, excludeBrokerId, fallbackDepth + 1);
  }
  let fallbackUnitUsed = false;
  if (!brokers.length && context.role === "director") {
    // A unit with no available eligible broker must not strand the lead. Expand
    // only after the primary unit is empty, preserving the configured order.
    const fallbackBranchIds = await stepMemo.fallbackBranches("director-fallback-units", async () => {
      const fallbackBranches = await db
        .select({ id: schema.branches.id })
        .from(schema.branches)
        .where(and(
          eq(schema.branches.tenantId, context.tenantId),
          eq(schema.branches.status, "active"),
          eq(schema.branches.acceptingLeads, true),
          eq(schema.branches.autoDistribute, true),
          eq(schema.branches.isDistributionHub, false),
          ...((intelligentPolicy.value.allowedBranchIds?.length)
            ? [inArray(schema.branches.id, intelligentPolicy.value.allowedBranchIds)]
            : []),
          ...(intelligentPolicy.value.excludedBranchIds.length
            ? [not(inArray(schema.branches.id, intelligentPolicy.value.excludedBranchIds))]
            : []),
        ));
      return fallbackBranches.map((branch) => branch.id);
    });
    const fallbackIds = fallbackBranchIds.filter((id) => !targetBranchIds.includes(id));
    if (fallbackIds.length) {
      const fallback = await loadEligibleBrokers(fallbackIds);
      if (fallback.brokers.length) {
        targetBranchIds = fallbackIds;
        brokers = fallback.brokers;
        rosterByBranch = fallback.rosterByBranch;
        scheduleIdByBroker = fallback.scheduleIdByBroker;
        manualRosterBrokerIdsBySchedule = fallback.manualRosterBrokerIdsBySchedule;
        rotationRosterBrokerIdsBySchedule = fallback.rotationRosterBrokerIdsBySchedule;
        dutyDateBySchedule = fallback.dutyDateBySchedule;
        startPresenceBySchedule = fallback.startPresenceBySchedule;
        hasActiveSelectedSchedule = fallback.hasActiveSelectedSchedule;
        fallbackUnitUsed = true;
      }
    }
  }
  if (!brokers.length) {
    return { status: "queued", leadId, reason: describeNoEligibleBroker(emptyCause) };
  }

  // Duty-exclusive queues route by roster, not by unit: an escalado is
  // eligible regardless of which branch their own membership belongs to
  // (a plantão is commonly staffed across several units at once). Locking
  // the lead to whichever single branch has "menos leads recebidos" would
  // silently strip out every escalado from the other branches on every
  // retry — exactly the bug reported (an available, confirmed broker in a
  // different branch never receiving a lead while their branch-mates do).
  if (balanceAcrossBranches && context.role === "director" && !exclusiveScheduleIds?.length) {
    const eligibleBranchIds = Array.from(new Set(brokers.map((broker) => broker.branchId).filter((branchId): branchId is string => Boolean(branchId))));
    let selectedBranchId: string | null = null;
    let routingError: string | null = null;
    const reservation = await db.transaction(async (tx) => reserveDistributionBranch({
      withLock: async (work) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${context.tenantId}), hashtext('automatic-unit-routing'))`);
        return work();
      },
      getCandidates: async () => {
        const [lockedLead] = await tx.select({ branchId: schema.leads.branchId, corretorId: schema.leads.corretorId })
          .from(schema.leads)
          .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, context.tenantId), isNull(schema.leads.deletedAt), isNull(schema.leads.archivedAt)))
          .for("update")
          .limit(1);
        if (!lockedLead) {
          routingError = "Lead não encontrado para roteamento.";
          return [];
        }
        if (lockedLead.corretorId) {
          routingError = "O lead recebeu um corretor enquanto a unidade era resolvida.";
          selectedBranchId = lockedLead.branchId;
          return [];
        }

        const [priorAutoRoute] = await tx.select({ toBranchId: schema.leadDistributionEvents.toBranchId })
          .from(schema.leadDistributionEvents)
          .where(and(
            eq(schema.leadDistributionEvents.tenantId, context.tenantId),
            eq(schema.leadDistributionEvents.leadId, leadId),
            eq(schema.leadDistributionEvents.action, "auto_routed_to_unit"),
            lead.queueId ? eq(schema.leadDistributionEvents.toQueueId, lead.queueId) : isNull(schema.leadDistributionEvents.toQueueId),
          ))
          .orderBy(desc(schema.leadDistributionEvents.createdAt))
          .limit(1);
        if (priorAutoRoute?.toBranchId && lockedLead.branchId === priorAutoRoute.toBranchId && eligibleBranchIds.includes(priorAutoRoute.toBranchId)) {
          selectedBranchId = priorAutoRoute.toBranchId;
          return [];
        }

        const candidateBranches = await tx.select({ id: schema.branches.id, createdAt: schema.branches.createdAt })
          .from(schema.branches)
          .where(and(
            eq(schema.branches.tenantId, context.tenantId),
            inArray(schema.branches.id, eligibleBranchIds),
            eq(schema.branches.status, "active"),
            eq(schema.branches.acceptingLeads, true),
            eq(schema.branches.autoDistribute, true),
            eq(schema.branches.isDistributionHub, false),
            intelligentPolicy.value.excludedBranchIds.length
              ? not(inArray(schema.branches.id, intelligentPolicy.value.excludedBranchIds))
              : undefined,
          ));
        if (!candidateBranches.length) return [];

        const branchLoads = await tx.select({ branchId: schema.leads.branchId, total: count(schema.leads.id) })
          .from(schema.leads)
          .where(and(
            eq(schema.leads.tenantId, context.tenantId),
            inArray(schema.leads.branchId, candidateBranches.map((branch) => branch.id)),
            isNull(schema.leads.deletedAt),
            isNull(schema.leads.archivedAt),
            ne(schema.leads.id, leadId),
          ))
          .groupBy(schema.leads.branchId);
        const loadMap = new Map(branchLoads.map((row) => [row.branchId, Number(row.total)]));
        return candidateBranches.map((branch) => ({ ...branch, receivedLeads: loadMap.get(branch.id) ?? 0 }));
      },
      reserve: async (branch) => {
        const [lockedLead] = await tx.select({ branchId: schema.leads.branchId, corretorId: schema.leads.corretorId })
          .from(schema.leads)
          .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, context.tenantId)))
          .limit(1);
        if (!lockedLead || lockedLead.corretorId) {
          routingError = "O lead recebeu um corretor enquanto a unidade era resolvida.";
          selectedBranchId = lockedLead?.branchId ?? null;
          return null;
        }
        const routedAt = new Date();
        const [updatedLead] = await tx.update(schema.leads)
          .set({ branchId: branch.id, unitAssignedAt: routedAt, distributionUpdatedAt: routedAt })
          .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, context.tenantId), isNull(schema.leads.deletedAt), isNull(schema.leads.archivedAt)))
          .returning({ id: schema.leads.id });
        if (!updatedLead) {
          routingError = "O lead mudou durante o roteamento; ele será reavaliado pelo próximo ciclo.";
          return null;
        }
        await tx.insert(schema.leadDistributionEvents).values({
          id: randomUUID(),
          tenantId: context.tenantId,
          leadId,
          fromBranchId: lockedLead.branchId,
          toBranchId: branch.id,
          fromQueueId: lead.queueId,
          toQueueId: lead.queueId,
          action: "auto_routed_to_unit",
          source: "automatic",
          strategy: "capacity",
          reason: "Unidade elegível com menos leads recebidos; seleção protegida contra concorrência.",
          actorId: context.userId,
          metadata: { receivedLeadsBeforeRouting: branch.receivedLeads },
          createdAt: routedAt,
        });
        await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "lead_distribution", entidadeId: leadId, acao: "lead.auto_routed_to_unit" });
        selectedBranchId = branch.id;
        return { branchId: branch.id };
      },
    }));

    if (routingError) return { status: "conflict", leadId, reason: routingError };
    if (reservation.status === "reserved") selectedBranchId = reservation.value?.branchId ?? selectedBranchId;
    if (!selectedBranchId) return { status: "queued", leadId, reason: "Nenhuma unidade elegível possui corretor disponível neste momento." };
    lead.branchId = selectedBranchId;
    brokers = brokers.filter((broker) => broker.branchId === selectedBranchId);
    targetBranchIds = [selectedBranchId];
  }

  const offerHistory = await db
    .select({
      brokerId: schema.leadOffers.brokerId,
      status: schema.leadOffers.status,
      offeredAt: schema.leadOffers.offeredAt,
      expiresAt: schema.leadOffers.expiresAt,
      outboundMessageId: schema.leadOffers.outboundMessageId,
    })
    .from(schema.leadOffers)
    .where(and(eq(schema.leadOffers.tenantId, context.tenantId), eq(schema.leadOffers.leadId, leadId)));
  const offerCycle = resolveLeadOfferCycle({
    eligibleBrokerIds: brokers.map((broker) => broker.id),
    offers: offerHistory,
    cycleStartedAt: lead.distributionUpdatedAt,
  });
  if (offerCycle.activeBrokerId && offerCycle.activeExpiresAt) {
    return {
      status: "offered",
      leadId,
      brokerId: offerCycle.activeBrokerId,
      expiresAt: offerCycle.activeExpiresAt,
      reason: "Oferta ativa aguardando resposta do corretor.",
    };
  }

  const attemptedBrokerIds = offerCycle.attemptedBrokerIds;
  const remainingBrokerSet = new Set(offerCycle.remainingBrokerIds);
  const remainingBrokers = brokers.filter((broker) => remainingBrokerSet.has(broker.id));
  if (offerCycle.exhausted) {
    const manualAt = new Date();
    const reason = "Todos os corretores elegíveis concluíram este ciclo sem aceite. Um novo ciclo automático foi iniciado.";
    const restartedCycle = await db.transaction(async (tx) => {
      const changed = await tx
        .update(schema.leads)
        .set({
          assignmentSource: "automatic_offer",
          distributionUpdatedAt: manualAt,
        })
        .where(
          and(
            eq(schema.leads.id, leadId),
            eq(schema.leads.tenantId, context.tenantId),
            lead.corretorId ? eq(schema.leads.corretorId, lead.corretorId) : isNull(schema.leads.corretorId),
          ),
        )
        .returning({ id: schema.leads.id });
      if (!changed.length) return false;

      await tx.insert(schema.leadDistributionEvents).values({
        id: randomUUID(),
        tenantId: context.tenantId,
        leadId,
        fromBranchId: lead.branchId,
        toBranchId: lead.branchId,
        fromQueueId: lead.queueId,
        toQueueId: lead.queueId,
        action: "offer_cycle_restarted",
        source: "redistribution",
        strategy: "automatic",
        reason,
        actorId: context.userId,
        metadata: { attemptedBrokerIds: Array.from(attemptedBrokerIds) },
        createdAt: manualAt,
      });
      await tx.insert(schema.auditLogs).values({
        id: randomUUID(),
        userId: context.userId,
        entidade: "lead_distribution",
        entidadeId: leadId,
        acao: "lead.offer_cycle_restarted",
      });
      return true;
    });

    if (!restartedCycle) return { status: "conflict", leadId, reason: "O estado do lead mudou durante a redistribuição." };
    // The offer cycle state changed; start a new step without the prior memo.
    return processQueuedLead(context, leadId, excludeBrokerId ?? lead.corretorId, fallbackDepth + 1);
  }

  const ids = remainingBrokers.map((broker) => broker.id);
  // "Menor carga": indicações do dia da operação (19:00 do dia anterior; sexta 19:00 na segunda), DEC-154.
  const dutySince = operationDayStart(new Date());
  // The night extra's leads stay with the extra: once it closes they do not level the regular plantão.
  const extraSettings = await getOvernightExtraShiftSettings();
  const extraGap = extraSettings.enabled ? overnightExtraReceiptGap(new Date(), extraSettings.startsAt, OVERNIGHT_LEADS_UNTIL) : null;
  const [loads, [brokerHistoryStats, brokerDayLeads], slaAttempts, dutyOffers] = await Promise.all([
    db.select({ brokerId: schema.leads.corretorId, total: count(schema.leads.id) }).from(schema.leads).where(and(
      eq(schema.leads.tenantId, context.tenantId),
      inArray(schema.leads.corretorId, ids),
      inArray(schema.leads.status, activeCommercialStatuses),
      lead.queueId ? eq(schema.leads.queueId, lead.queueId) : isNull(schema.leads.queueId),
      isNull(schema.leads.deletedAt),
      isNull(schema.leads.archivedAt),
    )).groupBy(schema.leads.corretorId),
    // Egress (02/11): every lead the brokers ever had came back on each choice (~140 thousand reads a
    // week); the database now sums the history and returns only the leads of the operation day.
    Promise.all([
      db.select({
        brokerId: schema.leads.corretorId,
        total: count(schema.leads.id),
        converted: sql<number>`count(*) filter (where ${schema.leads.status} = 'converted')`.mapWith(Number),
        unstarted: sql<number>`count(*) filter (where ${schema.leads.status} in ('distributed', 'new') or (${schema.leads.serviceStartedAt} is null and ${schema.leads.firstContactAt} is null))`.mapWith(Number),
        lastAssignedAt: max(schema.leads.assignedAt),
      }).from(schema.leads).where(and(eq(schema.leads.tenantId, context.tenantId), inArray(schema.leads.corretorId, ids))).groupBy(schema.leads.corretorId),
      db.select({ leadId: schema.leads.id, brokerId: schema.leads.corretorId, dutyScheduleId: schema.leads.dutyScheduleId, assignedAt: schema.leads.assignedAt }).from(schema.leads).where(and(eq(schema.leads.tenantId, context.tenantId), inArray(schema.leads.corretorId, ids), gte(schema.leads.assignedAt, dutySince))),
    ]),
    db.select({ brokerId: schema.leadAssignmentAttempts.brokerId, leadId: schema.leadAssignmentAttempts.leadId, dutyScheduleId: schema.leadAssignmentAttempts.dutyScheduleId, assignedAt: schema.leadAssignmentAttempts.assignedAt, firstContactAt: schema.leadAssignmentAttempts.firstContactAt, feedbackDueAt: schema.leadAssignmentAttempts.feedbackDueAt }).from(schema.leadAssignmentAttempts).where(and(eq(schema.leadAssignmentAttempts.tenantId, context.tenantId), inArray(schema.leadAssignmentAttempts.brokerId, ids))),
    // DEC-154: every offer of the day counts (expired, declined and lost too: a broker who
    // let it lapse is not made up for); only one the system CANCELLED does not.
    db.select({ brokerId: schema.leadOffers.brokerId, leadId: schema.leadOffers.leadId, dutyScheduleId: schema.leadOffers.dutyScheduleId, offeredAt: schema.leadOffers.offeredAt, status: schema.leadOffers.status }).from(schema.leadOffers).where(and(
      eq(schema.leadOffers.tenantId, context.tenantId),
      inArray(schema.leadOffers.brokerId, ids),
      gte(schema.leadOffers.offeredAt, dutySince),
      ne(schema.leadOffers.status, NON_COUNTING_OFFER_STATUS),
    )),
  ]);
  const loadMap = new Map(loads.map((item) => [item.brokerId, Number(item.total)]));
  // Counts stay within each broker's plantão for this choice; brokers without one
  // count only assignments, attempts and offers that also have no plantão (DEC-154).
  // The plantão is only recorded on offers/attempts/leads of exclusive-plantão
  // queues (dutyScheduleIdByBroker below), so count with that same key.
  const countingScheduleIdByBroker = getDutyScheduleReceiptScope(Object.fromEntries(scheduleIdByBroker), Boolean(exclusiveScheduleIds?.length));
  const receivedInDayByBroker = countReceivedInDayByBroker([
    ...brokerDayLeads.map((item) => ({ brokerId: item.brokerId, leadId: item.leadId, dutyScheduleId: item.dutyScheduleId, receivedAt: item.assignedAt })),
    ...slaAttempts.map((item) => ({ brokerId: item.brokerId, leadId: item.leadId, dutyScheduleId: item.dutyScheduleId, receivedAt: item.assignedAt })),
    ...dutyOffers.map((item) => ({ brokerId: item.brokerId, leadId: item.leadId, dutyScheduleId: item.dutyScheduleId, receivedAt: item.offeredAt, offerStatus: item.status })),
  ], dutySince, countingScheduleIdByBroker, extraGap);
  const historyStatsByBroker = new Map(brokerHistoryStats.map((item) => [item.brokerId, item]));
  const candidates = remainingBrokers.map((broker) => {
    const history = historyStatsByBroker.get(broker.id);
    const historyTotal = Number(history?.total ?? 0);
    const attempts = slaAttempts.filter((item) => item.brokerId === broker.id);
    const conversionRate = historyTotal ? (history?.converted ?? 0) / historyTotal : 0;
    const slaRate = attempts.length ? attempts.filter((item) => item.firstContactAt && item.firstContactAt <= item.feedbackDueAt).length / attempts.length : 0;
    const idleSince = [history?.lastAssignedAt ?? null, ...attempts.map((item) => item.assignedAt)].reduce<Date | null>((newest, assignedAt) => !assignedAt ? newest : (!newest || assignedAt > newest ? assignedAt : newest), null);
    const receivedInDuty = receivedInDayByBroker.get(broker.id) ?? 0;
    const unstartedLeads = (history?.unstarted ?? 0) + attempts.filter((item) => !item.firstContactAt).length;
    const candidate = { id: broker.id, createdAt: broker.createdAt, activeLeads: loadMap.get(broker.id) ?? 0, unstartedLeads, receivedInDuty, lastAssignedAt: idleSince, capacity: queue?.capacityEnabled ? queue.capacity ?? null : null, onDuty: Boolean(broker.branchId && rosterByBranch.get(broker.branchId)?.has(broker.id)), conversionRate, slaRate, manualPriority: 0, idleSince, rankingScore: 0 };
    return { ...candidate, rankingScore: calculateBrokerRankingScore(candidate, intelligentPolicy.value) };
  });
  // Offer pacing: a broker that just received an offer (or still has one
  // awaiting a response) is skipped, so a released backlog is delivered one
  // lead per broker per interval instead of in a single burst.
  const pacing = lead.queueId && queue ? normalizeOfferPacing({ intervalMinutes: queue.offerIntervalMinutes, maxPending: queue.maxPendingOffers }) : null;
  const pacingDecisions = new Map<string, OfferPacingDecision>();
  if (pacing && lead.queueId && isOfferPacingEnabled(pacing)) {
    const pacingNow = new Date();
    traceLeadStep(leadId, "pacing");
    const recentOffers = await loadBrokerPacingOffers(db, { tenantId: context.tenantId, queueId: lead.queueId, brokerIds: ids, intervalMinutes: pacing.intervalMinutes, now: pacingNow });
    const scheduleIds = [...new Set(scheduleIdByBroker.values())];
    const recentAssignments = await db.select({ brokerId: schema.leads.corretorId, dutyScheduleId: schema.leads.dutyScheduleId, queueId: schema.leads.queueId, assignedAt: schema.leads.assignedAt }).from(schema.leads).where(and(
      eq(schema.leads.tenantId, context.tenantId),
      inArray(schema.leads.corretorId, ids),
      or(lead.queueId ? eq(schema.leads.queueId, lead.queueId) : sql`false`, scheduleIds.length ? inArray(schema.leads.dutyScheduleId, scheduleIds) : sql`false`),
      gte(schema.leads.assignedAt, new Date(pacingNow.getTime() - pacing.intervalMinutes * 60_000)),
      lte(schema.leads.assignedAt, pacingNow),
      isNull(schema.leads.deletedAt),
      isNull(schema.leads.archivedAt),
    ));
    const lastAssignedAtByBroker = new Map<string, Date>();
    for (const row of recentAssignments) {
      if (!row.brokerId || !row.assignedAt || (row.queueId !== lead.queueId && row.dutyScheduleId !== scheduleIdByBroker.get(row.brokerId))) continue;
      const current = lastAssignedAtByBroker.get(row.brokerId);
      if (!current || row.assignedAt > current) lastAssignedAtByBroker.set(row.brokerId, row.assignedAt);
    }
    for (const brokerId of ids) pacingDecisions.set(brokerId, evaluateBrokerOfferPacing(recentOffers.get(brokerId) ?? [], pacing, pacingNow, lastAssignedAtByBroker.get(brokerId) ?? null));
  }
  // Intervalo de início de plantão (11/11): na primeira hora, com 1 a 3 confirmados e colegas por
  // confirmar, cada confirmado recebe um lead a cada 8 min. O quente não espera. Fail-open.
  const startInterval = leadWaitsDutyStartInterval(lead.qualificationStatus)
    ? await resolveDutyStartIntervalHolds({ tenantId: context.tenantId, brokerIds: ids, scheduleIdByBroker, startPresenceBySchedule })
    : null;
  const startIntervalHolds = startInterval?.holds ?? new Map<string, { retryAt: Date }>();
  for (const [brokerId, hold] of startIntervalHolds) {
    const current = pacingDecisions.get(brokerId);
    if (!current || current.allowed || current.retryAt < hold.retryAt) pacingDecisions.set(brokerId, { allowed: false, retryAt: hold.retryAt, rule: "duty_start" });
  }
  if (startIntervalHolds.size) traceLeadStep(leadId, `duty_start_interval:${startIntervalHolds.size}`);
  const pacedOut = candidates.filter((candidate) => pacingDecisions.get(candidate.id)?.allowed === false);
  const paceableCandidates = pacedOut.length ? candidates.filter((candidate) => pacingDecisions.get(candidate.id)?.allowed !== false) : candidates;
  const distributionStrategy = queue?.strategy === "round_robin" ? "round_robin" : "capacity";
  const baselineDecision = resolveDistributionCandidate(paceableCandidates, intelligentPolicy.value, distributionStrategy);
  // Capacity is a hard per-queue limit. When every eligible broker is full,
  // keep this lead queued rather than assigning above the configured limit.
  if (!baselineDecision.selected) {
    // Only paced-out brokers still have room: wait for the earliest release
    // instead of reporting a capacity/eligibility problem.
    const waitingForPacing = pacedOut.filter((candidate) => candidate.capacity === null || candidate.activeLeads < candidate.capacity);
    if (waitingForPacing.length) {
      const startInterval = waitingForPacing.some((candidate) => pacingDecisions.get(candidate.id)?.rule === "duty_start");
      return {
        status: "queued",
        leadId,
        reason: startInterval
          ? "Aguardando intervalo de início de plantão: os corretores confirmados receberam um lead há menos de 8 min e há colegas por confirmar presença."
          : "Aguardando intervalo entre ofertas: os corretores elegíveis receberam um lead há pouco ou ainda têm oferta pendente.",
        retryAt: earliestPacingRetryAt(waitingForPacing.map((candidate) => pacingDecisions.get(candidate.id)!)) ?? undefined,
      };
    }
    return {
      status: "queued",
      leadId,
      reason: queue?.capacityEnabled
        ? "Todos os corretores elegíveis atingiram o limite desta fila; o lead continuará aguardando sem exceder a capacidade."
        : "Nenhum corretor elegível nesta unidade.",
    };
  }
  // Prioridade por tipo de plantão (2026-11-10). A escolha de hoje (baselineDecision) fica
  // intacta; a ponderada só reordena a mesma lista. Modo sombra: só registra; modo on: usa.
  // Flag desligada, modo off ou qualquer erro: plantaoPriority = null e nada muda.
  let decision = baselineDecision;
  let plantaoPriority: PlantaoPriorityOfferInput | undefined;
  const priorityDecision = await resolvePlantaoPriority({
    tenantId: context.tenantId,
    temperature: lead.qualificationStatus,
    scheduleIdByBroker,
    brokerIds: paceableCandidates.map((candidate) => candidate.id),
    dutySince,
    countsPerSchedule: Boolean(exclusiveScheduleIds?.length),
  });
  if (priorityDecision) {
    try {
      const weighted = priorityDecision.factorByBroker
        ? resolveWeightedDistributionCandidate(baselineDecision.eligible, priorityDecision.factorByBroker, intelligentPolicy.value, distributionStrategy)
        : baselineDecision;
      if (priorityDecision.mode === "on" && weighted.selected) decision = weighted;
      plantaoPriority = { ...priorityDecision, baselineFirstBrokerId: baselineDecision.selected.id, weightedFirstBrokerId: weighted.selected?.id ?? null };
    } catch (error) {
      console.error("[plantao-priority] weighted.failed", { leadId, error: error instanceof Error ? error.name : "unknown_error" });
      decision = baselineDecision;
      plantaoPriority = undefined;
    }
  }
  const chosen = decision.selected ?? baselineDecision.selected;
  const chosenBranchId = remainingBrokers.find((broker) => broker.id === chosen.id)?.branchId ?? lead.branchId;
  if (!chosenBranchId) return { status: "queued", leadId, reason: "A unidade do corretor selecionado não foi encontrada." };

  // The acceptance window is the tenant's "SLA de Aceite" setting, the same
  // one manual offers use — not a hard-coded default.
  const [tenantSla] = await db.select({ slaFirstContactMinutes: schema.tenants.slaFirstContactMinutes })
    .from(schema.tenants).where(eq(schema.tenants.id, context.tenantId)).limit(1);
  // Rotation (29/10): inside a plantão everyone has their turn, in order of arrival; no leveling.
  const dutyRotation = scheduleIdByBroker.size > 0 && Boolean(exclusiveScheduleIds?.length) && await isDutyRotationEnabled();
  traceLeadStep(leadId, "create_offers");
  const offer = await createLeadOffersForBrokers({
    tenantId: context.tenantId,
    leadId,
    brokerIds: [chosen.id, ...decision.eligible.filter((candidate) => candidate.id !== chosen.id).map((candidate) => candidate.id)],
    responseTimeoutMinutes: Number.parseInt(tenantSla?.slaFirstContactMinutes ?? "15", 10) || 15,
    requestedBy: context.userId,
    expectedCurrentBrokerId: lead.corretorId,
    targetBranchId: chosenBranchId,
    cycleStartedAt: lead.distributionUpdatedAt,
    queueId: lead.queueId,
    capacityPerBroker: queue?.capacityEnabled ? queue.capacity ?? null : null,
    pacing,
    startIntervalBrokerIds: startInterval?.activeBrokerIds.size ? [...startInterval.activeBrokerIds] : undefined,
    dutyScheduleIds: exclusiveScheduleIds ?? undefined,
    dutyScheduleIdByBroker: exclusiveScheduleIds?.length ? Object.fromEntries([...scheduleIdByBroker].filter(([brokerId]) => ids.includes(brokerId))) : undefined,
    // DEC-154: the pick is redone under a per-tenant lock with fresh counts, so leads
    // released together (e.g. the overnight backlog) do not all go to the same broker.
    // round_robin is an explicit "oldest account first" strategy and keeps its order.
    fairPick: queue?.strategy === "round_robin" || dutyRotation ? undefined : {
      since: dutySince,
      gap: extraGap,
      tierByBroker: Object.fromEntries(decision.eligible.map((candidate) => [candidate.id, candidate.onDuty ? 0 : 1])),
      branchIdByBroker: Object.fromEntries(remainingBrokers.flatMap((broker) => broker.branchId ? [[broker.id, broker.branchId]] : [])),
      scheduleIdByBroker: countingScheduleIdByBroker,
    },
    plantaoPriority,
    manualPick: scheduleIdByBroker.size ? {
      dutyDateBySchedule: Object.fromEntries([...new Set(scheduleIdByBroker.values())].map((scheduleId) => [scheduleId, dutyDateBySchedule.get(scheduleId) ?? getSaoPauloDateKey(new Date())])),
      scheduleIdByBroker: Object.fromEntries(scheduleIdByBroker),
      rosterBrokerIdsBySchedule: Object.fromEntries(dutyRotation ? rotationRosterBrokerIdsBySchedule : manualRosterBrokerIdsBySchedule),
      rotation: dutyRotation,
      branchIdByBroker: Object.fromEntries(remainingBrokers.flatMap((broker) => broker.branchId ? [[broker.id, broker.branchId]] : [])),
    } : undefined,
  });
  if (!offer.createdOffers.length) {
    if (offer.rotationBusy) {
      return { status: "queued", leadId, reason: "Aguardando a vez do rodízio do plantão: outro lead estava sendo distribuído no mesmo instante.", retryAt: new Date(Date.now() + 10_000) };
    }
    if (offer.pacingBlocked && !offer.capacityReached) {
      return { status: "queued", leadId, reason: "Aguardando intervalo entre ofertas: outro processo acabou de ofertar um lead ao corretor.", retryAt: new Date(Date.now() + 30_000) };
    }
    if (offer.capacityReached) {
      return {
        status: "queued",
        leadId,
        reason: "Todos os corretores elegíveis atingiram o limite desta fila; o lead continuará aguardando sem exceder a capacidade.",
      };
    }
    const [activeOffer] = await db
      .select({
        brokerId: schema.leadOffers.brokerId,
        expiresAt: schema.leadOffers.expiresAt,
        outboundMessageId: schema.leadOffers.outboundMessageId,
      })
      .from(schema.leadOffers)
      .where(
        and(
          eq(schema.leadOffers.tenantId, context.tenantId),
          eq(schema.leadOffers.leadId, leadId),
          inArray(schema.leadOffers.status, ["PENDING", "SENT", "DELIVERED", "READ"]),
          isNotNull(schema.leadOffers.outboundMessageId),
          gt(schema.leadOffers.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (activeOffer) {
      return {
        status: "offered",
        leadId,
        brokerId: activeOffer.brokerId,
        expiresAt: activeOffer.expiresAt,
        outboundMessageId: activeOffer.outboundMessageId ?? undefined,
        reason: "Oferta ativa aguardando resposta do corretor.",
      };
    }

    // A broker without a usable corporate channel is recorded as an attempted
    // offer (CANCELLED). Re-evaluate immediately so the lead advances to the
    // next eligible broker instead of consuming a scheduler retry.
    // The broker has no usable channel: the lead state did not change, so reuse this step's roster snapshot.
    return processQueuedLead(context, leadId, chosen.id, fallbackDepth + 1, stepMemo);
  }

  return {
    status: "offered",
    leadId,
    // The broker actually offered: the locked pick may differ from the pre-read choice.
    brokerId: offer.createdOffers[0]?.brokerId ?? chosen.id,
    expiresAt: offer.expiresAt,
    outboundMessageId: offer.createdOffers[0]?.whatsappMessageId,
    reason: fallbackUnitUsed
      ? "Unidade sem corretor elegível; lead avançou para a próxima unidade disponível."
      : attemptedBrokerIds.size > 0
        ? "Oferta enviada ao próximo corretor elegível."
        : "Oferta enviada ao primeiro corretor elegível.",
  };
}

/** Cria uma oferta exclusiva escolhida pelo gestor sem confirmar a atribuição antes do aceite. */
export async function offerLeadToBrokerManually(
  context: TenantContext,
  leadId: string,
  brokerId: string,
  target?: { targetBranchId: string; targetQueueId: string; dutyScheduleId?: string },
) {
  if (!canManage(context)) throw new AuthorizationError("Apenas Gestores e Diretores podem oferecer leads.");
  const db = getDatabase();
  const [lead] = await db.select({
    id: schema.leads.id,
    nome: schema.leads.nome,
    branchId: schema.leads.branchId,
    queueId: schema.leads.queueId,
    webhookCredentialId: schema.leads.webhookCredentialId,
    corretorId: schema.leads.corretorId,
    deletedAt: schema.leads.deletedAt,
    archivedAt: schema.leads.archivedAt,
    status: schema.leads.status,
    assignmentSource: schema.leads.assignmentSource,
  }).from(schema.leads).where(and(
    eq(schema.leads.id, leadId),
    eq(schema.leads.tenantId, context.tenantId),
  )).limit(1);
  if (!lead || lead.deletedAt || lead.archivedAt) return { status: "conflict" as const, reason: "Lead não encontrado ou indisponível." };
  if (lead.corretorId) return { status: "conflict" as const, reason: "Este lead já possui corretor. Atualize a lista antes de continuar." };
  if (!["new", "distributed", "in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply"].includes(lead.status)) {
    return { status: "conflict" as const, reason: "Leads encerrados não podem receber uma nova oferta." };
  }
  if (!lead.branchId) return { status: "conflict" as const, reason: "Envie o lead para uma unidade antes de oferecer a um corretor." };
  const targetBranchId = target?.targetBranchId ?? lead.branchId;
  const targetQueueId = target?.targetQueueId ?? lead.queueId;
  assertBranchScope(context, targetBranchId);
  const postSaleQueueName = targetQueueId === lead.queueId && targetBranchId === lead.branchId
    ? await findPostSaleExemptionQueueName({ tenantId: context.tenantId, originQueueId: lead.queueId })
    : null;
  const dutyRoster = target?.dutyScheduleId
    ? await getActiveQueueDutyRoster({
      tenantId: context.tenantId,
      queueId: targetQueueId,
      webhookCredentialId: lead.webhookCredentialId,
    })
    : null;
  const dutyBroker = target?.dutyScheduleId
    ? dutyRoster?.brokers.find((candidate) => candidate.id === brokerId && candidate.scheduleId === target.dutyScheduleId)
    : undefined;
  if (target?.dutyScheduleId && !dutyBroker) return { status: "conflict" as const, reason: "O corretor não está escalado no plantão ativo desta fila." };
  const [broker] = await db.select({
    id: schema.user.id,
    phone: schema.brokerProfiles.phone,
    branchId: schema.tenantMemberships.branchId,
  }).from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
    .leftJoin(schema.brokerProfiles, and(
      eq(schema.brokerProfiles.userId, schema.user.id),
      eq(schema.brokerProfiles.tenantId, context.tenantId),
    ))
    .where(and(
      eq(schema.tenantMemberships.tenantId, context.tenantId),
      eq(schema.tenantMemberships.userId, brokerId),
      eq(schema.tenantMemberships.role, "broker"),
      postSaleQueueName ? undefined : eq(schema.tenantMemberships.jobTitle, "broker"),
      eq(schema.tenantMemberships.status, "active"),
      eq(schema.user.active, true),
      eq(schema.user.status, "active"),
    )).limit(1);
  // On the active plantão is enough: the broker's own unit may differ (22/10, case Kelven).
  if (!broker || (!postSaleQueueName && !dutyBroker && broker.branchId !== targetBranchId)) return { status: "conflict" as const, reason: postSaleQueueName ? "O corretor não está ativo neste tenant." : dutyBroker ? "O corretor não pertence mais ao plantão ativo desta fila." : "O corretor não está ativo na unidade escolhida." };
  if (!broker.phone) return { status: "fallback" as const, reason: "O corretor não possui telefone para receber a oferta. O lead voltará à distribuição normal." };

  const [tenant] = await db.select({ slaFirstContactMinutes: schema.tenants.slaFirstContactMinutes })
    .from(schema.tenants).where(eq(schema.tenants.id, context.tenantId)).limit(1);
  const now = new Date();
  // Envio manual conta no plantão do corretor mesmo quando a fila do lead não
  // tem plantão ativo (Pós Venda e afins): regra do Vinicios, 21/10.
  const attributedDutyScheduleId = dutyBroker?.scheduleId ?? await findBrokerRunningDutyScheduleId({ tenantId: context.tenantId, brokerId, leadBranchId: targetBranchId, now });
  const result = await createLeadOffersForBrokers({
    tenantId: context.tenantId,
    leadId,
    brokerIds: [brokerId],
    responseTimeoutMinutes: Number.parseInt(tenant?.slaFirstContactMinutes ?? "15", 10) || 15,
    requestedBy: context.userId,
    expectedCurrentBrokerId: null,
    targetBranchId,
    cycleStartedAt: now,
    queueId: targetQueueId,
    capacityPerBroker: null,
    assignmentSource: "manual_offer",
    ...(postSaleQueueName ? { postSaleExemptionQueueName: postSaleQueueName } : {}),
    ...(attributedDutyScheduleId ? {
      dutyScheduleIds: [attributedDutyScheduleId],
      dutyScheduleIdByBroker: { [brokerId]: attributedDutyScheduleId },
    } : {}),
  });
  if (!result.created) {
    const [activeOffer] = await db.select({ id: schema.leadOffers.id, expiresAt: schema.leadOffers.expiresAt })
      .from(schema.leadOffers).where(and(
        eq(schema.leadOffers.tenantId, context.tenantId),
        eq(schema.leadOffers.leadId, leadId),
        eq(schema.leadOffers.brokerId, brokerId),
        inArray(schema.leadOffers.status, ["PENDING", "SENT", "DELIVERED", "READ"]),
        gt(schema.leadOffers.expiresAt, new Date()),
      )).limit(1);
    if (activeOffer) return { status: "conflict" as const, reason: "Já existe uma oferta ativa para este lead. Aguarde a resposta antes de tentar novamente." };
    return { status: "fallback" as const, reason: "Não foi possível entregar a oferta. O lead voltará à distribuição normal." };
  }
  return { status: "offered" as const, brokerId, expiresAt: result.expiresAt };
}

export async function distributeQualifiedLead(input: {
  tenantId: string;
  leadId: string;
  actorUserId?: string | null;
}) {
  const db = getDatabase();
  const [lead] = await db
    .select({
      id: schema.leads.id,
      nome: schema.leads.nome,
      branchId: schema.leads.branchId,
      qualificationStatus: schema.leads.qualificationStatus,
      qualificationState: schema.leads.qualificationState,
      qualificationScore: schema.leads.qualificationScore,
      queueId: schema.leads.queueId,
      corretorId: schema.leads.corretorId,
      distributionStatus: schema.leads.distributionStatus,
      archivedAt: schema.leads.archivedAt,
    })
    .from(schema.leads)
    .where(and(eq(schema.leads.id, input.leadId), eq(schema.leads.tenantId, input.tenantId), isNull(schema.leads.archivedAt)))
    .limit(1);

  if (!lead) return { distributed: false, reason: "lead_not_found" };
  if (lead.distributionStatus === "manual_hold") return { distributed: false, reason: "manual_hold" };
  const qualificationHoldReason = automaticDistributionHoldReason(lead.qualificationStatus, lead.qualificationState, await queueHoldsColdLeads(input.tenantId, lead.queueId, lead.qualificationStatus));
  if (qualificationHoldReason) return { distributed: false, reason: "qualification_manual_hold", detail: qualificationHoldReason };
  if (lead.corretorId) return { distributed: true, brokerId: lead.corretorId, reason: "already_assigned" };

  const { resolveQualificationDestination } = await import("@/features/ai-qualification/destination-routing-service");

  const classification = (["hot", "warm", "cold", "not_qualified"].includes(lead.qualificationStatus)
    ? lead.qualificationStatus
    : "warm") as "hot" | "warm" | "cold" | "not_qualified";

  const destination = await resolveQualificationDestination({
    tenantId: input.tenantId,
    classification,
    score: lead.qualificationScore ?? 50,
  });

  if (destination.destinationType === "no_distribution" || destination.destinationType === "close") {
    await db.update(schema.leads).set({
      distributionStatus: "closed",
      updatedAt: new Date(),
    }).where(and(eq(schema.leads.id, input.leadId), eq(schema.leads.tenantId, input.tenantId)));

    return { distributed: false, destination, reason: "destination_closed_or_no_distribution" };
  }

  const [distributionDirector] = await db.select({ id: schema.tenantMemberships.userId }).from(schema.tenantMemberships)
    .where(and(eq(schema.tenantMemberships.tenantId, input.tenantId), eq(schema.tenantMemberships.role, "director"), eq(schema.tenantMemberships.status, "active")))
    .orderBy(asc(schema.tenantMemberships.createdAt)).limit(1);
  const distributionActorId = input.actorUserId ?? distributionDirector?.id;
  if (!distributionActorId) return { distributed: false, destination, reason: "no_distribution_actor" };
  const distributionContext: TenantContext = { tenantId: input.tenantId, userId: distributionActorId, role: "director", jobTitle: "director", branchId: lead.branchId };
  const routedQualifiedLead = lead.queueId || !lead.branchId
    ? { status: "routed" as const }
    : await routeLeadToBranch(distributionContext, input.leadId, lead.branchId, `Qualification completed (${classification.toUpperCase()})`);
  if (routedQualifiedLead.status !== "routed") return { distributed: false, destination, reason: `routing_${routedQualifiedLead.status}` };
  const { enqueueLeadDistributionJob } = await import("./jobs");
  await enqueueLeadDistributionJob({ tenantId: input.tenantId, leadId: input.leadId });
  const routedAssignment = await processQueuedLead(distributionContext, input.leadId);
  if (routedAssignment.status === "queued") {
    // A qualified lead is never discarded because the roster is empty. Keep
    // its qualification and queue position until a broker becomes eligible.
    await db.update(schema.leads).set({
      distributionStatus: "queued",
      distributionUpdatedAt: new Date(),
      updatedAt: new Date(),
    }).where(and(eq(schema.leads.id, input.leadId), eq(schema.leads.tenantId, input.tenantId)));
    console.info("[distribute-qualified] queued_waiting_for_broker", {
      tenantId: input.tenantId,
      leadId: input.leadId,
      reason: routedAssignment.reason,
    });
    // Hot and warm leads get a broker within 3 minutes (03/11): try again in this process
    // instead of waiting for the scheduler's turn behind the backlog.
    if (classification === "hot" || classification === "warm") {
      const { schedulePriorityDistributionRetries } = await import("./jobs");
      schedulePriorityDistributionRetries(input.tenantId, input.leadId);
    }
  }
  return {
    distributed: routedAssignment.status === "assigned" || routedAssignment.status === "offered",
    brokerId: routedAssignment.status === "assigned" || routedAssignment.status === "offered" ? routedAssignment.brokerId : null,
    destination,
    assignedResult: routedAssignment,
  };

}

type BranchWeekdaySchedule = { id: string; webhookCredentialId: string | null; dayOfWeek: number; startsAt: string; endsAt: string; timezone: string; attendanceMode: string; validFrom: Date; validUntil: Date | null };
const branchWeekdaySchedulesCache = createDutyConfigCache<BranchWeekdaySchedule[]>();

/** Same rule the SQL applied: started (HH:MM text compare), not ended, inside the validity window. */
export function selectSchedulesRunningAt<T extends Pick<BranchWeekdaySchedule, "startsAt" | "endsAt" | "validFrom" | "validUntil">>(schedules: readonly T[], time: string, date: Date): T[] {
  return schedules.filter((schedule) => schedule.startsAt <= time
    && schedule.endsAt > time
    && schedule.validFrom.getTime() <= date.getTime()
    && (schedule.validUntil === null || schedule.validUntil.getTime() > date.getTime()));
}


import "server-only";

import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, ilike, inArray, isNotNull, isNull, lt, lte, ne, not, notInArray, or, sql } from "drizzle-orm";

import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";
import { getSystemSettings } from "@/features/system-settings/queries";
import { runWithConcurrency } from "@/utils/async/run-with-concurrency";
import { processMetaOutboundBatch } from "@/features/communication-channels/outbound-service";
import { getLocalDutyParts } from "@/features/leads/assignment";

import { processQueuedLead } from "./service";
import { isHotLeadEarlyDistributionEnabled, notHeldByRunningQualificationSql } from "./qualification-hold";
import { clearLeadTrace, readLeadTrace } from "./distribution-trace";
import { expireOutdatedLeadOffers } from "./offers";
import { automaticDistributionHoldReason, COLD_HELD_BY_QUEUE_REASON_PREFIX, HELD_DISTRIBUTION_RETRY_MS, distributionRetryDelayMilliseconds, isDeferredDistributionReason, isHeldDistributionReason } from "./domain";
import { groupByTemperatureRank, type TemperatureRank } from "./temperature-priority";
import { dutyScheduleBranchCondition, isDutyScheduleBranchCompatible } from "./duty-job-schedule-scope";
import { BUDGET_RELEASED_CODE, BUDGET_RELEASED_MESSAGE, LEAD_TIMEOUT_CODE, distributionClaimRankSql, distributionWaveRank, plantaoWakeAllowedCondition } from "./job-budget";

const JOB_TYPE = "process_queued_lead";

/** Same rule as temperatureRank(): hot 0, cold 2, anything else (warm or no temperature) 1. */
const leadTemperatureRank = () => sql<number>`case ${schema.leads.qualificationStatus} when 'hot' then 0 when 'cold' then 2 else 1 end`;
const ACTIVE_JOB_STATUSES = ["pending", "retrying"] as const;

function automaticQualificationFilter() {
  return and(
    or(
      isNull(schema.leads.qualificationStatus),
      notInArray(schema.leads.qualificationStatus, ["disqualified", "not_qualified", "meta_blocked"]),
    ),
    or(
      isNull(schema.leads.qualificationStatus),
      ne(schema.leads.qualificationStatus, "cold"),
      isNull(schema.leads.qualificationState),
      ne(schema.leads.qualificationState, "PARTIAL"),
      // A cold lead whose qualification timed out waits for manual requalification
      // only when its queue holds cold leads ("Segurar frios"). With the switch off
      // it goes to the plantão like any other (06/11, Venâncio Leads: colds stuck all day).
      not(queueHoldsColdLeadsSql()),
    ),
  );
}

/**
 * "Segurar frios" of the lead's queue, as SQL (same rule as automaticDistributionHoldReason).
 * The lead's columns are written qualified on purpose: in a select list drizzle renders a
 * column without its table ("queue_id"), and inside this subquery that resolved to the
 * policy's own column, so the job's pre-check read "true" whenever ANY queue held cold
 * leads (09/11: Venâncio Leads with the switch off never sent a cold lead).
 */
/**
 * Writes the lead columns with the table name ("leads"."queue_id"): in a select drizzle leaves them bare and
 * the subquery would compare the policy with itself (09/11 bug: every cold PARTIAL lead was held). Callers must
 * use the table as `leads`, never an alias.
 */
export function queueHoldsColdLeadsSql() {
  const leadColumn = (name: string) => sql`${schema.leads}.${sql.identifier(name)}`;
  return sql<boolean>`exists (select 1 from ${schema.leadDistributionPolicies} p where p.tenant_id = ${leadColumn(schema.leads.tenantId.name)} and p.queue_id = ${leadColumn(schema.leads.queueId.name)} and (p.policy->>'holdColdLeads') = 'true')`;
}

const defaults = {
  enabled: true,
  // 100 (was 25, 20/10): a batch must fit every lead that can be handed out, not just the oldest.
  batchSize: 100,
  maxAttempts: 8,
  retryBaseSeconds: 60,
  leaseSeconds: 120,
  recoveryMinutes: 5,
};

export type DistributionJobConfig = typeof defaults;
export type DistributionJobRunResult = {
  seeded: number;
  claimed: number;
  assigned: number;
  offered: number;
  outboundMessageIds: string[];
  deferred: number;
  failed: number;
  skipped: number;
  recoveredLeases: number;
  recoveredAssignments: number;
};

function readBoundedInteger(value: string | undefined, fallback: number, min: number, max: number) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

export async function getDistributionJobConfig(): Promise<DistributionJobConfig> {
  const values = await getSystemSettings([
    "feature_lead_distribution_jobs_enabled",
    "lead_distribution_jobs_batch_size",
    "lead_distribution_jobs_max_attempts",
    "lead_distribution_jobs_retry_base_seconds",
    "lead_distribution_jobs_lease_seconds",
    "lead_distribution_jobs_recovery_minutes",
  ]);
  const settings = new Map(values.map((value) => [value.key, value.value]));
  return {
    enabled: settings.get("feature_lead_distribution_jobs_enabled") !== "false",
    batchSize: readBoundedInteger(settings.get("lead_distribution_jobs_batch_size"), defaults.batchSize, 1, 100),
    maxAttempts: readBoundedInteger(settings.get("lead_distribution_jobs_max_attempts"), defaults.maxAttempts, 1, 20),
    retryBaseSeconds: readBoundedInteger(settings.get("lead_distribution_jobs_retry_base_seconds"), defaults.retryBaseSeconds, 15, 3600),
    leaseSeconds: readBoundedInteger(settings.get("lead_distribution_jobs_lease_seconds"), defaults.leaseSeconds, 30, 900),
    recoveryMinutes: readBoundedInteger(settings.get("lead_distribution_jobs_recovery_minutes"), defaults.recoveryMinutes, 1, 60),
  };
}

export async function enqueueLeadDistributionJob(input: { tenantId: string; leadId: string; runAfter?: Date; maxAttempts?: number }) {
  const now = new Date();
  // DEC-097: ownership recovery runs 24/7. Message delivery still follows
  // the Meta window in the outbox; the assignment itself is never delayed.
  const runAfter = input.runAfter ?? now;
  await getDatabase().insert(schema.leadDistributionJobs).values({
    id: randomUUID(),
    tenantId: input.tenantId,
    leadId: input.leadId,
    type: JOB_TYPE,
    status: "pending",
    maxAttempts: input.maxAttempts ?? defaults.maxAttempts,
    runAfter,
    idempotencyKey: `${JOB_TYPE}:${input.leadId}`,
    createdAt: now,
    updatedAt: now,
  }).onConflictDoNothing();
}

export async function wakeLeadDistributionJob(tenantId: string, leadId: string) {
  const now = new Date();
  await getDatabase().update(schema.leadDistributionJobs).set({
    status: "retrying",
    runAfter: now,
    lockedAt: null,
    lockedBy: null,
    leaseExpiresAt: null,
    completedAt: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    updatedAt: now,
  }).where(and(
    eq(schema.leadDistributionJobs.tenantId, tenantId),
    eq(schema.leadDistributionJobs.leadId, leadId),
    inArray(schema.leadDistributionJobs.status, ["pending", "retrying"]),
  ));
}

/**
 * A broker just became able to receive leads (resumed from a pause,
 * confirmed presence, added to the roster). Leads parked because no broker
 * was eligible keep a run_after computed while that broker was unavailable —
 * on 25/09 Carla Martins sat until 13:51 although three brokers were resumed
 * at 13:23. Bring those jobs forward so the next processor pass (immediate
 * below, else the 1-minute cron) re-evaluates them; the engine still decides
 * who gets what, so waking a lead that cannot be offered yet is harmless.
 */
export async function wakeLeadsAwaitingEligibleBroker(tenantId: string) {
  const now = new Date();
  const woken = await getDatabase().update(schema.leadDistributionJobs)
    .set({ runAfter: now, updatedAt: now })
    .where(and(
      eq(schema.leadDistributionJobs.tenantId, tenantId),
      inArray(schema.leadDistributionJobs.status, ["pending", "retrying"]),
      eq(schema.leadDistributionJobs.lastErrorCode, "AWAITING_ELIGIBILITY"),
      gt(schema.leadDistributionJobs.runAfter, now),
    ))
    .returning({ leadId: schema.leadDistributionJobs.leadId });
  if (woken.length) {
    await runLeadDistributionProcessor({ tenantId, limit: Math.min(woken.length, 10) }).catch((error) => {
      console.warn("[lead-distribution] wake_after_broker_available_failed", error instanceof Error ? error.message : "unknown");
    });
  }
  return woken.length;
}

/**
 * Persists the distribution intent before attempting the immediate path.
 *
 * A handoff must never depend exclusively on the scheduler: during business
 * hours we try the same durable job immediately, while the pending job remains
 * the recovery mechanism if the processor cannot finish this attempt.
 */
export async function enqueueAndProcessLeadDistribution(input: {
  tenantId: string;
  leadId: string;
  source: "qualification_completed" | "qualification_timeout" | "human_handoff" | "agent_trigger" | "offer_declined" | "manual_offer_expired" | "manual_offer_delivery_failed" | "sla_timeout" | "intake" | "bulk_recovery" | "post_sale_handoff" | "customer_waiting";
}) {
  await enqueueLeadDistributionJob({ tenantId: input.tenantId, leadId: input.leadId });
  await wakeLeadDistributionJob(input.tenantId, input.leadId);

  try {
    const result = await runLeadDistributionProcessor({
      tenantId: input.tenantId,
      leadId: input.leadId,
      limit: 1,
    });
    await runWithConcurrency(result.outboundMessageIds, 3, async (outboundMessageId) => {
      await processMetaOutboundBatch(1, input.tenantId, outboundMessageId);
    });
    console.info("[lead-distribution] immediate_attempt", {
      tenantId: input.tenantId,
      leadId: input.leadId,
      source: input.source,
      assigned: result.assigned,
      deferred: result.deferred,
      failed: result.failed,
    });
    return result;
  } catch (error) {
    const message = sanitizeError(error);
    console.error("[lead-distribution] immediate_attempt_failed", {
      tenantId: input.tenantId,
      leadId: input.leadId,
      source: input.source,
      message,
    });
    // The job was persisted before this best-effort attempt and will be
    // recovered by the processor/scheduler without losing the handoff.
    return null;
  }
}

// DEC-097: the business-hours deferral block was removed. Ownership recovery
// processes the durable queue 24/7; outbound message delivery keeps
// its own Meta window inside the outbox.

async function seedQueuedLeadJobs(config: DistributionJobConfig, tenantId?: string, leadId?: string) {
  const db = getDatabase();
  const earlyHot = await isHotLeadEarlyDistributionEnabled();
  const queuedLeads = await db.select({ id: schema.leads.id, tenantId: schema.leads.tenantId })
    .from(schema.leads)
    .where(and(
      or(
        and(
          inArray(schema.leads.distributionStatus, ["queued", "unassigned", "returned_to_queue"]),
          isNull(schema.leads.corretorId),
        ),
        and(
          eq(schema.leads.distributionStatus, "assigned"),
          eq(schema.leads.assignmentSource, "automatic_offer"),
          isNotNull(schema.leads.corretorId),
          eq(schema.leads.status, "distributed"),
          isNull(schema.leads.firstContactAt),
          isNull(schema.leads.serviceStartedAt),
        ),
      ),
      // Unqualified leads never enter automatic distribution, regardless of
      // routing rules. Cold partial timeout leads wait for manual requalification.
      ne(schema.leads.status, "lost"),
      automaticQualificationFilter(),
      isNull(schema.leads.deletedAt),
      isNull(schema.leads.archivedAt),
      // Removed from distribution by a manager: never re-seeded.
      or(isNull(schema.leads.distributionRemovedAt), isNotNull(schema.leads.corretorId)),
      not(ilike(schema.leads.nome, "Lead WhatsApp (%)")),
      notHeldByRunningQualificationSql(earlyHot),
      // A lead whose job is already pending/retrying is in the processor's
      // hands: re-selecting it only took a slot of the batch. With 25+ hot
      // leads held (queue in manual mode, arrived before the plantão), new hot
      // leads were never seeded and sat in "queued" with no job at all.
      sql`not exists (select 1 from ${schema.leadDistributionJobs} j where j.lead_id = ${schema.leads.id} and j.status in ('pending', 'retrying', 'processing'))`,
      tenantId ? eq(schema.leads.tenantId, tenantId) : undefined,
      leadId ? eq(schema.leads.id, leadId) : undefined,
    ))
    // Never-tried leads (no distribution update yet) before the ones already tried.
    .orderBy(asc(leadTemperatureRank()), sql`${schema.leads.distributionUpdatedAt} asc nulls first`, asc(schema.leads.createdAt))
    .limit(config.batchSize);

  await Promise.all(queuedLeads.map((lead) => enqueueLeadDistributionJob({ tenantId: lead.tenantId, leadId: lead.id, maxAttempts: config.maxAttempts })));
  return queuedLeads.length;
}

/**
 * A job deferred before a duty window starts can outlive the moment when the
 * roster becomes eligible. Wake it on every processor tick so the first lead
 * after the start time is not delayed by the old retry timestamp.
 */
async function wakeJobsForActiveDuty(now: Date, tenantId?: string) {
  const earlyHot = await isHotLeadEarlyDistributionEnabled();
  const db = getDatabase();
  const local = getLocalDutyParts(now);
  const rows = await db
    .select({
      id: schema.leadDistributionJobs.id,
      scheduleBranchId: schema.unitDutySchedules.branchId,
      leadBranchId: schema.leads.branchId,
    })
    .from(schema.leadDistributionJobs)
    .innerJoin(schema.leads, eq(schema.leadDistributionJobs.leadId, schema.leads.id))
    .innerJoin(
      schema.unitDutySchedules,
      and(
        eq(schema.unitDutySchedules.tenantId, schema.leads.tenantId),
        or(isNull(schema.unitDutySchedules.queueId), eq(schema.unitDutySchedules.queueId, schema.leads.queueId)),
        dutyScheduleBranchCondition(schema.unitDutySchedules.branchId, schema.leads.branchId),
      ),
    )
    .where(and(
      inArray(schema.leadDistributionJobs.status, ACTIVE_JOB_STATUSES),
      inArray(schema.leads.distributionStatus, ["queued", "unassigned", "returned_to_queue"]),
      isNull(schema.leads.corretorId),
      isNull(schema.leads.deletedAt),
      isNull(schema.leads.archivedAt),
      isNull(schema.leads.distributionRemovedAt),
      ne(schema.leads.status, "lost"),
      or(isNull(schema.leads.distributionStatus), ne(schema.leads.distributionStatus, "manual_hold")),
      automaticQualificationFilter(),
      notHeldByRunningQualificationSql(earlyHot),
      // A lead held by a lasting rule (before 02/10, manual queue, other unit, source not allowed)
      // keeps its 15-minute pause: waking it every tick put it back in every batch and starved
      // the leads that can be handed out (20/10). Only "arrived before the plantão" is woken here.
      or(
        isNull(schema.leadDistributionJobs.lastErrorCode),
        ne(schema.leadDistributionJobs.lastErrorCode, "HELD_BY_RULE"),
        sql`${schema.leadDistributionJobs.lastErrorMessage} like 'Lead chegou antes do início deste plantão%'`,
      ),
      // A lead that just hit the per-lead ceiling keeps its 5-minute pause (see job-budget.ts,
      // same rule as plantaoWakeKeepsTimeoutPause): woken every run, the same slow leads used
      // up the budget of every run and the cold wave was never reached (09/11).
      plantaoWakeAllowedCondition(schema.leadDistributionJobs.lastErrorCode, schema.leadDistributionJobs.runAfter, now),
      eq(schema.unitDutySchedules.status, "active"),
      eq(schema.unitDutySchedules.dayOfWeek, local.weekday),
      lte(schema.unitDutySchedules.startsAt, local.time),
      gt(schema.unitDutySchedules.endsAt, local.time),
      lte(schema.unitDutySchedules.validFrom, now),
      or(isNull(schema.unitDutySchedules.validUntil), gt(schema.unitDutySchedules.validUntil, now)),
      tenantId ? eq(schema.leadDistributionJobs.tenantId, tenantId) : undefined,
    ))
    .orderBy(asc(leadTemperatureRank()), asc(schema.leads.createdAt))
    .limit(200);

  const jobIds = Array.from(new Set(rows
    .filter((row) => isDutyScheduleBranchCompatible(row.scheduleBranchId, row.leadBranchId))
    .map((row) => row.id)));
  if (!jobIds.length) return 0;

  await db.update(schema.leadDistributionJobs).set({
    status: "retrying",
    runAfter: now,
    lockedAt: null,
    lockedBy: null,
    leaseExpiresAt: null,
    completedAt: null,
    // Only the "before the plantão started" reason is cleared: that is what this wake is for.
    // A lasting hold (lead before 02/10, manual queue, other unit...) keeps its message so
    // claimNextJob still sends it to the end. Clearing every message let ~30 such old hot
    // leads fill each 25-job batch and starve the leads of the day (20/10, from 11h).
    lastErrorCode: sql`case when ${schema.leadDistributionJobs.lastErrorMessage} like 'Lead chegou antes do início deste plantão%' then null else ${schema.leadDistributionJobs.lastErrorCode} end`,
    lastErrorMessage: sql`case when ${schema.leadDistributionJobs.lastErrorMessage} like 'Lead chegou antes do início deste plantão%' then null else ${schema.leadDistributionJobs.lastErrorMessage} end`,
    updatedAt: now,
  }).where(inArray(schema.leadDistributionJobs.id, jobIds));

  return jobIds.length;
}

async function getAutomationContext(tenantId: string): Promise<TenantContext | null> {
  const [director] = await getDatabase().select({ userId: schema.tenantMemberships.userId })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
    .where(and(
      eq(schema.tenantMemberships.tenantId, tenantId),
      eq(schema.tenantMemberships.role, "director"),
      eq(schema.tenantMemberships.status, "active"),
      eq(schema.user.active, true),
      eq(schema.user.status, "active"),
    ))
    .orderBy(asc(schema.tenantMemberships.createdAt))
    .limit(1);
  return director ? { userId: director.userId, tenantId, role: "director", jobTitle: "director", branchId: null } : null;
}

function sanitizeError(error: unknown) {
  const message = error instanceof Error ? error.message : "Falha inesperada no processamento.";
  return message.replace(/[\r\n]+/g, " ").slice(0, 240);
}

async function recoverExpiredJobLeases(now: Date, tenantId?: string, leadId?: string) {
  const result = await getDatabase().update(schema.leadDistributionJobs).set({
    status: "retrying",
    lockedAt: null,
    lockedBy: null,
    leaseExpiresAt: null,
    runAfter: now,
    lastErrorCode: "LEASE_EXPIRED",
    lastErrorMessage: "A execução anterior excedeu o lease e foi recuperada.",
    updatedAt: now,
  }).where(and(
    eq(schema.leadDistributionJobs.status, "processing"),
    lt(schema.leadDistributionJobs.leaseExpiresAt, now),
    tenantId ? eq(schema.leadDistributionJobs.tenantId, tenantId) : undefined,
    leadId ? eq(schema.leadDistributionJobs.leadId, leadId) : undefined,
  )).returning({ id: schema.leadDistributionJobs.id });
  return result.length;
}

async function recoverStuckLeadAssignments(now: Date, config: DistributionJobConfig, tenantId?: string, leadId?: string) {
  const cutoff = new Date(now.getTime() - config.recoveryMinutes * 60_000);
  const db = getDatabase();
  const stuck = await db.select({ id: schema.leads.id, tenantId: schema.leads.tenantId })
    .from(schema.leads)
    .where(and(
      eq(schema.leads.distributionStatus, "assigning"),
      isNull(schema.leads.corretorId),
      lte(schema.leads.distributionUpdatedAt, cutoff),
      ne(schema.leads.status, "lost"),
      or(isNull(schema.leads.distributionStatus), ne(schema.leads.distributionStatus, "manual_hold")),
      automaticQualificationFilter(),
      isNull(schema.leads.deletedAt),
      isNull(schema.leads.archivedAt),
      not(ilike(schema.leads.nome, "Lead WhatsApp (%)")),
      tenantId ? eq(schema.leads.tenantId, tenantId) : undefined,
      leadId ? eq(schema.leads.id, leadId) : undefined,
    ))
    .limit(config.batchSize);

  for (const lead of stuck) {
    const context = await getAutomationContext(lead.tenantId);
    if (!context) continue;
    const recovered = await db.transaction(async (tx) => {
      const changed = await tx.update(schema.leads).set({ distributionStatus: "queued", assignmentSource: "system_recovery", distributionUpdatedAt: now })
        .where(and(eq(schema.leads.id, lead.id), eq(schema.leads.tenantId, lead.tenantId), eq(schema.leads.distributionStatus, "assigning"), isNull(schema.leads.corretorId)))
        .returning({ id: schema.leads.id });
      if (!changed.length) return false;
      await tx.insert(schema.leadDistributionEvents).values({ id: randomUUID(), tenantId: lead.tenantId, leadId: lead.id, action: "assignment_recovered", source: "system_recovery", strategy: "automatic", reason: "Atribuição interrompida recuperada pelo motor.", actorId: context.userId, createdAt: now });
      await tx.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "lead_distribution", entidadeId: lead.id, acao: "lead.assignment_recovered" });
      return true;
    });
    if (recovered) await enqueueLeadDistributionJob({ tenantId: lead.tenantId, leadId: lead.id, maxAttempts: config.maxAttempts });
  }
  return stuck.length;
}

async function claimNextJob(workerId: string, config: DistributionJobConfig, tenantId?: string, leadId?: string) {
  const now = new Date();
  // Among due jobs, hot leads first, then warm (or no temperature), then cold.
  const [candidate] = await getDatabase().select({ id: schema.leadDistributionJobs.id, rank: leadTemperatureRank() })
    .from(schema.leadDistributionJobs)
    .leftJoin(schema.leads, eq(schema.leadDistributionJobs.leadId, schema.leads.id))
    .where(and(
      eq(schema.leadDistributionJobs.type, JOB_TYPE),
      inArray(schema.leadDistributionJobs.status, [...ACTIVE_JOB_STATUSES]),
      lte(schema.leadDistributionJobs.runAfter, now),
      or(isNull(schema.leads.distributionStatus), ne(schema.leads.distributionStatus, "manual_hold")),
      automaticQualificationFilter(),
      tenantId ? eq(schema.leadDistributionJobs.tenantId, tenantId) : undefined,
      leadId ? eq(schema.leadDistributionJobs.leadId, leadId) : undefined,
    ))
    // Leads held by a rule go last: they can't be handed out anyway, and being
    // hot/warm they used to take every batch ahead of the cold leads that can.
    .orderBy(
      sql`case when ${schema.leadDistributionJobs.lastErrorCode} = 'HELD_BY_RULE'
        or ${schema.leadDistributionJobs.lastErrorMessage} like '${sql.raw(COLD_HELD_BY_QUEUE_REASON_PREFIX)}%'
        or ${schema.leadDistributionJobs.lastErrorMessage} like 'Lead chegou antes do início deste plantão%'
        or ${schema.leadDistributionJobs.lastErrorMessage} like 'A fila está em modo manual%'
        or ${schema.leadDistributionJobs.lastErrorMessage} like 'A fila configurada pertence a outra unidade%'
        or ${schema.leadDistributionJobs.lastErrorMessage} like 'A origem %'
        or ${schema.leadDistributionJobs.lastErrorMessage} like 'Lead anterior a %' then 1 else 0 end`,
      // Temperature with aging: each rank costs 5 minutes of waiting. A strict
      // rank order starved cold leads: 100+ hot/warm jobs without an eligible
      // broker are deferred ~2 min and come back due every run, so a cold lead
      // whose broker was free never got claimed (PME 2026-10-06).
      // A job handed back by the previous run's budget counts as hot here (job-budget.ts).
      sql`${schema.leadDistributionJobs.runAfter} + (${distributionClaimRankSql(leadTemperatureRank(), schema.leadDistributionJobs.lastErrorCode)}) * interval '5 minutes'`,
      asc(schema.leadDistributionJobs.createdAt),
    )
    .limit(1);
  if (!candidate) return null;

  const [claimed] = await getDatabase().update(schema.leadDistributionJobs).set({
    status: "processing",
    attemptCount: sql`${schema.leadDistributionJobs.attemptCount} + 1`,
    lockedAt: now,
    lockedBy: workerId,
    leaseExpiresAt: new Date(now.getTime() + config.leaseSeconds * 1000),
    updatedAt: now,
  }).where(and(
    eq(schema.leadDistributionJobs.id, candidate.id),
    inArray(schema.leadDistributionJobs.status, [...ACTIVE_JOB_STATUSES]),
    lte(schema.leadDistributionJobs.runAfter, now),
    tenantId ? eq(schema.leadDistributionJobs.tenantId, tenantId) : undefined,
    leadId ? eq(schema.leadDistributionJobs.leadId, leadId) : undefined,
  )).returning();
  return claimed ? { job: claimed, rank: Number(candidate.rank) as TemperatureRank } : null;
}

/**
 * Hands a claimed job back untouched (time budget reached): same attempt count, runs again next
 * pass, marked so it goes first next time (09/11: the cold wave was handed back every run).
 */
async function releaseJob(jobId: string) {
  const now = new Date();
  await getDatabase().update(schema.leadDistributionJobs).set({
    status: "pending",
    attemptCount: sql`greatest(${schema.leadDistributionJobs.attemptCount} - 1, 0)`,
    lastErrorCode: BUDGET_RELEASED_CODE,
    lastErrorMessage: BUDGET_RELEASED_MESSAGE,
    lockedAt: null,
    lockedBy: null,
    leaseExpiresAt: null,
    runAfter: now,
    updatedAt: now,
  }).where(and(eq(schema.leadDistributionJobs.id, jobId), eq(schema.leadDistributionJobs.status, "processing")));
}

async function completeJob(jobId: string) {
  const now = new Date();
  await getDatabase().update(schema.leadDistributionJobs).set({ status: "completed", completedAt: now, lockedAt: null, lockedBy: null, leaseExpiresAt: null, lastErrorCode: null, lastErrorMessage: null, updatedAt: now }).where(eq(schema.leadDistributionJobs.id, jobId));
}

async function deferOrFailJob(
  job: typeof schema.leadDistributionJobs.$inferSelect,
  config: DistributionJobConfig,
  code: string,
  message: string,
  defer: boolean,
  runAfterOverride?: Date,
) {
  const now = new Date();
  const exhausted = !defer && job.attemptCount >= job.maxAttempts;
  const nextRunAfter = exhausted
    ? now
    : runAfterOverride ?? new Date(
      now.getTime() + (
        defer
          ? Math.max(config.retryBaseSeconds * 2, 120) * 1000
          : distributionRetryDelayMilliseconds(job.attemptCount, config.retryBaseSeconds)
      ),
    );
  await getDatabase().update(schema.leadDistributionJobs).set({
    status: exhausted ? "failed" : "retrying",
    attemptCount: defer ? sql`greatest(${schema.leadDistributionJobs.attemptCount} - 1, 0)` : job.attemptCount,
    runAfter: nextRunAfter,
    lockedAt: null,
    lockedBy: null,
    leaseExpiresAt: null,
    lastErrorCode: code,
    lastErrorMessage: message,
    completedAt: exhausted ? now : null,
    updatedAt: now,
  }).where(and(
    eq(schema.leadDistributionJobs.id, job.id),
    eq(schema.leadDistributionJobs.status, "processing"),
    job.lockedBy ? eq(schema.leadDistributionJobs.lockedBy, job.lockedBy) : undefined,
  ));
  return exhausted;
}

export async function runLeadDistributionProcessor(input: {
  tenantId?: string;
  leadId?: string;
  limit?: number;
  deadline?: number;
  /** One lead of the priority pass: the tenant-wide sweeps (offers, plantão wake-up) already ran for the pass. */
  skipTenantSweeps?: boolean;
} = {}): Promise<DistributionJobRunResult> {
  const config = await getDistributionJobConfig();
  const result: DistributionJobRunResult = { seeded: 0, claimed: 0, assigned: 0, offered: 0, outboundMessageIds: [], deferred: 0, failed: 0, skipped: 0, recoveredLeases: 0, recoveredAssignments: 0 };
  if (!config.enabled) return result;

  const effectiveConfig = { ...config, batchSize: Math.min(input.limit ?? config.batchSize, config.batchSize) };
  const now = new Date();
  // DEC-097: ownership recovery runs 24/7 — no business-hours dead-end.
  // Outbound offer/notification delivery still follows the Meta window in the
  // outbox; only the assignment itself is never delayed by the clock.
  // Slow steps are logged by name (26/10), to tell which one holds a run that does not end.
  const step = async <T,>(name: string, work: () => Promise<T>) => {
    const startedAt = Date.now();
    try {
      return await work();
    } finally {
      const ms = Date.now() - startedAt;
      if (ms >= 5_000) console.warn("[lead-distribution] slow_step", { step: name, ms });
    }
  };
  if (!input.skipTenantSweeps) await step("expire_offers", () => expireOutdatedLeadOffers(input.tenantId));
  result.recoveredLeases = await step("recover_leases", () => recoverExpiredJobLeases(now, input.tenantId, input.leadId));
  result.recoveredAssignments = await step("recover_assignments", () => recoverStuckLeadAssignments(now, effectiveConfig, input.tenantId, input.leadId));
  const awakenedDutyJobs = input.skipTenantSweeps ? 0 : await step("wake_duty_jobs", () => wakeJobsForActiveDuty(now, input.tenantId));
  if (awakenedDutyJobs > 0) {
    console.info("[lead-distribution] active_duty_jobs_awakened", {
      tenantId: input.tenantId ?? "all",
      count: awakenedDutyJobs,
      weekday: getLocalDutyParts(now).weekday,
      time: getLocalDutyParts(now).time,
    });
  }
  result.seeded = await step("seed_jobs", () => seedQueuedLeadJobs(effectiveConfig, input.tenantId, input.leadId));
  const workerId = `distribution:${randomUUID()}`;

  const claimedJobs: Array<{ job: typeof schema.leadDistributionJobs.$inferSelect; rank: TemperatureRank }> = [];
  const pastDeadline = () => input.deadline !== undefined && Date.now() >= input.deadline;
  for (let index = 0; index < effectiveConfig.batchSize; index += 1) {
    if (pastDeadline()) break;
    const claimed = await claimNextJob(workerId, effectiveConfig, input.tenantId, input.leadId);
    if (!claimed) break;
    claimedJobs.push(claimed);
    result.claimed += 1;
  }

  // In waves, hottest first: a colder lead never races a hotter one for the
  // same free broker inside a batch.
  // A job handed back by the previous run's budget goes in the first wave (job-budget.ts).
  for (const wave of groupByTemperatureRank(claimedJobs, (claimed) => distributionWaveRank(claimed.rank, claimed.job.lastErrorCode)).map((group) => group.map((claimed) => claimed.job))) {
    // 2 at a time: the jobs share a small set of DB sockets (24/10).
    await runWithConcurrency(wave, Math.min(2, wave.length || 1), async (job) => {
      // Offering a lead sends its WhatsApp inline (spacing + humanized WAHA), so one batch could
      // run for minutes. Past the run's budget the job goes back untouched to the next pass (26/10).
      if (pastDeadline()) {
        await releaseJob(job.id);
        result.skipped += 1;
        return;
      }
      const [currentLead] = await getDatabase().select({ status: schema.leads.status, qualificationStatus: schema.leads.qualificationStatus, qualificationState: schema.leads.qualificationState, distributionStatus: schema.leads.distributionStatus, deletedAt: schema.leads.deletedAt, archivedAt: schema.leads.archivedAt, nome: schema.leads.nome, queueHoldsColdLeads: queueHoldsColdLeadsSql() })
        .from(schema.leads)
        .where(and(eq(schema.leads.id, job.leadId), eq(schema.leads.tenantId, job.tenantId)))
        .limit(1);
      if (!currentLead || currentLead.deletedAt || currentLead.archivedAt || currentLead.status === "lost" || currentLead.distributionStatus === "manual_hold" || automaticDistributionHoldReason(currentLead.qualificationStatus, currentLead.qualificationState, currentLead.queueHoldsColdLeads) || /^Lead WhatsApp\s*\(/i.test(currentLead.nome?.trim() ?? "")) {
        await completeJob(job.id);
        result.skipped += 1;
        return;
      }
      const context = await getAutomationContext(job.tenantId);
      if (!context) {
        const failed = await deferOrFailJob(job, effectiveConfig, "NO_AUTOMATION_ACTOR", "Não existe Diretor ativo para auditar a distribuição automática.", true);
        if (failed) result.failed += 1; else result.deferred += 1;
        return;
      }
      try {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const distribution = await Promise.race([
          step(`lead:${job.leadId}`, () => processQueuedLead(context, job.leadId)),
          new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), LEAD_PROCESSING_TIMEOUT_MS); }),
        ]).finally(() => clearTimeout(timer));
        if (distribution === "timeout") {
          const trace = readLeadTrace(job.leadId);
          console.error("[lead-distribution] lead_timeout", { leadId: job.leadId, step: trace?.step ?? "unknown", stepAgeMs: trace ? Date.now() - trace.at : null });
          const failed = await deferOrFailJob(job, effectiveConfig, LEAD_TIMEOUT_CODE, `O processamento passou de ${LEAD_PROCESSING_TIMEOUT_MS / 1000} s na etapa ${trace?.step ?? "desconhecida"}.`, true, new Date(Date.now() + 5 * 60_000));
          if (failed) result.failed += 1; else result.deferred += 1;
          return;
        }
        clearLeadTrace(job.leadId);
        if (distribution.status === "assigned") {
          await completeJob(job.id);
          result.assigned += 1;
          return;
        }
        if (distribution.status === "manual_required") {
          await completeJob(job.id);
          result.skipped += 1;
          return;
        }
        if (distribution.status === "offered") {
          const failed = await deferOrFailJob(
            job,
            effectiveConfig,
            "AWAITING_BROKER_ACCEPTANCE",
            `Oferta ativa para corretor até ${distribution.expiresAt.toISOString()}.`,
            true,
            distribution.expiresAt,
          );
          result.offered += 1;
          if (distribution.outboundMessageId) result.outboundMessageIds.push(distribution.outboundMessageId);
          if (failed) result.failed += 1; else result.deferred += 1;
          return;
        }
        const reason = distribution.reason ?? "O lead não está pronto para atribuição automática.";
        const held = isHeldDistributionReason(reason);
        const deferred = held || isDeferredDistributionReason(reason);
        const retryAt = held
          ? new Date(Date.now() + HELD_DISTRIBUTION_RETRY_MS)
          : distribution.status === "queued" ? distribution.retryAt : undefined;
        const failed = await deferOrFailJob(job, effectiveConfig, held ? "HELD_BY_RULE" : deferred ? "AWAITING_ELIGIBILITY" : "DISTRIBUTION_CONFLICT", reason, deferred, retryAt);
        if (failed) result.failed += 1; else result.deferred += 1;
      } catch (error) {
        const failed = await deferOrFailJob(job, effectiveConfig, "PROCESSING_ERROR", sanitizeError(error), false);
        if (failed) result.failed += 1; else result.deferred += 1;
      }
    });
  }
  return result;
}

/**
 * Time budget of one scheduled run (26/10). Sending each offer inline waits on the company number's
 * spacing (up to 40 s for a critical notice) and on WAHA's humanized send (up to 30 s), so four
 * batches went past Coolify's 300 s timeout and the next run started on top of it every 2 minutes.
 * Past the budget no new batch starts and unsent offers stay queued for the WhatsApp outbox job,
 * which runs every minute.
 */
export const DISTRIBUTION_DRAIN_BUDGET_MS = 90_000;

/** Ceiling for one lead inside the job (26/10): past it the lead waits 5 minutes and the others go on. */
export const LEAD_PROCESSING_TIMEOUT_MS = 45_000;
export const DISTRIBUTION_DRAIN_BATCH_LIMIT = 20;

export async function drainLeadDistributionBacklog(input: { tenantId?: string; maxBatches?: number; budgetMs?: number } = {}) {
  const aggregate: DistributionJobRunResult & { stoppedByBudget: boolean } = { seeded: 0, claimed: 0, assigned: 0, offered: 0, outboundMessageIds: [], deferred: 0, failed: 0, skipped: 0, recoveredLeases: 0, recoveredAssignments: 0, stoppedByBudget: false };
  const maxBatches = Math.max(1, Math.min(input.maxBatches ?? 4, 10));
  const deadline = Date.now() + (input.budgetMs ?? DISTRIBUTION_DRAIN_BUDGET_MS);
  for (let batch = 0; batch < maxBatches; batch += 1) {
    if (Date.now() >= deadline) {
      aggregate.stoppedByBudget = true;
      break;
    }
    // Smaller batches with the deadline checked per lead: a single batch of 100 offers could last minutes.
    const result = await runLeadDistributionProcessor({ tenantId: input.tenantId, limit: DISTRIBUTION_DRAIN_BATCH_LIMIT, deadline });
    for (const key of ["seeded", "claimed", "assigned", "offered", "deferred", "failed", "skipped", "recoveredLeases", "recoveredAssignments"] as const) {
      aggregate[key] += result[key];
    }
    aggregate.outboundMessageIds.push(...result.outboundMessageIds);
    await runWithConcurrency(result.outboundMessageIds, 3, async (outboundMessageId) => {
      // Past the budget the message stays queued: the outbox job sends it within a minute.
      if (Date.now() >= deadline) return;
      await processMetaOutboundBatch(1, input.tenantId, outboundMessageId);
    });
    if (result.claimed === 0) break;
  }
  if (Date.now() >= deadline) aggregate.stoppedByBudget = true;
  return aggregate;
}

/**
 * Priority pass (03/11): a hot or warm lead must have a broker within 3 minutes of its
 * qualification. The backlog holds hundreds of jobs that can never be handed out (held by a
 * rule, manual hold, old leads) and each run only got through a few, so a freshly qualified
 * hot lead waited 30 minutes for its turn with eligible brokers free. This pass runs first in
 * every scheduled run (and right after a qualification that found no broker) and only looks
 * at the recently qualified hot/warm leads without a broker, oldest qualification first.
 */
export const PRIORITY_DISTRIBUTION_WINDOW_MS = 6 * 60 * 60_000;
export const PRIORITY_DISTRIBUTION_BUDGET_MS = 25_000;
export const PRIORITY_DISTRIBUTION_LIMIT = 10;

async function findPriorityDistributionLeads(now: Date, limit: number, tenantId?: string, leadId?: string) {
  const earlyHot = await isHotLeadEarlyDistributionEnabled();
  return getDatabase().select({ id: schema.leads.id, tenantId: schema.leads.tenantId })
    .from(schema.leads)
    .where(and(
      inArray(schema.leads.qualificationStatus, ["hot", "warm"]),
      isNull(schema.leads.corretorId),
      inArray(schema.leads.distributionStatus, ["queued", "unassigned", "returned_to_queue"]),
      ne(schema.leads.status, "lost"),
      isNull(schema.leads.deletedAt),
      isNull(schema.leads.archivedAt),
      isNull(schema.leads.distributionRemovedAt),
      not(ilike(schema.leads.nome, "Lead WhatsApp (%)")),
      notHeldByRunningQualificationSql(earlyHot),
      // Raw SQL: the driver does not serialize a Date here (every priority pass failed from 03/11 to 04/11).
      sql`coalesce(${schema.leads.qualificationCompletedAt}, ${schema.leads.updatedAt}) > ${new Date(now.getTime() - PRIORITY_DISTRIBUTION_WINDOW_MS).toISOString()}::timestamptz`,
      // A job waiting for its retry time (held by a rule, offer still open) keeps its own pace.
      sql`not exists (select 1 from ${schema.leadDistributionJobs} j where j.lead_id = ${schema.leads.id} and j.status in ('pending', 'retrying', 'processing') and (j.status = 'processing' or j.run_after > ${now.toISOString()}::timestamptz))`,
      tenantId ? eq(schema.leads.tenantId, tenantId) : undefined,
      leadId ? eq(schema.leads.id, leadId) : undefined,
    ))
    .orderBy(sql`coalesce(${schema.leads.qualificationCompletedAt}, ${schema.leads.createdAt}) asc`)
    .limit(limit);
}

type PriorityDistributionDeps = {
  findLeads: typeof findPriorityDistributionLeads;
  expireOffers: typeof expireOutdatedLeadOffers;
  ensureJob: typeof enqueueLeadDistributionJob;
  processLead: typeof runLeadDistributionProcessor;
  sendOffer: (tenantId: string, outboundMessageId: string) => Promise<unknown>;
};

const priorityDistributionDeps: PriorityDistributionDeps = {
  findLeads: findPriorityDistributionLeads,
  expireOffers: expireOutdatedLeadOffers,
  ensureJob: enqueueLeadDistributionJob,
  processLead: runLeadDistributionProcessor,
  sendOffer: (tenantId, outboundMessageId) => processMetaOutboundBatch(1, tenantId, outboundMessageId),
};

export async function runPriorityLeadDistribution(
  input: { tenantId?: string; leadId?: string; budgetMs?: number; limit?: number } = {},
  overrides: Partial<PriorityDistributionDeps> = {},
) {
  const deps = { ...priorityDistributionDeps, ...overrides };
  const deadline = Date.now() + (input.budgetMs ?? PRIORITY_DISTRIBUTION_BUDGET_MS);
  const aggregate = { leads: 0, claimed: 0, assigned: 0, offered: 0, deferred: 0, failed: 0, skipped: 0, stoppedByBudget: false };
  const now = new Date();
  const leads = await deps.findLeads(now, input.limit ?? PRIORITY_DISTRIBUTION_LIMIT, input.tenantId, input.leadId);
  aggregate.leads = leads.length;
  if (!leads.length) return aggregate;
  // Once for the pass: an expired offer frees the lead for the next broker.
  await deps.expireOffers(input.tenantId);
  for (const lead of leads) {
    if (Date.now() >= deadline) {
      aggregate.stoppedByBudget = true;
      break;
    }
    // The lead's own job, created now when it has none (the active-job index keeps it unique).
    await deps.ensureJob({ tenantId: lead.tenantId, leadId: lead.id });
    const result = await deps.processLead({ tenantId: lead.tenantId, leadId: lead.id, limit: 1, deadline, skipTenantSweeps: true });
    for (const key of ["claimed", "assigned", "offered", "deferred", "failed", "skipped"] as const) aggregate[key] += result[key];
    // The offer goes out now; past the budget the outbox job sends it within a minute.
    await runWithConcurrency(result.outboundMessageIds, 3, async (outboundMessageId) => {
      if (Date.now() >= deadline) return;
      await deps.sendOffer(lead.tenantId, outboundMessageId);
    });
  }
  return aggregate;
}

/** Retries after a qualification that found no broker, so the 3-minute target does not depend on the scheduler. */
export const PRIORITY_RETRY_DELAYS_MS = [60_000, 150_000] as const;

export function schedulePriorityDistributionRetries(
  tenantId: string,
  leadId: string,
  delays: readonly number[] = PRIORITY_RETRY_DELAYS_MS,
  run: (input: { tenantId: string; leadId: string; limit: number }) => Promise<unknown> = (input) => runPriorityLeadDistribution(input),
) {
  for (const delay of delays) {
    const timer = setTimeout(() => {
      void run({ tenantId, leadId, limit: 1 }).catch((error) => {
        console.warn("[lead-distribution] priority_retry_failed", { tenantId, leadId, message: sanitizeError(error) });
      });
    }, delay);
    timer.unref?.();
  }
}

export async function getLeadDistributionJobHealth(tenantId?: string) {
  try {
    const db = getDatabase();
    const rows = await db.select({ status: schema.leadDistributionJobs.status, total: sql<number>`count(*)` })
      .from(schema.leadDistributionJobs)
      .where(tenantId ? eq(schema.leadDistributionJobs.tenantId, tenantId) : undefined)
      .groupBy(schema.leadDistributionJobs.status);
    const counts = new Map(rows.map((row) => [row.status, Number(row.total)]));
    return { available: true, pending: counts.get("pending") ?? 0, retrying: counts.get("retrying") ?? 0, processing: counts.get("processing") ?? 0, failed: counts.get("failed") ?? 0, completed: counts.get("completed") ?? 0 };
  } catch (error) {
    const databaseError = error as { code?: string; cause?: { code?: string } };
    if (databaseError.code === "42P01" || databaseError.cause?.code === "42P01") return { available: false, pending: 0, retrying: 0, processing: 0, failed: 0, completed: 0 };
    throw error;
  }
}

import "server-only";

import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, lte, or, gt, sql } from "drizzle-orm";
import type { TenantContext } from "@/shared/auth/types";
import { getDatabase, schema } from "@/shared/db";
import type { DutyWindow } from "./duty-presence-domain";
import { matchesDutyHistoryAttribution } from "./duty-history-attribution";
import { inContextUnit } from "@/shared/auth/unit-scope";

const HISTORY_LIMIT = 200;

/** Read-only reconstruction. Old queue events may not identify the exact plantão. */
export async function getDutyOccurrenceHistory(
  context: TenantContext,
  scheduleId: string,
  queueIds: string[],
  window: DutyWindow,
) {
  const db = getDatabase();
  const roster = await db.select({
    id: schema.dutyRosterAssignments.id,
    brokerId: schema.dutyRosterAssignments.brokerId,
    brokerName: schema.user.name,
    branchId: schema.dutyRosterAssignments.branchId,
    branchName: schema.branches.name,
  }).from(schema.dutyRosterAssignments)
    .innerJoin(schema.user, eq(schema.dutyRosterAssignments.brokerId, schema.user.id))
    .leftJoin(schema.branches, and(eq(schema.branches.id, schema.dutyRosterAssignments.branchId), eq(schema.branches.tenantId, context.tenantId)))
    .where(and(
      eq(schema.dutyRosterAssignments.tenantId, context.tenantId),
      eq(schema.dutyRosterAssignments.scheduleId, scheduleId),
      or(isNull(schema.dutyRosterAssignments.dutyDate), eq(schema.dutyRosterAssignments.dutyDate, window.dutyDate)),
      lte(schema.dutyRosterAssignments.validFrom, window.startsAt),
      or(gt(schema.dutyRosterAssignments.validUntil, window.startsAt), isNull(schema.dutyRosterAssignments.validUntil)),
      context.role === "manager" && context.branchId ? inContextUnit(schema.dutyRosterAssignments.branchId, context) : undefined,
    )).orderBy(asc(schema.user.name));

  const [offers, manualEvents, offerEvents, presenceRows] = await Promise.all([
    db.select({
      id: schema.leadOffers.id,
      leadId: schema.leadOffers.leadId,
      leadName: schema.leads.nome,
      brokerId: schema.leadOffers.brokerId,
      brokerName: schema.user.name,
      queueId: schema.leads.queueId,
      dutyScheduleId: schema.leadOffers.dutyScheduleId,
      status: schema.leadOffers.status,
      assignedAt: schema.leadOffers.acceptedAt,
      offeredAt: schema.leadOffers.offeredAt,
    }).from(schema.leadOffers)
      .innerJoin(schema.leads, and(eq(schema.leadOffers.leadId, schema.leads.id), eq(schema.leads.tenantId, context.tenantId)))
      .innerJoin(schema.user, eq(schema.leadOffers.brokerId, schema.user.id))
      .where(and(
        eq(schema.leadOffers.tenantId, context.tenantId),
        or(
          eq(schema.leadOffers.dutyScheduleId, scheduleId),
          and(
            isNull(schema.leadOffers.dutyScheduleId),
            or(
              queueIds.length ? inArray(schema.leads.queueId, queueIds) : sql`false`,
              sql`exists (
                select 1 from lead_distribution_events legacy_offer_event
                where legacy_offer_event.tenant_id = ${context.tenantId}
                  and legacy_offer_event.lead_id = ${schema.leadOffers.leadId}
                  and legacy_offer_event.action = 'offer_sent'
                  and legacy_offer_event.metadata->>'offerId' = ${schema.leadOffers.id}
                  and legacy_offer_event.metadata->>'scheduleId' = ${scheduleId}
                  and legacy_offer_event.metadata->>'dutyDate' = ${window.dutyDate}
              )`,
            ),
          ),
        ),
        gte(schema.leadOffers.offeredAt, window.startsAt),
        lt(schema.leadOffers.offeredAt, window.endsAt),
        context.role === "manager" && context.branchId ? sql`exists (select 1 from lead_distribution_events scoped_offer where scoped_offer.tenant_id = ${context.tenantId} and scoped_offer.lead_id = ${schema.leadOffers.leadId} and scoped_offer.new_owner_id = ${schema.leadOffers.brokerId} and scoped_offer.action = 'offer_sent' and scoped_offer.to_branch_id = ${context.branchId} and scoped_offer.created_at >= ${window.startsAt} and scoped_offer.created_at < ${window.endsAt})` : undefined,
      )).orderBy(asc(schema.leadOffers.offeredAt)).limit(HISTORY_LIMIT + 1),
    db.select({
      id: schema.leadDistributionEvents.id,
      leadId: schema.leadDistributionEvents.leadId,
      leadName: schema.leads.nome,
      brokerId: schema.leadDistributionEvents.newOwnerId,
      brokerName: schema.user.name,
      queueId: schema.leads.queueId,
      assignedAt: schema.leadDistributionEvents.createdAt,
      metadata: schema.leadDistributionEvents.metadata,
    }).from(schema.leadDistributionEvents)
      .innerJoin(schema.leads, and(eq(schema.leadDistributionEvents.leadId, schema.leads.id), eq(schema.leads.tenantId, context.tenantId)))
      .leftJoin(schema.user, eq(schema.leadDistributionEvents.newOwnerId, schema.user.id))
      .where(and(
        eq(schema.leadDistributionEvents.tenantId, context.tenantId),
        inArray(schema.leadDistributionEvents.action, ["assigned", "routed_and_assigned"]),
        or(
          sql`${schema.leadDistributionEvents.metadata}->>'dutyScheduleId' = ${scheduleId}`,
          and(
            sql`${schema.leadDistributionEvents.metadata}->>'dutyScheduleId' is null`,
            or(
              queueIds.length ? inArray(schema.leads.queueId, queueIds) : sql`false`,
              sql`${schema.leadDistributionEvents.metadata}->>'scheduleId' = ${scheduleId} and ${schema.leadDistributionEvents.metadata}->>'dutyDate' = ${window.dutyDate}`,
            ),
          ),
        ),
        isNotNull(schema.leadDistributionEvents.newOwnerId),
        gte(schema.leadDistributionEvents.createdAt, window.startsAt),
        lt(schema.leadDistributionEvents.createdAt, window.endsAt),
        context.role === "manager" && context.branchId ? inContextUnit(schema.leadDistributionEvents.toBranchId, context) : undefined,
      )).orderBy(asc(schema.leadDistributionEvents.createdAt)).limit(HISTORY_LIMIT + 1),
    db.select({ metadata: schema.leadDistributionEvents.metadata, queueId: schema.leadDistributionEvents.toQueueId })
      .from(schema.leadDistributionEvents)
      .where(and(
        eq(schema.leadDistributionEvents.tenantId, context.tenantId),
        eq(schema.leadDistributionEvents.action, "offer_sent"),
        or(
          queueIds.length ? inArray(schema.leadDistributionEvents.toQueueId, queueIds) : sql`false`,
          sql`${schema.leadDistributionEvents.metadata}->>'scheduleId' = ${scheduleId} and ${schema.leadDistributionEvents.metadata}->>'dutyDate' = ${window.dutyDate}`,
        ),
        gte(schema.leadDistributionEvents.createdAt, window.startsAt),
        lt(schema.leadDistributionEvents.createdAt, window.endsAt),
        context.role === "manager" && context.branchId ? inContextUnit(schema.leadDistributionEvents.toBranchId, context) : undefined,
      )).limit(HISTORY_LIMIT + 1),
    db.select({ status: schema.dutyPresenceConfirmations.status })
      .from(schema.dutyPresenceConfirmations)
      .where(and(
        eq(schema.dutyPresenceConfirmations.tenantId, context.tenantId),
        eq(schema.dutyPresenceConfirmations.scheduleId, scheduleId),
        eq(schema.dutyPresenceConfirmations.dutyDate, window.dutyDate),
        context.role === "manager" && context.branchId ? sql`exists (select 1 from duty_roster_assignments scoped_roster where scoped_roster.id = ${schema.dutyPresenceConfirmations.assignmentId} and scoped_roster.tenant_id = ${context.tenantId} and scoped_roster.branch_id = ${context.branchId})` : undefined,
      )),
  ]);
  const matchedOfferEvents = offerEvents.filter((event) => {
    const metadata = event.metadata as { offerId?: unknown; scheduleId?: unknown; dutyScheduleId?: unknown; dutyDate?: unknown } | null;
    return matchesDutyHistoryAttribution({
      dutyScheduleId: typeof metadata?.dutyScheduleId === "string" ? metadata.dutyScheduleId : null,
      queueId: event.queueId,
      metadata,
      scheduleId,
      dutyDate: window.dutyDate,
      queueIds,
    });
  });
  const exactOfferIds = new Set(matchedOfferEvents.flatMap((event) => {
    const metadata = event.metadata as { offerId?: unknown; dutyScheduleId?: unknown } | null;
    return metadata?.dutyScheduleId === scheduleId && typeof metadata.offerId === "string" ? [metadata.offerId] : [];
  }));
  const legacyOfferIds = new Set(matchedOfferEvents.flatMap((event) => {
    const metadata = event.metadata as { offerId?: unknown; dutyScheduleId?: unknown } | null;
    return !metadata?.dutyScheduleId && typeof metadata?.offerId === "string" ? [metadata.offerId] : [];
  }));
  const legacyManualEvents = manualEvents.filter((row) => {
    const metadata = row.metadata as { scheduleId?: unknown; dutyScheduleId?: unknown; dutyDate?: unknown } | null;
    return matchesDutyHistoryAttribution({
      dutyScheduleId: typeof metadata?.dutyScheduleId === "string" ? metadata.dutyScheduleId : null,
      queueId: row.queueId,
      metadata,
      scheduleId,
      dutyDate: window.dutyDate,
      queueIds,
    });
  });
  const matchingOffers = offers.filter((row) => row.dutyScheduleId === scheduleId
    || (row.dutyScheduleId === null && (queueIds.includes(row.queueId ?? "") || legacyOfferIds.has(row.id))));

  const distributions = [
    ...matchingOffers.filter((row) => row.assignedAt).map((row) => ({
      id: row.id, leadId: row.leadId, leadName: row.leadName,
      brokerId: row.brokerId, brokerName: row.brokerName,
      assignedAt: row.assignedAt!, kind: "Aceite da oferta", exact: exactOfferIds.has(row.id),
    })),
    ...legacyManualEvents.filter((row) => row.brokerId).map((row) => ({
      id: row.id, leadId: row.leadId, leadName: row.leadName,
      brokerId: row.brokerId!, brokerName: row.brokerName ?? "Corretor não encontrado",
      assignedAt: row.assignedAt, kind: "Atribuição manual",
      exact: (row.metadata as { dutyScheduleId?: unknown } | null)?.dutyScheduleId === scheduleId,
    })),
  ].sort((first, second) => first.assignedAt.getTime() - second.assignedAt.getTime()).slice(0, HISTORY_LIMIT);

  // Leads per broker in this occurrence (each lead once per broker), with the
  // broker's unit. Who received a lead without being on the roster still shows.
  const leadsByBroker = new Map<string, Set<string>>();
  for (const entry of distributions) leadsByBroker.set(entry.brokerId, (leadsByBroker.get(entry.brokerId) ?? new Set()).add(entry.leadId));
  const rosterIds = new Set(roster.map((entry) => entry.brokerId));
  const outsiders = [...leadsByBroker.keys()].filter((brokerId) => !rosterIds.has(brokerId));
  const outsiderRows = outsiders.length
    ? await db.select({ brokerId: schema.tenantMemberships.userId, branchName: schema.branches.name })
      .from(schema.tenantMemberships)
      .leftJoin(schema.branches, and(eq(schema.branches.id, schema.tenantMemberships.branchId), eq(schema.branches.tenantId, context.tenantId)))
      .where(and(eq(schema.tenantMemberships.tenantId, context.tenantId), inArray(schema.tenantMemberships.userId, outsiders)))
    : [];
  const outsiderBranch = new Map(outsiderRows.map((row) => [row.brokerId, row.branchName]));
  const seenBrokers = new Set<string>();
  const brokers = [
    ...roster.filter((entry) => !seenBrokers.has(entry.brokerId) && seenBrokers.add(entry.brokerId)).map((entry) => ({
      brokerId: entry.brokerId, brokerName: entry.brokerName, branchName: entry.branchName ?? null,
      leads: leadsByBroker.get(entry.brokerId)?.size ?? 0, onRoster: true,
    })),
    ...outsiders.map((brokerId) => ({
      brokerId,
      brokerName: distributions.find((entry) => entry.brokerId === brokerId)?.brokerName ?? "Corretor",
      branchName: outsiderBranch.get(brokerId) ?? null,
      leads: leadsByBroker.get(brokerId)?.size ?? 0,
      onRoster: false,
    })),
  ].sort((a, b) => b.leads - a.leads || a.brokerName.localeCompare(b.brokerName, "pt-BR"));

  await db.insert(schema.auditLogs).values({ id: randomUUID(), userId: context.userId, entidade: "duty_occurrence", entidadeId: `${scheduleId}:${window.dutyDate}`, acao: "duty_occurrence_history.viewed" });

  return {
    roster, distributions, brokers,
    offers: { total: offers.length, accepted: offers.filter((row) => row.status === "ACCEPTED").length, declined: offers.filter((row) => row.status === "DECLINED").length, expired: offers.filter((row) => row.status === "EXPIRED").length },
    confirmations: { total: presenceRows.length, confirmed: presenceRows.filter((row) => row.status === "confirmed").length },
    truncated: offers.length > HISTORY_LIMIT || manualEvents.length > HISTORY_LIMIT || offerEvents.length > HISTORY_LIMIT,
  };
}

import "server-only";

import { randomUUID } from "node:crypto";
import { and, count, eq, gt, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { getDatabase, schema } from "@/shared/db";
import { resolveSystemUserId } from "@/shared/tenant/system-user";
import { enqueueMetaTemplateMessage, processMetaOutboundBatch } from "@/features/communication-channels/outbound-service";
import { buildLeadAssignmentConfirmedVariables, buildLeadOfferVariables } from "@/features/communication-channels/templates";
import { enqueueLeadEffectTx } from "@/features/leads/webhooks/services/lead-effect-outbox";
import { signalLeadOwnershipChange } from "./ownership-signal";
import { buildDeclinedLeadReleaseUpdate } from "@/features/leads/decline-policy";
import { startServiceOnFirstMessage } from "@/features/leads/start-service-on-message";
import { META_CLOUD_PROVIDER } from "@/features/communication-channels/types";
import { reserveQueueCapacitySlot } from "./queue-capacity";
import { loadDutyStartIntervalAnchors } from "./duty-start-interval-server";
import { evaluateBrokerOfferPacing, isOfferPacingEnabled, type OfferPacingConfig, type PacingOffer } from "./offer-pacing";

import { normalizePhone } from "@/shared/utils/phone";
import { buildManualOfferLeadReleaseUpdate, buildPendingLeadOfferLeadUpdate, isBlockingActiveOffer, LEAD_OFFER_ACCEPT_GRACE_MS, resolveLeadOfferAcceptance } from "./domain";
import { isBrokerRunningInDuty } from "./active-queue-duty-roster";
import { formatLeadTypeLabel, readSourcePlanType } from "./lead-type-label";
import { buildLeadClientInfo, buildLeadOfferSummary } from "@/features/leads/client-info";
import { getRelevantDutyWindow, isDutyWindowActive } from "./duty-presence-domain";
import { postSaleTransferAuditAction } from "./post-sale-transfer";
import { traceLeadStep } from "./distribution-trace";
import { loadReceivedInDayByBroker, pickNextByReceivedInDay, type ReceiptGap } from "./received-in-day";
import { chooseManualQueuePick, manualQueueSettingKey, manualQueueSettingKeyForBroker, parseManualQueueValue } from "./duty-queue-order";
import { buildPlantaoPriorityOfferMetadata, type PlantaoPriorityOfferInput } from "./plantao-priority-core";
import { parseTurnCredit, turnCreditSettingKey } from "./duty-approval-catchup";
import { tryDistributionPickLock, tryDistributionPickLockOnce } from "./distribution-pick-lock";

/**
 * Tenants without an official (Meta) WhatsApp channel cannot deliver offers by
 * WhatsApp. Their offers stay PENDING in the CRM (in-app / push only) instead of
 * failing the send and being cancelled.
 */
async function tenantHasActiveMetaChannel(tenantId: string) {
  const [channel] = await getDatabase().select({ id: schema.communicationChannels.id })
    .from(schema.communicationChannels)
    .where(and(
      eq(schema.communicationChannels.tenantId, tenantId),
      inArray(schema.communicationChannels.provider, [META_CLOUD_PROVIDER, "meta_cloud_api", "meta_cloud"]),
      eq(schema.communicationChannels.status, "active"),
    ))
    .limit(1);
  return Boolean(channel);
}

function samePhone(left: string, right: string) {
  const a = normalizePhone(left);
  const b = normalizePhone(right);
  return Boolean(a && b) && (a === b || a.endsWith(b) || b.endsWith(a) || a.slice(-11) === b.slice(-11));
}

function readLeadFormValue(formData: unknown, keys: string[]) {
  if (!formData || typeof formData !== "object" || Array.isArray(formData)) return null;
  const record = formData as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

export type LeadOfferStatus = "PENDING" | "SENT" | "DELIVERED" | "READ" | "ACCEPTED" | "DECLINED" | "EXPIRED" | "LOST" | "CANCELLED";

const ACTIVE_OFFER_STATUSES: LeadOfferStatus[] = ["PENDING", "SENT", "DELIVERED", "READ"];

/** Responses without a provider message id are safe only when unambiguous. */
export function selectUnambiguousActiveOffer<T extends { status: string }>(offers: T[]) {
  const active = offers.filter((offer) => ACTIVE_OFFER_STATUSES.includes(offer.status as LeadOfferStatus));
  return active.length === 1 ? active[0] : null;
}

/** DEC-154: a lead with an active offer cannot take another one, whichever broker is picked. */
export function leadHasBlockingOffer(offers: Array<{ status: string; offeredAt?: Date | null; expiresAt: Date; outboundMessageId?: string | null }>, now: Date) {
  return offers.some((offer) => isBlockingActiveOffer(offer, now));
}

type DatabaseLike = ReturnType<typeof getDatabase>;

/**
 * Offers a set of brokers received in a queue that matter for pacing: anything
 * inside the interval window plus offers still awaiting a response.
 */
export async function loadBrokerPacingOffers(database: DatabaseLike, input: { tenantId: string; queueId: string; brokerIds: string[]; intervalMinutes: number; now: Date }) {
  const byBroker = new Map<string, PacingOffer[]>(input.brokerIds.map((id) => [id, []]));
  if (!input.brokerIds.length) return byBroker;
  const since = new Date(input.now.getTime() - Math.max(0, input.intervalMinutes) * 60_000);
  const rows = await database
    .select({ brokerId: schema.leadOffers.brokerId, status: schema.leadOffers.status, offeredAt: schema.leadOffers.offeredAt, expiresAt: schema.leadOffers.expiresAt })
    .from(schema.leadOffers)
    .innerJoin(schema.leads, eq(schema.leadOffers.leadId, schema.leads.id))
    .where(and(
      eq(schema.leadOffers.tenantId, input.tenantId),
      eq(schema.leads.queueId, input.queueId),
      inArray(schema.leadOffers.brokerId, input.brokerIds),
      or(gte(schema.leadOffers.offeredAt, since), and(inArray(schema.leadOffers.status, ACTIVE_OFFER_STATUSES), gt(schema.leadOffers.expiresAt, input.now))),
    ));
  for (const row of rows) byBroker.get(row.brokerId)?.push({ status: row.status, offeredAt: row.offeredAt, expiresAt: row.expiresAt });
  return byBroker;
}

/**
 * Rows from an `inArray` query come back in the database's order, not the
 * ranking's. Without this, the broker with the most leads of the plantão could
 * get the offer ahead of one with fewer (20/10: Barbara 5 and Luciana 6 over
 * Luiz and Marco with 3, all free).
 */
export function orderByPreference<T extends { id: string }>(rows: readonly T[], preferredIds: readonly string[]): T[] {
  const rank = new Map(preferredIds.map((id, index) => [id, index]));
  return [...rows].sort((left, right) => (rank.get(left.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(right.id) ?? Number.MAX_SAFE_INTEGER));
}

/** Registro da prioridade por tipo de plantão no offer_sent; erro = sem registro, nunca sem oferta. */
function plantaoPriorityMetadata(
  decision: PlantaoPriorityOfferInput | undefined,
  offeredBrokerId: string,
  picks: { baseline: string | null; weighted: string | null } | null,
) {
  if (!decision) return {};
  try {
    return {
      plantaoPriority: buildPlantaoPriorityOfferMetadata({
        decision,
        offeredBrokerId,
        baselineBrokerId: picks?.baseline ?? decision.baselineFirstBrokerId,
        weightedBrokerId: picks?.weighted ?? decision.weightedFirstBrokerId,
      }),
    };
  } catch {
    return {};
  }
}

export async function createLeadOffersForBrokers(input: {
  tenantId: string;
  leadId: string;
  brokerIds: string[];
  responseTimeoutMinutes?: number;
  requestedBy?: string | null;
  expectedCurrentBrokerId?: string | null;
  targetBranchId: string;
  cycleStartedAt?: Date | null;
  queueId?: string | null;
  capacityPerBroker?: number | null;
  /** Automatic offers only: interval / max-pending rules per broker (see offer-pacing.ts). */
  pacing?: OfferPacingConfig | null;
  /** Intervalo de início de plantão (11/11): corretores cujo plantão está no intervalo; checado de novo sob trava. */
  startIntervalBrokerIds?: string[];
  assignmentSource?: "automatic_offer" | "manual_offer";
  /** Resolved by the manual service from the lead's current queue, never client input. */
  postSaleExemptionQueueName?: string;
  dutyScheduleIds?: string[];
  dutyScheduleIdByBroker?: Record<string, string>;
  /**
   * Automatic distribution only (DEC-154): each claim takes the per-tenant
   * `distribution-pick` lock, re-reads what every remaining broker received in
   * the operation day on that broker's active plantão (or without a plantão) and
   * claims for the one with fewest. brokerIds keeps breaking ties. Without it,
   * brokerIds order is final.
   */
  fairPick?: { since: Date; gap?: ReceiptGap | null; tierByBroker?: Record<string, number>; branchIdByBroker?: Record<string, string>; scheduleIdByBroker?: Record<string, string> };
  /** Read and rotate a live occurrence's director-managed queue under the same pick lock. */
  manualPick?: {
    dutyDateBySchedule: Record<string, string>;
    scheduleIdByBroker: Record<string, string | null | undefined>;
    rosterBrokerIdsBySchedule: Record<string, string[]>;
    branchIdByBroker?: Record<string, string>;
    /** Plantão rotation (29/10): the queue exists for every occurrence, created from the arrival order. */
    rotation?: boolean;
  };
  /**
   * Prioridade por tipo de plantão (2026-11-10). Modo "on": a escolha sob trava usa
   * os fatores de carga. Modo "shadow": a escolha fica a de hoje e a ponderada só vai
   * para o metadata do offer_sent. Ausente: comportamento anterior.
   */
  plantaoPriority?: PlantaoPriorityOfferInput;
}) {
  const db = getDatabase();
  // Same bounds as the "SLA de Aceite" setting (1–1440 min).
  const timeoutMinutes = Math.max(1, Math.min(input.responseTimeoutMinutes ?? 3, 1440));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + timeoutMinutes * 60_000);

  // 1. Fetch lead details
  const [lead] = await db
    .select({
      id: schema.leads.id,
      nome: schema.leads.nome,
      branchId: schema.leads.branchId,
      tipo: schema.leads.tipo,
      email: schema.leads.email,
      formData: schema.leads.formData,
      sourceMetadata: schema.leads.sourceMetadata,
      sourceChannel: schema.leads.sourceChannel,
      qualificationDetails: schema.leads.qualificationDetails,
    })
    .from(schema.leads)
    .where(and(eq(schema.leads.id, input.leadId), eq(schema.leads.tenantId, input.tenantId)))
    .limit(1);

  if (!lead) throw new Error("Lead não encontrado.");

  const leadTypeLabel = formatLeadTypeLabel(lead.tipo, lead.sourceMetadata);
  // The template's "Produto de interesse" carries what the client told us
  // (plan · lives · ages · city · interest), so the broker decides with it.
  const produtoInteresse = buildLeadOfferSummary(lead, readLeadFormValue(lead.formData, [
    "produtoInteresse", "produto_interesse", "planoInteresse", "plano_interesse", "interesse",
  ]) ?? readSourcePlanType(lead.sourceMetadata) ?? leadTypeLabel);

  // 2. Fetch brokers info, kept in the caller's order: brokerIds comes ranked
  // (fewest leads in the plantão first) and the first broker that passes the
  // checks below gets the offer.
  const fetchedBrokers = await db
    .select({
      id: schema.user.id,
      name: schema.user.name,
      phone: schema.brokerProfiles.phone,
    })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
    .leftJoin(
      schema.brokerProfiles,
      and(
        eq(schema.brokerProfiles.userId, schema.user.id),
        eq(schema.brokerProfiles.tenantId, input.tenantId),
      ),
    )
    .where(
      and(
        eq(schema.tenantMemberships.tenantId, input.tenantId),
        eq(schema.tenantMemberships.role, "broker"),
        eq(schema.tenantMemberships.status, "active"),
        inArray(schema.user.id, input.brokerIds),
      ),
    );
  const brokers = orderByPreference(fetchedBrokers, input.brokerIds);

  // The pre-read only avoids querying active offers for an ordinary
  // round_robin pick. Manual queue values are always read inside the pick
  // transaction after acquiring the shared advisory lock.
  const manualQueueKeys = input.manualPick
    ? [...new Set(Object.values(input.manualPick.scheduleIdByBroker).filter((id): id is string => Boolean(id)))].flatMap((scheduleId) => {
      const dutyDate = input.manualPick!.dutyDateBySchedule[scheduleId];
      return dutyDate ? [manualQueueSettingKey(scheduleId, dutyDate)] : [];
    })
    : [];
  const automaticScheduleQueueKey = input.manualPick
    ? manualQueueSettingKeyForBroker(input.manualPick, brokers[0]?.id)
    : null;
  const manualQueueMayBeActive = input.manualPick?.rotation && automaticScheduleQueueKey ? true : automaticScheduleQueueKey
    ? (await db.select({ key: schema.systemSettings.key }).from(schema.systemSettings).where(eq(schema.systemSettings.key, automaticScheduleQueueKey))).length > 0
    : false;

  const createdOffers: Array<{ offerId: string; brokerId: string; whatsappMessageId?: string }> = [];
  const claimedBrokerIds: string[] = [];
  let capacityReached = false;
  let pacingBlocked = false;
  // Rotation (30/10): the turn is only decided under the pick lock. Busy lock: the lead waits a few
  // seconds instead of going to the automatic first broker (Stephanie, PREMIUM 30/10, got 6 leads
  // out of turn that way while two leads were picked at the same time).
  let rotationBusy = false;
  let permanentDeliveryFailure = false;
  const whatsappEnabled = await tenantHasActiveMetaChannel(input.tenantId);

  // DEC-154: with the fair pick, a lead that already has an active offer is
  // left alone here, instead of taking the pick lock once per broker.
  const leadOffers = input.fairPick || manualQueueMayBeActive
    ? await db
      .select({ status: schema.leadOffers.status, offeredAt: schema.leadOffers.offeredAt, expiresAt: schema.leadOffers.expiresAt, outboundMessageId: schema.leadOffers.outboundMessageId })
      .from(schema.leadOffers)
      .where(and(eq(schema.leadOffers.tenantId, input.tenantId), eq(schema.leadOffers.leadId, input.leadId), gt(schema.leadOffers.expiresAt, now)))
      .limit(50)
    : [];
  const pending: typeof brokers = (input.fairPick || manualQueueMayBeActive) && leadHasBlockingOffer(leadOffers, now) ? [] : [...brokers];
  // Once the pick lock was busy for this lead, the remaining claims recount without it.
  let pickLockBusy = false;
  while (pending.length) {
    let broker = pending[0];
    let destinationPhone = broker.phone;
    const offerId = randomUUID();
    let manualRotation: { key: string; nextOrder: string[]; credit?: { key: string; value: Record<string, number> } } | null = null;
    // Sem escolha sob trava (rodízio), o plantão sai do primeiro do pré-ranking: usa o do serviço.
    let priorityPicks: { baseline: string | null; weighted: string | null } | null = input.plantaoPriority
      ? { baseline: input.plantaoPriority.baselineFirstBrokerId, weighted: input.plantaoPriority.weightedFirstBrokerId }
      : null;
    const claimStatus = await db.transaction(async (tx) => {
      let pickLockAcquired = false;
      let automaticBrokerId: string | null = pending[0]?.id ?? null;
      if (input.fairPick) {
        // DEC-154: read the counts, choose and record the offer under one
        // per-tenant lock, so the next pick sees this one. Held only for this
        // DB-only transaction; WhatsApp is sent after the commit.
        // Never wait long for it: a claim queued behind other jobs pushed whole runs
        // past the 45 s per-lead cap (27/10). Try for up to ~2 s, once per lead.
        // Busy lock: still recount fresh (only the tiny window between this read and
        // the commit stays unserialized), never fall back to the stale pre-read order.
        pickLockAcquired = !pickLockBusy && await tryDistributionPickLock(tx, input.tenantId);
        if (!pickLockAcquired) pickLockBusy = true;
        const pendingIds = pending.map((candidate) => candidate.id);
        const received = await loadReceivedInDayByBroker(tx, input.tenantId, pendingIds, input.fairPick.since, input.fairPick.scheduleIdByBroker, input.fairPick.gap);
        const baselinePick = pickNextByReceivedInDay(pendingIds, received, input.fairPick.tierByBroker);
        automaticBrokerId = baselinePick;
        if (input.plantaoPriority) {
          // Mesma regra do ranking (plantao-priority-core). Erro aqui nunca trava a oferta.
          let weightedPick = baselinePick;
          try {
            if (input.plantaoPriority.factorByBroker) weightedPick = pickNextByReceivedInDay(pendingIds, received, input.fairPick.tierByBroker, input.plantaoPriority.factorByBroker);
          } catch {
            weightedPick = baselinePick;
          }
          if (input.plantaoPriority.mode === "on") automaticBrokerId = weightedPick;
          priorityPicks = { baseline: baselinePick, weighted: weightedPick };
        }
        broker = pending.find((candidate) => candidate.id === automaticBrokerId) ?? broker;
        destinationPhone = broker.phone;
      } else if (input.manualPick && manualQueueMayBeActive && !pickLockBusy) {
        // The rotation is the only order of the plantão: worth the short wait for the lock.
        pickLockAcquired = input.manualPick.rotation ? await tryDistributionPickLock(tx, input.tenantId) : await tryDistributionPickLockOnce(tx, input.tenantId);
        if (!pickLockAcquired) pickLockBusy = true;
      }
      if (input.manualPick?.rotation && manualQueueMayBeActive && !pickLockAcquired) {
        rotationBusy = true;
        return null;
      }

      if (input.manualPick && pickLockAcquired) {
        const creditKeys = input.manualPick.rotation
          ? Object.entries(input.manualPick.dutyDateBySchedule).map(([id, dutyDate]) => turnCreditSettingKey(id, dutyDate))
          : [];
        const settingRows = manualQueueKeys.length
          ? await tx.select({ key: schema.systemSettings.key, value: schema.systemSettings.value }).from(schema.systemSettings).where(inArray(schema.systemSettings.key, [...manualQueueKeys, ...creditKeys]))
          : [];
        const queueBySchedule: Record<string, readonly string[] | undefined> = {};
        const creditBySchedule: Record<string, Record<string, number>> = {};
        for (const row of settingRows) {
          const creditSchedule = Object.keys(input.manualPick.dutyDateBySchedule).find((id) => turnCreditSettingKey(id, input.manualPick!.dutyDateBySchedule[id]) === row.key);
          if (creditSchedule) {
            creditBySchedule[creditSchedule] = parseTurnCredit(row.value);
            continue;
          }
          const scheduleId = Object.keys(input.manualPick.dutyDateBySchedule).find((id) => manualQueueSettingKey(id, input.manualPick!.dutyDateBySchedule[id]) === row.key);
          const queue = parseManualQueueValue(row.value);
          if (scheduleId && queue) queueBySchedule[scheduleId] = queue;
        }
        const scheduleIdByBroker = input.manualPick.scheduleIdByBroker;
        const picked = chooseManualQueuePick({
          lockAcquired: true,
          automaticBrokerId,
          pendingBrokerIds: pending.map((candidate) => candidate.id),
          scheduleIdByBroker,
          queueBySchedule,
          rosterBrokerIdsBySchedule: input.manualPick.rosterBrokerIdsBySchedule,
          seedMissing: input.manualPick.rotation,
          creditBySchedule,
        });
        if (picked.manual) {
          broker = pending.find((candidate) => candidate.id === picked.brokerId) ?? broker;
          destinationPhone = broker.phone;
          const dutyDate = input.manualPick.dutyDateBySchedule[picked.scheduleId];
          if (dutyDate) {
            const credit = picked.creditUsed ? { ...(creditBySchedule[picked.scheduleId] ?? {}) } : null;
            if (credit) credit[picked.brokerId] = Math.max(0, (credit[picked.brokerId] ?? 0) - 1);
            manualRotation = {
              key: manualQueueSettingKey(picked.scheduleId, dutyDate),
              nextOrder: picked.nextOrder,
              ...(credit ? { credit: { key: turnCreditSettingKey(picked.scheduleId, dutyDate), value: credit } } : {}),
            };
          }
        }
      }
      traceLeadStep(input.leadId, `offer_claim:${broker.id}`);
      // The locked pick may land on a broker of another unit (shared queues): the lead follows that broker's unit.
      const brokerBranchId = input.fairPick?.branchIdByBroker?.[broker.id] ?? input.manualPick?.branchIdByBroker?.[broker.id] ?? input.targetBranchId;
      // Serialize offer creation per lead. This is the final guard against two
      // workers creating simultaneous active offers for different brokers.
      const [lockedLead] = await tx
        .select({ id: schema.leads.id, queueId: schema.leads.queueId, branchId: schema.leads.branchId, corretorId: schema.leads.corretorId, archivedAt: schema.leads.archivedAt, deletedAt: schema.leads.deletedAt, status: schema.leads.status, firstContactAt: schema.leads.firstContactAt, serviceStartedAt: schema.leads.serviceStartedAt })
        .from(schema.leads)
        .where(and(eq(schema.leads.id, input.leadId), eq(schema.leads.tenantId, input.tenantId)))
        .for("update")
        .limit(1);

      if (!lockedLead || lockedLead.corretorId !== (input.expectedCurrentBrokerId ?? null)) return null;
      if (input.postSaleExemptionQueueName && (lockedLead.queueId !== input.queueId || lockedLead.branchId !== input.targetBranchId)) {
        throw new Error("A fila ou unidade do lead mudou. Atualize o drawer e tente novamente.");
      }
      if (lockedLead.firstContactAt || lockedLead.serviceStartedAt || !["new", "distributed"].includes(lockedLead.status)) return null;
      if (input.assignmentSource === "manual_offer" && (
        lockedLead.archivedAt || lockedLead.deletedAt ||
        !["new", "distributed", "in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply"].includes(lockedLead.status)
      )) return null;

      const commitOffer = async () => {
      const activeOffers = await tx
        .select({
          id: schema.leadOffers.id,
          status: schema.leadOffers.status,
          offeredAt: schema.leadOffers.offeredAt,
          expiresAt: schema.leadOffers.expiresAt,
          outboundMessageId: schema.leadOffers.outboundMessageId,
        })
        .from(schema.leadOffers)
        .where(
          and(
            eq(schema.leadOffers.tenantId, input.tenantId),
            eq(schema.leadOffers.leadId, input.leadId),
            gt(schema.leadOffers.expiresAt, now),
          ),
        )
        .limit(50);
      // Exclusivity decision shared with the offer-cycle resolver so the
      // claim guard and the rotation never disagree about what blocks a
      // second offer (duplicate-offer bug).
      if (activeOffers.some((offer) => isBlockingActiveOffer(offer, now))) return null;

      // Pacing is re-checked under the same per-broker lock as capacity so that
      // concurrent workers cannot each slip one offer past the interval.
      if (input.pacing && input.queueId && input.assignmentSource !== "manual_offer" && isOfferPacingEnabled(input.pacing)) {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.tenantId}), hashtext(${`${input.queueId}:${broker.id}`}))`);
        const recent = await loadBrokerPacingOffers(tx as unknown as DatabaseLike, { tenantId: input.tenantId, queueId: input.queueId, brokerIds: [broker.id], intervalMinutes: input.pacing.intervalMinutes, now });
        if (!evaluateBrokerOfferPacing(recent.get(broker.id) ?? [], input.pacing, now).allowed) {
          pacingBlocked = true;
          return null;
        }
      }

      // Intervalo de início de plantão: a mesma checagem sob trava por corretor, para dois
      // processos não entregarem dois leads ao mesmo corretor dentro dos 8 minutos.
      if (input.startIntervalBrokerIds?.includes(broker.id) && input.assignmentSource !== "manual_offer") {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.tenantId}), hashtext(${`duty-start:${broker.id}`}))`);
        const anchors = await loadDutyStartIntervalAnchors(tx as unknown as DatabaseLike, { tenantId: input.tenantId, brokerIds: [broker.id], now });
        if (anchors.has(broker.id)) {
          pacingBlocked = true;
          return null;
        }
      }

      const [alreadyAttempted] = await tx
        .select({ id: schema.leadOffers.id })
        .from(schema.leadOffers)
        .where(
          and(
            eq(schema.leadOffers.tenantId, input.tenantId),
            eq(schema.leadOffers.leadId, input.leadId),
            eq(schema.leadOffers.brokerId, broker.id),
            input.cycleStartedAt ? gte(schema.leadOffers.offeredAt, input.cycleStartedAt) : undefined,
          ),
        )
        .limit(1);
      if (alreadyAttempted) return null;

      await tx.insert(schema.leadOffers).values({
        id: offerId,
        tenantId: input.tenantId,
        leadId: input.leadId,
        brokerId: broker.id,
        dutyScheduleId: input.dutyScheduleIdByBroker?.[broker.id] ?? null,
        status: destinationPhone ? "PENDING" : "CANCELLED",
        offeredAt: now,
        expiresAt,
        createdAt: now,
        updatedAt: now,
      });
      const eligibleDutyRows = input.dutyScheduleIds?.length && input.assignmentSource !== "manual_offer"
        ? await tx.select({
          scheduleId: schema.dutyRosterAssignments.scheduleId,
          dutyDate: schema.dutyRosterAssignments.dutyDate,
          validFrom: schema.dutyRosterAssignments.validFrom,
          validUntil: schema.dutyRosterAssignments.validUntil,
          dayOfWeek: schema.unitDutySchedules.dayOfWeek,
          startsAt: schema.unitDutySchedules.startsAt,
          endsAt: schema.unitDutySchedules.endsAt,
          timezone: schema.unitDutySchedules.timezone,
        }).from(schema.dutyRosterAssignments)
          .innerJoin(schema.unitDutySchedules, and(eq(schema.dutyRosterAssignments.scheduleId, schema.unitDutySchedules.id), eq(schema.unitDutySchedules.tenantId, input.tenantId)))
          .where(and(
            eq(schema.dutyRosterAssignments.tenantId, input.tenantId),
            eq(schema.dutyRosterAssignments.brokerId, broker.id),
            eq(schema.dutyRosterAssignments.status, "active"),
            isNull(schema.dutyRosterAssignments.pausedAt),
            inArray(schema.dutyRosterAssignments.scheduleId, input.dutyScheduleIdByBroker?.[broker.id] ? [input.dutyScheduleIdByBroker[broker.id]] : input.dutyScheduleIds),
            lte(schema.dutyRosterAssignments.validFrom, now),
            or(isNull(schema.dutyRosterAssignments.validUntil), gt(schema.dutyRosterAssignments.validUntil, now)),
          ))
        : [];
      const matchingOccurrences = eligibleDutyRows.flatMap((row) => {
        const occurrence = getRelevantDutyWindow(row, now, 0);
        return occurrence && isDutyWindowActive(occurrence, now) && (row.dutyDate === null || row.dutyDate === occurrence.dutyDate)
          ? [{ scheduleId: row.scheduleId, dutyDate: occurrence.dutyDate }] : [];
      });
      const distinctOccurrences = [...new Map(matchingOccurrences.map((occurrence) => [`${occurrence.scheduleId}:${occurrence.dutyDate}`, occurrence])).values()];
      const exactOccurrence = distinctOccurrences.length === 1 ? distinctOccurrences[0] : null;
      if (destinationPhone) {
        const assignmentEventId = randomUUID();
        // The offered broker becomes the provisional owner immediately so the
        // lead appears in the wallet and can be accepted. The source remains
        // `automatic_offer`, allowing decline/expiration to release or rotate
        // this link without treating it as confirmed attendance.
        await tx.update(schema.leads).set({ ...buildPendingLeadOfferLeadUpdate({
          targetBranchId: brokerBranchId,
          brokerId: broker.id,
          now,
          assignmentSource: input.assignmentSource,
          dutyScheduleId: input.dutyScheduleIdByBroker?.[broker.id] ?? null,
        }), queueId: input.queueId ?? null }).where(and(
          eq(schema.leads.id, input.leadId),
          eq(schema.leads.tenantId, input.tenantId),
          // A concurrent manual assignment or offer acceptance must not be
          // overwritten while this offer is being recorded.
          lockedLead.corretorId === null
            ? isNull(schema.leads.corretorId)
            : eq(schema.leads.corretorId, lockedLead.corretorId),
        ));
        await tx.insert(schema.leadDistributionEvents).values({
          id: assignmentEventId,
          tenantId: input.tenantId,
          leadId: input.leadId,
          fromBranchId: lead.branchId,
          toBranchId: brokerBranchId,
          previousOwnerId: input.expectedCurrentBrokerId ?? null,
          newOwnerId: broker.id,
          action: "offer_sent",
          toQueueId: input.queueId ?? null,
          source: input.assignmentSource === "manual_offer" ? "manual_manager" : input.expectedCurrentBrokerId ? "redistribution" : "automatic",
          strategy: input.assignmentSource === "manual_offer" ? "manual" : "automatic",
          reason: input.expectedCurrentBrokerId
            ? "Responsabilidade provisória transferida ao próximo corretor elegível."
            : "Responsabilidade provisória atribuída ao primeiro corretor elegível.",
          actorId: input.requestedBy ?? broker.id,
          metadata: { offeredBrokerId: broker.id, provisionalOwnership: true, offerId, ...plantaoPriorityMetadata(input.plantaoPriority, broker.id, priorityPicks), ...(input.postSaleExemptionQueueName ? { assignmentScope: "post_sale_transfer_exemption", exemptionQueueName: input.postSaleExemptionQueueName } : {}), ...(input.dutyScheduleIdByBroker?.[broker.id] ? { dutyScheduleId: input.dutyScheduleIdByBroker[broker.id] } : {}), ...(exactOccurrence ?? {}) },
          createdAt: now,
        });
        if (input.requestedBy) {
          await tx.insert(schema.auditLogs).values({
            id: randomUUID(),
            userId: input.requestedBy,
            entidade: "lead_distribution",
            entidadeId: input.leadId,
            acao: input.postSaleExemptionQueueName ? postSaleTransferAuditAction(input.postSaleExemptionQueueName) : input.assignmentSource === "manual_offer" ? "lead.manual_offer_provisional_owner_assigned" : "lead.provisional_owner_assigned",
          });
        }
      }
      return destinationPhone ? "pending" as const : "unavailable" as const;
      };

      let committedStatus: "pending" | "unavailable" | null;
      if (input.queueId && input.capacityPerBroker !== undefined && input.capacityPerBroker !== null) {
        const reservation = await reserveQueueCapacitySlot({
          capacity: input.capacityPerBroker,
          withLock: async (work) => {
            // Transaction-level lock serializes reservations across concurrent
            // workers, even when they are processing different leads.
            await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.tenantId}), hashtext(${`${input.queueId}:${broker.id}`}))`);
            return work();
          },
          countActive: async () => {
            const [active] = await tx.select({ total: count(schema.leads.id) })
              .from(schema.leads)
              .where(and(
                eq(schema.leads.tenantId, input.tenantId),
                eq(schema.leads.queueId, input.queueId!),
                eq(schema.leads.corretorId, broker.id),
                inArray(schema.leads.status, ["distributed", "in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply"]),
                isNull(schema.leads.deletedAt),
                isNull(schema.leads.archivedAt),
                ne(schema.leads.id, input.leadId),
              ));
            return Number(active?.total ?? 0);
          },
          reserve: commitOffer,
        });
        if (reservation.status === "full") {
          capacityReached = true;
          return null;
        }
        committedStatus = reservation.value;
      } else {
        committedStatus = await commitOffer();
      }
      if (manualRotation && committedStatus === "pending") {
        await tx.insert(schema.systemSettings).values({ key: manualRotation.key, value: JSON.stringify(manualRotation.nextOrder), updatedAt: now }).onConflictDoUpdate({
          target: schema.systemSettings.key,
          set: { value: JSON.stringify(manualRotation.nextOrder), updatedAt: now },
        });
        if (manualRotation.credit) {
          const value = JSON.stringify(manualRotation.credit.value);
          await tx.insert(schema.systemSettings).values({ key: manualRotation.credit.key, value, updatedAt: now }).onConflictDoUpdate({
            target: schema.systemSettings.key,
            set: { value, updatedAt: now },
          });
        }
      }
      return committedStatus;
    });
    pending.splice(pending.indexOf(broker), 1);

    if (rotationBusy) break;
    if (!claimStatus) continue;
    claimedBrokerIds.push(broker.id);
    if (claimStatus === "unavailable" || !destinationPhone) {
      console.warn(`[createLeadOffersForBrokers] Corretor ${broker.id} (${broker.name}) não possui telefone cadastrado.`);
      if (input.requestedBy) {
        await db.insert(schema.auditLogs).values({
          id: randomUUID(),
          userId: input.requestedBy,
          entidade: "lead_offer",
          entidadeId: offerId,
          acao: "lead_offer_channel_unavailable",
        });
      }
      continue;
    }

    if (!whatsappEnabled) {
      // In-app offer: no outbox row; the provisional ownership set above is what keeps the lead exclusive.
      createdOffers.push({ offerId, brokerId: broker.id });
      if (input.fairPick || manualRotation) break;
      continue;
    }

    const idempotencyKey = `lead-offer:${input.leadId}:${broker.id}:${now.getTime()}`;
    const brokerName = broker.name || "Corretor(a)";

    // Pending offers use the same approved `new_lead_broker` contract as a
    // confirmed assignment. The lead phone is never included before acceptance;
    // only the dynamic CRM URL button carries the lead id.
    traceLeadStep(input.leadId, `offer_enqueue:${broker.id}`);
    let outbound: Awaited<ReturnType<typeof enqueueMetaTemplateMessage>>;
    try {
      outbound = await enqueueMetaTemplateMessage({
        tenantId: input.tenantId,
        recipientType: "user",
        recipientId: broker.id,
        destinationPhone,
        purpose: "newLeadAssignment",
        variables: buildLeadOfferVariables({
          cargo: "Corretor(a)",
          corretorNome: brokerName,
          leadNome: lead.nome,
          produtoInteresse,
          leadId: lead.id,
        }),
        requestedBy: input.requestedBy,
        idempotencyKey,
      });
    } catch (error) {
      const cancelledAt = new Date();
      await db.transaction(async (tx) => {
        await tx
          .update(schema.leadOffers)
          .set({ status: "CANCELLED", updatedAt: cancelledAt })
          .where(
            and(
              eq(schema.leadOffers.id, offerId),
              eq(schema.leadOffers.tenantId, input.tenantId),
              eq(schema.leadOffers.status, "PENDING"),
            ),
          );
        // Enqueue failure means there is no valid offer for this provisional
        // wallet entry. Release it only if this exact broker/source still owns
        // the lead; a concurrent manual assignment is never overwritten.
        await tx
          .update(schema.leads)
          .set(input.assignmentSource === "manual_offer" ? buildManualOfferLeadReleaseUpdate(cancelledAt, now) : buildDeclinedLeadReleaseUpdate(cancelledAt))
          .where(and(
            eq(schema.leads.id, input.leadId),
            eq(schema.leads.tenantId, input.tenantId),
            eq(schema.leads.corretorId, broker.id),
            eq(schema.leads.assignmentSource, input.assignmentSource ?? "automatic_offer"),
            isNull(schema.leads.deletedAt),
          ));
      });
      if (input.requestedBy) {
        await db.insert(schema.auditLogs).values({
          id: randomUUID(),
          userId: input.requestedBy,
          entidade: "lead_offer",
          entidadeId: offerId,
          acao: "lead_offer_enqueue_failed",
        });
      }
      console.error("[createLeadOffersForBrokers] Falha ao enfileirar oferta; tentativa cancelada.", {
        tenantId: input.tenantId,
        leadId: input.leadId,
        brokerId: broker.id,
        error: error instanceof Error ? error.name : "unknown_error",
      });
      continue;
    }

    if (outbound.id) {
      await db
        .update(schema.leadOffers)
        .set({ outboundMessageId: outbound.id, updatedAt: new Date() })
        .where(eq(schema.leadOffers.id, offerId));

      // Deliver the exact offer just created instead of waiting behind an
      // unrelated backlog. The durable outbox remains the source of truth and
      // the cron worker continues to recover transient provider failures.
      traceLeadStep(input.leadId, `offer_send:${broker.id}`);
      const delivery = await processMetaOutboundBatch(1, input.tenantId, outbound.id);
      traceLeadStep(input.leadId, `offer_sent:${broker.id}`);
      if (delivery.failed > 0 && delivery.retried === 0) {
        permanentDeliveryFailure = true;
        const failedAt = new Date();
        await db.transaction(async (tx) => {
          await tx.update(schema.leadOffers)
            .set({ status: "CANCELLED", updatedAt: failedAt })
            .where(and(eq(schema.leadOffers.id, offerId), eq(schema.leadOffers.tenantId, input.tenantId), inArray(schema.leadOffers.status, ACTIVE_OFFER_STATUSES)));
          await tx.update(schema.leads)
            .set(input.assignmentSource === "manual_offer" ? buildManualOfferLeadReleaseUpdate(failedAt, now) : buildDeclinedLeadReleaseUpdate(failedAt))
            .where(and(
              eq(schema.leads.id, input.leadId),
              eq(schema.leads.tenantId, input.tenantId),
              eq(schema.leads.corretorId, broker.id),
              eq(schema.leads.assignmentSource, input.assignmentSource ?? "automatic_offer"),
              isNull(schema.leads.deletedAt),
              isNull(schema.leads.archivedAt),
            ));
        });
        if (input.requestedBy) await db.insert(schema.auditLogs).values({
          id: randomUUID(),
          userId: input.requestedBy,
          entidade: "lead_offer",
          entidadeId: offerId,
          acao: "lead_offer_delivery_failed_permanently",
        });
        continue;
      }
      if (delivery.sent !== 1) {
        console.warn("[createLeadOffersForBrokers] Oferta enfileirada para recuperação do worker.", {
          tenantId: input.tenantId,
          outboundMessageId: outbound.id,
          sent: delivery.sent,
          failed: delivery.failed,
          retried: delivery.retried,
        });
      }
    }

    if (input.requestedBy) {
      await db.insert(schema.auditLogs).values({
        id: randomUUID(),
        userId: input.requestedBy,
        entidade: "lead_offer",
        entidadeId: offerId,
        acao: "lead_offer_created",
      });
    }

    createdOffers.push({ offerId, brokerId: broker.id, whatsappMessageId: outbound.id });
    // The lead now has its active offer: further claims would only be blocked by
    // it, and each one would take the pick lock again.
    if (input.fairPick || manualRotation) break;
  }

  // Delivery stays in the durable outbound queue. The scheduler owns retry and
  // provider I/O so offer creation never holds the operational interface open.

  if (claimedBrokerIds.length) {
    await signalLeadOwnershipChange({
      tenantId: input.tenantId,
      leadId: input.leadId,
      brokerIds: [...claimedBrokerIds, input.expectedCurrentBrokerId],
    });
  }

  return { created: createdOffers.length, expiresAt, createdOffers, capacityReached, pacingBlocked, permanentDeliveryFailure, rotationBusy };
}

export async function handleLeadOfferWebhookResponse(input: {
  tenantId: string;
  phone?: string;
  /** CRM-link acceptance: the authenticated broker is already known, so phone matching is skipped. */
  brokerId?: string;
  leadId?: string;
  /** Exact authenticated offer; never falls back to another offer for this lead. */
  offerId?: string;
  audit?: { action: string; metadata: Record<string, unknown> };
  buttonText?: string;
  buttonPayload?: string;
  providerMessageId?: string;
}) {
  const db = getDatabase();
  const phone = input.phone ? normalizePhone(input.phone) : null;
  if (!phone && !input.brokerId) return { processed: false, reason: "invalid_phone" };

  // 1. Find broker user by phone number
  const allUsers = await db
    .select({
      id: schema.user.id,
      name: schema.user.name,
      phone: schema.brokerProfiles.phone,
    })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.tenantMemberships.userId, schema.user.id))
    .leftJoin(
      schema.brokerProfiles,
      and(
        eq(schema.brokerProfiles.userId, schema.user.id),
        eq(schema.brokerProfiles.tenantId, input.tenantId),
      ),
    )
    .where(and(
      eq(schema.tenantMemberships.tenantId, input.tenantId),
      eq(schema.tenantMemberships.role, "broker"),
      eq(schema.tenantMemberships.jobTitle, "broker"),
      eq(schema.tenantMemberships.status, "active"),
      eq(schema.user.active, true),
      eq(schema.user.status, "active"),
    ));

  const broker = input.brokerId
    ? allUsers.find((u) => u.id === input.brokerId)
    : allUsers.find((u) => u.phone && phone && samePhone(u.phone, phone));
  if (!broker) return { processed: false, reason: "broker_not_found" };

  // 2. Find matching offer for this broker
  let offer: (typeof schema.leadOffers.$inferSelect) | undefined;

  if (input.offerId) {
    const [exactOffer] = await db.select().from(schema.leadOffers).where(and(
      eq(schema.leadOffers.id, input.offerId), eq(schema.leadOffers.tenantId, input.tenantId),
      eq(schema.leadOffers.brokerId, broker.id),
    )).limit(1);
    if (!exactOffer) return { processed: false, reason: "offer_not_found" };
    offer = exactOffer;
  }

  if (!offer && input.providerMessageId) {
    const [matchedByMsg] = await db
      .select()
      .from(schema.leadOffers)
      .where(
        and(
          eq(schema.leadOffers.tenantId, input.tenantId),
          eq(schema.leadOffers.brokerId, broker.id),
          eq(schema.leadOffers.whatsappMessageId, input.providerMessageId),
        ),
      )
      .limit(1);
    offer = matchedByMsg;
  }

  if (!offer) {
    // The offer row stores the outbox id, not the provider wamid. Before
    // falling back to the latest active offer, resolve the reply through the
    // outbox row so accepts/declines land even when context.id is absent.
    if (input.providerMessageId) {
      const [outboundRow] = await db
        .select({ id: schema.whatsappOutboundMessages.id })
        .from(schema.whatsappOutboundMessages)
        .where(and(
          eq(schema.whatsappOutboundMessages.tenantId, input.tenantId),
          eq(schema.whatsappOutboundMessages.providerMessageId, input.providerMessageId),
        ))
        .limit(1);
      if (outboundRow) {
        const [matchedByOutbound] = await db
          .select()
          .from(schema.leadOffers)
          .where(
            and(
              eq(schema.leadOffers.tenantId, input.tenantId),
              eq(schema.leadOffers.brokerId, broker.id),
              eq(schema.leadOffers.outboundMessageId, outboundRow.id),
            ),
          )
          .limit(1);
        offer = matchedByOutbound;
      }
    }
  }

  if (!offer) {
    const activeOffers = await db
      .select()
      .from(schema.leadOffers)
      .where(
        and(
          eq(schema.leadOffers.tenantId, input.tenantId),
          eq(schema.leadOffers.brokerId, broker.id),
          input.leadId ? eq(schema.leadOffers.leadId, input.leadId) : undefined,
          inArray(schema.leadOffers.status, ["PENDING", "SENT", "DELIVERED", "READ"]),
        ),
      )
      .orderBy(sql`${schema.leadOffers.createdAt} DESC`)
      .limit(10);
    offer = selectUnambiguousActiveOffer(activeOffers) ?? undefined;
    if (!offer && activeOffers.length > 1) {
      return { processed: false, reason: "ambiguous_offer" };
    }
  }

  if (!offer) return { processed: false, reason: "offer_not_found" };

  const rawAction = (input.buttonText || input.buttonPayload || "").toLowerCase().trim();
  const isDecline = rawAction.includes("recusar") || rawAction.includes("decline") || rawAction === "recusar";
  const isAccept = rawAction.includes("aceitar") || rawAction.includes("accept") || rawAction === "aceitar lead";

  if (!isAccept && !isDecline) {
    return { processed: false, reason: "unrecognized_action" };
  }

  // Plantão só restringe ofertas vinculadas a um plantão e ainda elegíveis.
  // Ofertas já aceitas continuam idempotentes mesmo após o fim da escala.
  if (isAccept && offer.dutyScheduleId && offer.status !== "ACCEPTED"
    && ACTIVE_OFFER_STATUSES.some((status) => status === offer.status) && offer.expiresAt > new Date()) {
    const inDuty = await isBrokerRunningInDuty({ tenantId: input.tenantId, brokerId: broker.id, dutyScheduleId: offer.dutyScheduleId });
    if (!inDuty) {
      // Preserve idempotency if another request accepted this exact offer while the duty lookup ran.
      const [latestOffer] = await db.select({ status: schema.leadOffers.status, expiresAt: schema.leadOffers.expiresAt })
        .from(schema.leadOffers).where(and(
          eq(schema.leadOffers.id, offer.id), eq(schema.leadOffers.tenantId, input.tenantId),
          eq(schema.leadOffers.brokerId, broker.id),
        )).limit(1);
      if (latestOffer && ACTIVE_OFFER_STATUSES.some((status) => status === latestOffer.status) && latestOffer.expiresAt > new Date()) {
        return { processed: false, reason: "outside_duty" };
      }
    }
  }

  // Handle DECLINE
  if (isDecline) {
    const declinedAt = new Date();
    // Terminal responses are not successful declines. An already-declined offer is safe to retry,
    // but must not spend another turn. Expiration is still handled by expireOutdatedLeadOffers.
    if (!ACTIVE_OFFER_STATUSES.some((status) => status === offer.status)) return { processed: false, reason: "already_resolved" };
    if (offer.expiresAt <= declinedAt) return { processed: false, reason: "expired" };
    const declined = await db.transaction(async (tx) => {
      const [updatedOffer] = await tx
        .update(schema.leadOffers)
        .set({ status: "DECLINED", declinedAt, updatedAt: declinedAt })
        .where(
          and(
            eq(schema.leadOffers.id, offer.id),
            eq(schema.leadOffers.tenantId, input.tenantId),
            inArray(schema.leadOffers.status, ACTIVE_OFFER_STATUSES),
            gt(schema.leadOffers.expiresAt, declinedAt),
          ),
        )
        .returning({ id: schema.leadOffers.id });

      if (!updatedOffer) return false;

      const [provisionalLead] = await tx.select({
        assignmentSource: schema.leads.assignmentSource,
      }).from(schema.leads).where(and(
        eq(schema.leads.id, offer.leadId),
        eq(schema.leads.tenantId, input.tenantId),
        eq(schema.leads.corretorId, broker.id),
        inArray(schema.leads.assignmentSource, ["automatic_offer", "manual_offer"]),
        isNull(schema.leads.deletedAt),
        isNull(schema.leads.archivedAt),
      )).for("update").limit(1);

      if (provisionalLead?.assignmentSource) await tx.update(schema.leads)
        .set(provisionalLead.assignmentSource === "manual_offer" ? buildManualOfferLeadReleaseUpdate(declinedAt, offer.offeredAt) : buildDeclinedLeadReleaseUpdate(declinedAt))
        .where(and(
          eq(schema.leads.id, offer.leadId),
          eq(schema.leads.tenantId, input.tenantId),
          eq(schema.leads.corretorId, broker.id),
          eq(schema.leads.assignmentSource, provisionalLead.assignmentSource),
          isNull(schema.leads.deletedAt),
          isNull(schema.leads.archivedAt),
        ));

      return true;
    });

    if (!declined) return { processed: false, reason: "already_resolved" };
    await signalLeadOwnershipChange({ tenantId: input.tenantId, leadId: offer.leadId, brokerIds: [broker.id] });

    await db.insert(schema.auditLogs).values({
      id: randomUUID(),
      userId: broker.id,
      entidade: "lead_offer",
      entidadeId: offer.id,
      acao: input.audit?.action ?? "lead_offer_declined",
      ...(input.audit ? { metadata: input.audit.metadata } : {}),
    });
    // Rotation (29/10): declining spends the turn and counts as a skip.
    const { applyDutySkipPolicy } = await import("./duty-skips");
    await applyDutySkipPolicy({ tenantId: input.tenantId, brokerId: broker.id, dutyScheduleId: offer.dutyScheduleId });

    const { enqueueAndProcessLeadDistribution } = await import("./jobs");
    await enqueueAndProcessLeadDistribution({
      tenantId: input.tenantId,
      leadId: offer.leadId,
      source: "offer_declined",
    });

    return { processed: true, action: "declined", leadId: offer.leadId };
  }

  // Handle ACCEPT (Atomic Transaction with Row Locking)
  const result = await db.transaction(async (tx) => {
    const now = new Date();

    // Lock lead
    const [lead] = await tx
      .select({
        id: schema.leads.id,
        nome: schema.leads.nome,
        telefone: schema.leads.telefone,
        tipo: schema.leads.tipo,
        email: schema.leads.email,
        formData: schema.leads.formData,
        sourceMetadata: schema.leads.sourceMetadata,
        sourceChannel: schema.leads.sourceChannel,
        qualificationDetails: schema.leads.qualificationDetails,
        corretorId: schema.leads.corretorId,
        branchId: schema.leads.branchId,
        queueId: schema.leads.queueId,
      })
      .from(schema.leads)
      .where(and(eq(schema.leads.id, offer.leadId), eq(schema.leads.tenantId, input.tenantId), isNull(schema.leads.deletedAt)))
      .for("update")
      .limit(1);

    if (!lead) return { won: false, reason: "lead_not_found" };

    // Lock current offer
    const [currentOffer] = await tx
      .select()
      .from(schema.leadOffers)
      .where(and(eq(schema.leadOffers.id, offer.id), eq(schema.leadOffers.tenantId, input.tenantId)))
      .for("update")
      .limit(1);

    if (!currentOffer) return { won: false, reason: "offer_not_found" };

    // Accept decision shared with the domain seam. The short grace applies
    // only while this broker still owns the pending offer provisionally.
    const decision = resolveLeadOfferAcceptance(
      { offerStatus: currentOffer.status, expiresAt: currentOffer.expiresAt, leadCorretorId: lead.corretorId, brokerId: broker.id },
      now,
    );
    // A late "Aceitar" after the broker already started service (which accepts
    // the offer) is idempotent: keep ACCEPTED and don't tell them it was lost.
    if (currentOffer.status === "ACCEPTED" && lead.corretorId === broker.id) {
      return { won: false, reason: "already_accepted", lead };
    }
    const winningStatuses = ["PENDING", "SENT", "DELIVERED", "READ"] as const;
    // 03/12/2026 (caso Vanessa Araujo): a rotina pode ter vencido a oferta segundos antes, dentro da tolerância, com o
    // corretor ainda responsável provisório. Esse aceite vale: a oferta vira aceita, não "expirada".
    const lateWithinGrace = currentOffer.status === "EXPIRED" && decision.withinGrace;
    if (decision.isExpired || decision.isAlreadyAssigned || (!(winningStatuses as readonly string[]).includes(currentOffer.status) && !lateWithinGrace)) {
      await tx
        .update(schema.leadOffers)
        .set({ status: decision.isExpired ? "EXPIRED" : "LOST", updatedAt: now })
        .where(and(eq(schema.leadOffers.id, offer.id), inArray(schema.leadOffers.status, ACTIVE_OFFER_STATUSES)));

      return { won: false, reason: decision.isExpired ? "expired" : "already_assigned", lead };
    }

    // WINNER CONFIRMED!
    // 1. Assign lead to winning broker
    await tx
      .update(schema.leads)
      .set({
        corretorId: broker.id,
        status: "distributed",
        distributionStatus: "assigned",
        assignedAt: now,
        assignmentSource: "whatsapp_offer_accepted",
        assignmentStrategy: "whatsapp_offer",
        distributionUpdatedAt: now,
        firstContactAt: null,
        serviceStartedAt: null,
        serviceStartedBy: null,
      })
      .where(and(eq(schema.leads.id, lead.id), eq(schema.leads.tenantId, input.tenantId), lead.corretorId === null ? isNull(schema.leads.corretorId) : eq(schema.leads.corretorId, lead.corretorId)));

    // 2. Update winning offer
    await tx
      .update(schema.leadOffers)
      .set({ status: "ACCEPTED", acceptedAt: now, updatedAt: now })
      .where(eq(schema.leadOffers.id, offer.id));

    // 3. Mark all other pending offers for this lead as LOST
    await tx
      .update(schema.leadOffers)
      .set({ status: "LOST", updatedAt: now })
      .where(
        and(
          eq(schema.leadOffers.tenantId, input.tenantId),
          eq(schema.leadOffers.leadId, lead.id),
          sql`${schema.leadOffers.id} != ${offer.id}`,
          inArray(schema.leadOffers.status, ["PENDING", "SENT", "DELIVERED", "READ"]),
        ),
      );

    await tx
      .update(schema.leadDistributionJobs)
      .set({
        status: "completed",
        completedAt: now,
        lockedAt: null,
        lockedBy: null,
        leaseExpiresAt: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(schema.leadDistributionJobs.tenantId, input.tenantId),
          eq(schema.leadDistributionJobs.leadId, lead.id),
          inArray(schema.leadDistributionJobs.status, ["pending", "retrying", "processing"]),
        ),
      );

    // 4. Record audit log
    await tx.insert(schema.auditLogs).values({
      id: randomUUID(),
      userId: broker.id,
      entidade: "lead_offer",
      entidadeId: offer.id,
      acao: input.audit?.action ?? "lead_offer_accepted",
      ...(input.audit ? { metadata: input.audit.metadata } : {}),
    });
    await enqueueLeadEffectTx(tx, {
      tenantId: input.tenantId,
      leadId: lead.id,
      type: "NOTIFY_LEAD_ASSIGNED",
      idempotencyKey: `lead-assigned:offer:${offer.id}`,
      payload: {
        branchId: lead.branchId,
        brokerId: broker.id,
        leadName: lead.nome,
        isRedistribution: "false",
        skipBrokerWhatsapp: "true",
      },
    });

    return { won: true, lead, broker };
  });

  if (result.won && result.lead && result.broker) {
    // Accepting is starting: no second "Aceitar lead" in the CRM (Vinicios, 18/10). Lead Lucia sat 5 days
    // as "distributed" after the WhatsApp accept, the broker thinking it was already theirs.
    await startServiceOnFirstMessage({ tenantId: input.tenantId, leadId: result.lead.id, brokerId: result.broker.id, branchId: result.lead.branchId, trigger: "offer_accepted" });
    await signalLeadOwnershipChange({
      tenantId: input.tenantId,
      leadId: result.lead.id,
      brokerIds: [result.broker.id, result.lead.corretorId],
    });
    const brokerName = result.broker.name || "Corretor(a)";
    const leadTypeLabel = formatLeadTypeLabel(result.lead.tipo, result.lead.sourceMetadata);
    // What the client told us (AI qualification + form) fills the confirmation.
    const clientInfo = buildLeadClientInfo(result.lead);
    const info = (key: string) => clientInfo.find((item) => item.key === key)?.value ?? null;
    const interest = buildLeadOfferSummary(result.lead, readLeadFormValue(result.lead.formData, ["produtoInteresse", "produto_interesse", "planoInteresse", "plano_interesse"])
      ?? readSourcePlanType(result.lead.sourceMetadata)
      ?? "Plano de saúde");
    // The template labels it "Dependentes"; the client tells lives (holder included).
    const lives = info("lives");
    const dependents = (lives ? `${lives} ${lives === "1" ? "vida" : "vidas"}` : null) ?? readLeadFormValue(result.lead.formData, ["dependentes", "n_dependentes", "numeroDependentes", "qtdDependentes"])
      ?? "Não informado";
    const city = info("city") ?? readLeadFormValue(result.lead.formData, ["cidade", "city", "municipio", "município", "cidade_residencia"])
      ?? "Não informada";

    // Enqueue confirmation template: lead_assignment_confirmed
    if (result.broker.phone) {
      const confirmationOutbound = await enqueueMetaTemplateMessage({
        tenantId: input.tenantId,
        recipientType: "user",
        recipientId: result.broker.id,
        destinationPhone: result.broker.phone,
        purpose: "leadAssignmentConfirmed",
        variables: buildLeadAssignmentConfirmedVariables({
          corretorNome: brokerName,
          clienteNome: result.lead.nome,
          clienteTelefone: result.lead.telefone,
          interesse: interest,
          tipo: leadTypeLabel,
          dependentes: dependents,
          cidade: city,
          leadId: result.lead.id,
        }),
        requestedBy: broker.id,
        idempotencyKey: `lead-confirmed:${result.lead.id}:${result.broker.id}`,
      });
      await processMetaOutboundBatch(1, input.tenantId, confirmationOutbound.id);
    }

    // The lead learns who will take care of them and the broker's number (29/10). Never blocks the accept.
    const { sendLeadBrokerIntro } = await import("@/features/leads/lead-broker-intro");
    await sendLeadBrokerIntro({
      tenantId: input.tenantId,
      leadId: result.lead.id,
      leadName: result.lead.nome,
      leadPhone: result.lead.telefone,
      brokerId: result.broker.id,
      brokerName: result.broker.name,
      brokerPhone: result.broker.phone,
    });

    // Notify other candidate brokers that lead was assigned to someone else
    const losingOffers = await db
      .select({ brokerId: schema.leadOffers.brokerId })
      .from(schema.leadOffers)
      .where(and(eq(schema.leadOffers.tenantId, input.tenantId), eq(schema.leadOffers.leadId, result.lead.id), eq(schema.leadOffers.status, "LOST")));

    for (const losingOffer of losingOffers) {
      const [losingBroker] = await db
        .select({
          id: schema.user.id,
          name: schema.user.name,
          phone: schema.brokerProfiles.phone,
        })
        .from(schema.user)
        .leftJoin(
          schema.brokerProfiles,
          and(
            eq(schema.brokerProfiles.userId, schema.user.id),
            eq(schema.brokerProfiles.tenantId, input.tenantId),
          ),
        )
        .where(eq(schema.user.id, losingOffer.brokerId))
        .limit(1);

      if (losingBroker && losingBroker.phone) {
        const unavailableOutbound = await enqueueMetaTemplateMessage({
          tenantId: input.tenantId,
          recipientType: "user",
          recipientId: losingBroker.id,
          destinationPhone: losingBroker.phone,
          purpose: "leadAssignmentUnavailable",
          variables: [losingBroker.name || "Corretor(a)", result.lead.nome || "seu lead"],
          requestedBy: broker.id,
          idempotencyKey: `lead-unavailable:${result.lead.id}:${losingBroker.id}`,
        });
        await processMetaOutboundBatch(1, input.tenantId, unavailableOutbound.id);
      }
    }

    return { processed: true, action: "accepted", won: true, leadId: result.lead.id };
  } else {
    // Send unavailable template to broker who lost the dispute
    const brokerName = broker.name || "Corretor(a)";
    const destPhone = broker.phone || input.phone;
    // CRM-link acceptance has no WhatsApp thread to answer in; the UI reports the outcome.
    if (result.reason === "already_accepted" || !destPhone || input.brokerId) return { processed: true, action: "accepted", won: false, reason: result.reason };

    const unavailableOutbound = await enqueueMetaTemplateMessage({
      tenantId: input.tenantId,
      recipientType: "user",
      recipientId: broker.id,
      destinationPhone: destPhone,
      purpose: result.reason === "expired" ? "leadAssignmentExpired" : "leadAssignmentUnavailable",
      variables: [brokerName, result.lead?.nome || "seu lead"],
      requestedBy: broker.id,
      idempotencyKey: `lead-dispute-lost:${offer.id}:${Date.now()}`,
    });
    await processMetaOutboundBatch(1, input.tenantId, unavailableOutbound.id);

    return { processed: true, action: "accepted", won: false, reason: result.reason };
  }
}

export async function expireOutdatedLeadOffers(tenantId?: string) {
  const db = getDatabase();
  const now = new Date();

  const expiredOffers = await db
    .select({
      id: schema.leadOffers.id,
      tenantId: schema.leadOffers.tenantId,
      leadId: schema.leadOffers.leadId,
      brokerId: schema.leadOffers.brokerId,
      dutyScheduleId: schema.leadOffers.dutyScheduleId,
      outboundMessageId: schema.leadOffers.outboundMessageId,
      leadName: schema.leads.nome,
      assignmentSource: schema.leads.assignmentSource,
      offeredAt: schema.leadOffers.offeredAt,
      expiresAt: schema.leadOffers.expiresAt,
      leadCorretorId: schema.leads.corretorId,
      leadStatus: schema.leads.status,
      leadFirstContactAt: schema.leads.firstContactAt,
      leadServiceStartedAt: schema.leads.serviceStartedAt,
    })
    .from(schema.leadOffers)
    .leftJoin(schema.leads, and(eq(schema.leads.id, schema.leadOffers.leadId), eq(schema.leads.tenantId, schema.leadOffers.tenantId)))
    .where(
      and(
        tenantId ? eq(schema.leadOffers.tenantId, tenantId) : undefined,
        inArray(schema.leadOffers.status, ["PENDING", "SENT", "DELIVERED", "READ"]),
        lte(schema.leadOffers.expiresAt, now),
      ),
    );

  let expiredCount = 0;

  for (const offer of expiredOffers) {
    // 03/12/2026: enquanto o corretor ainda é o responsável provisório, a oferta espera a mesma tolerância do aceite
    // (LEAD_OFFER_ACCEPT_GRACE_MS) antes de vencer. Sem isso, quem aceitava no último segundo via "não aceitou até o
    // prazo" no histórico, mesmo ficando com o lead.
    if (offer.leadCorretorId === offer.brokerId && now.getTime() - offer.expiresAt.getTime() < LEAD_OFFER_ACCEPT_GRACE_MS) continue;
    // Deleted leads are terminal: expire silently without notifying the broker
    // or re-entering any distribution flow.
    const [activeLead] = await db
      .select({ id: schema.leads.id })
      .from(schema.leads)
      .where(and(
        eq(schema.leads.id, offer.leadId),
        eq(schema.leads.tenantId, offer.tenantId),
        isNull(schema.leads.deletedAt),
      ))
      .limit(1);
    if (!activeLead) {
      await db
        .update(schema.leadOffers)
        .set({ status: "EXPIRED", updatedAt: now })
        .where(and(eq(schema.leadOffers.id, offer.id), eq(schema.leadOffers.tenantId, offer.tenantId), inArray(schema.leadOffers.status, ACTIVE_OFFER_STATUSES)));
      continue;
    }

    // The broker may have accepted through another path (e.g. starting the
    // service from the CRM link) without the offer row flipping to ACCEPTED.
    // If they still own the lead and already engaged with it, the offer was
    // honoured in time: close it as ACCEPTED and never send "Tempo Expirado".
    const acceptedElsewhere = offer.leadCorretorId === offer.brokerId
      && Boolean(
        offer.assignmentSource === "whatsapp_offer_accepted"
        || offer.leadFirstContactAt
        || offer.leadServiceStartedAt
        || (offer.leadStatus && offer.leadStatus !== "distributed" && offer.leadStatus !== "new"),
      );
    if (acceptedElsewhere) {
      await db
        .update(schema.leadOffers)
        .set({ status: "ACCEPTED", acceptedAt: offer.leadServiceStartedAt ?? offer.leadFirstContactAt ?? now, updatedAt: now })
        .where(and(eq(schema.leadOffers.id, offer.id), eq(schema.leadOffers.tenantId, offer.tenantId), inArray(schema.leadOffers.status, ACTIVE_OFFER_STATUSES)));
      continue;
    }

    const [updated] = await db
      .update(schema.leadOffers)
      .set({ status: "EXPIRED", updatedAt: now })
      .where(
        and(
          eq(schema.leadOffers.id, offer.id),
          eq(schema.leadOffers.tenantId, offer.tenantId),
          inArray(schema.leadOffers.status, ACTIVE_OFFER_STATUSES),
        ),
      )
      .returning({ id: schema.leadOffers.id });

    if (updated) {
      expiredCount += 1;
      await signalLeadOwnershipChange({ tenantId: offer.tenantId, leadId: offer.leadId, brokerIds: [offer.brokerId] });

      const releasedManualOffer = offer.assignmentSource === "manual_offer"
        ? await db.update(schema.leads)
            .set(buildManualOfferLeadReleaseUpdate(now, offer.offeredAt))
            .where(and(
              eq(schema.leads.id, offer.leadId),
              eq(schema.leads.tenantId, offer.tenantId),
              eq(schema.leads.corretorId, offer.brokerId),
              eq(schema.leads.assignmentSource, "manual_offer"),
              isNull(schema.leads.deletedAt),
              isNull(schema.leads.archivedAt),
              inArray(schema.leads.status, ["new", "distributed", "in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply"]),
            ))
            .returning({ id: schema.leads.id })
        : [];

      // DEC-049: an expired offer must never be delivered afterwards. Cancel
      // the queued outbox row immediately so the broker does not receive an
      // offer whose accept is already dead ("lead indisponível" symptom).
      await db
        .update(schema.whatsappOutboundMessages)
        .set({
          status: "cancelled",
          providerErrorCode: "OFFER_EXPIRED",
          providerErrorMessage: "Oferta expirou antes do envio.",
          updatedAt: now,
        })
        .where(and(
          eq(schema.whatsappOutboundMessages.tenantId, offer.tenantId),
          eq(schema.whatsappOutboundMessages.id, offer.outboundMessageId ?? "__none__"),
          inArray(schema.whatsappOutboundMessages.status, ["queued", "pending"]),
        ));

      const [broker] = await db
        .select({
          id: schema.user.id,
          name: schema.user.name,
          phone: schema.brokerProfiles.phone,
        })
        .from(schema.user)
        .leftJoin(
          schema.brokerProfiles,
          and(
            eq(schema.brokerProfiles.userId, schema.user.id),
            eq(schema.brokerProfiles.tenantId, offer.tenantId),
          ),
        )
        .where(eq(schema.user.id, offer.brokerId))
        .limit(1);

      if (broker && broker.phone && await tenantHasActiveMetaChannel(offer.tenantId)) {
        // Only queued (29/10): the outbox job sends it within a minute. Sending inline waited on the
        // number's spacing (up to 40 s each) and held the distribution job behind expired offers.
        await enqueueMetaTemplateMessage({
          tenantId: offer.tenantId,
          recipientType: "user",
          recipientId: broker.id,
          destinationPhone: broker.phone,
          purpose: "leadAssignmentExpired",
          variables: [broker.name || "Corretor(a)", offer.leadName || "seu lead"],
          requestedBy: null,
          idempotencyKey: `offer-expired:${offer.id}`,
        });
      }

      const systemUserId = await resolveSystemUserId(offer.tenantId);
      await db.insert(schema.auditLogs).values({
        id: randomUUID(),
        userId: systemUserId,
        entidade: "lead_offer",
        entidadeId: offer.id,
        acao: "lead_offer_expired",
      });
      // Rotation (29/10): the lapsed offer is a skip; the 3rd of the day in the plantão pauses the broker.
      const { applyDutySkipPolicy } = await import("./duty-skips");
      await applyDutySkipPolicy({ tenantId: offer.tenantId, brokerId: offer.brokerId, dutyScheduleId: offer.dutyScheduleId });

      if (releasedManualOffer.length) {
        const { enqueueAndProcessLeadDistribution } = await import("./jobs");
        await enqueueAndProcessLeadDistribution({
          tenantId: offer.tenantId,
          leadId: offer.leadId,
          source: "manual_offer_expired",
        });
      }
    }
  }

  return { expired: expiredCount };
}

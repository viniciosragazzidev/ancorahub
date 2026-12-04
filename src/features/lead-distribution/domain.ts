import type { AssignmentStrategy, DutyFallbackPolicy } from "./types";
import { compareEffectiveLoad } from "./plantao-priority-core";

export type EligibleBroker = { id: string; createdAt: Date; activeLeads: number; capacity: number | null };

export type ColdLeadRequalificationPolicy = {
  enabled: boolean;
  intervalMinutes: number;
  maxAttempts: number;
};

export const defaultColdLeadRequalificationPolicy: ColdLeadRequalificationPolicy = {
  enabled: false,
  intervalMinutes: 120,
  maxAttempts: 3,
};

/**
 * An offer accepted by the broker confirms ownership (BR-023). No automatic
 * flow — worker, SLA sweep or exclusion — may move the lead away from them.
 */
export function isAcceptedOfferAssignment(assignmentSource: string | null) {
  return assignmentSource === "whatsapp_offer_accepted";
}

/**
 * The SLA sweep could not hand an unaccepted lead to another broker (duty
 * closed, lead from an earlier occurrence, nobody eligible). Only when the
 * broker's acceptance window ran out — their latest offer for this lead
 * EXPIRED, never accepted, never contacted — does the provisional lead go
 * back to "Aguardando distribuição" for manual assignment instead of sitting
 * in their wallet indefinitely. Any other unworked lead is left as is.
 */
export function shouldReleaseUnacceptedProvisionalOwner(input: {
  handoffStatus: string;
  corretorId: string | null;
  assignmentSource: string | null;
  status: string;
  firstContactAt: Date | null;
  serviceStartedAt: Date | null;
  /** Status of the broker's most recent offer for this lead, if any. */
  latestOfferStatus: string | null;
}) {
  if (input.handoffStatus === "assigned" || input.handoffStatus === "offered") return false;
  return Boolean(input.corretorId)
    && input.assignmentSource === "automatic_offer"
    && input.status === "distributed"
    && !input.firstContactAt
    && !input.serviceStartedAt
    && input.latestOfferStatus === "EXPIRED";
}

export function canRotateProvisionalLeadOwner(input: {
  corretorId: string | null;
  assignmentSource: string | null;
  excludeBrokerId?: string | null;
  status: string;
  firstContactAt: Date | string | null;
  serviceStartedAt: Date | string | null;
}) {
  const serviceAlreadyStarted = Boolean(input.firstContactAt || input.serviceStartedAt)
    || !["new", "distributed"].includes(input.status);

  return Boolean(
    input.corretorId
      && !serviceAlreadyStarted
      && !isAcceptedOfferAssignment(input.assignmentSource)
      && (input.assignmentSource === "automatic_offer" || input.assignmentSource === "manual_offer" || input.corretorId === input.excludeBrokerId),
  );
}

export type IntelligentDistributionPolicy = {
  excludedBrokerIds: string[];
  excludedBranchIds: string[];
  allowedBrokerIds?: string[];
  allowedBranchIds?: string[];
  allowedSourceIds?: string[];
  holdColdLeads: boolean;
  coldLeadRequalification: ColdLeadRequalificationPolicy;
  ranking: { enabled: boolean; conversionWeight: number; slaWeight: number; manualPriorityWeight: number };
};

export type RankedBroker = EligibleBroker & {
  onDuty: boolean;
  /**
   * Leads offered or assigned to the broker in the current operation day (19:00
   * of the day before, Friday 19:00 on Monday), within the plantão used in this
   * choice across its queues; without a plantão, only unscoped indications count.
   * Expired, declined and lost offers count; only CANCELLED ones
   * do not (DEC-154, see received-in-day.ts). This is the "menor carga"; the
   * portfolio counts below only break ties.
   */
  receivedInDuty?: number;
  /**
   * Prioridade por tipo de plantão (2026-11-10): fator inteiro da carga efetiva
   * (peso do tipo × minutos cumpridos, ver plantao-priority-core.ts). Ausente =
   * regra anterior, comparação direta de receivedInDuty.
   */
  loadFactor?: number;
  conversionRate: number;
  slaRate: number;
  manualPriority: number;
  idleSince: Date | null;
  lastAssignedAt?: Date | null;
  unstartedLeads?: number;
  rankingScore: number;
};

export const defaultIntelligentDistributionPolicy: IntelligentDistributionPolicy = {
  excludedBrokerIds: [], excludedBranchIds: [], allowedBrokerIds: [], allowedBranchIds: [], allowedSourceIds: [], holdColdLeads: false,
  coldLeadRequalification: defaultColdLeadRequalificationPolicy,
  ranking: { enabled: true, conversionWeight: 45, slaWeight: 35, manualPriorityWeight: 20 },
};

export function readDistributionPolicy(value: unknown): IntelligentDistributionPolicy {
  if (!value || typeof value !== "object" || Array.isArray(value)) return defaultIntelligentDistributionPolicy;
  const raw = value as Partial<IntelligentDistributionPolicy>;
  const requalification = raw.coldLeadRequalification;
  return {
    excludedBrokerIds: Array.isArray(raw.excludedBrokerIds) ? raw.excludedBrokerIds.filter((id): id is string => typeof id === "string") : [],
    excludedBranchIds: Array.isArray(raw.excludedBranchIds) ? raw.excludedBranchIds.filter((id): id is string => typeof id === "string") : [],
    allowedBrokerIds: Array.isArray(raw.allowedBrokerIds) ? raw.allowedBrokerIds.filter((id): id is string => typeof id === "string") : [],
    allowedBranchIds: Array.isArray(raw.allowedBranchIds) ? raw.allowedBranchIds.filter((id): id is string => typeof id === "string") : [],
    allowedSourceIds: Array.isArray(raw.allowedSourceIds) ? raw.allowedSourceIds.filter((id): id is string => typeof id === "string") : [],
    holdColdLeads: raw.holdColdLeads === true,
    coldLeadRequalification: {
      enabled: requalification?.enabled === true,
      intervalMinutes: requalification && Number.isInteger(requalification.intervalMinutes)
        ? Math.min(1440, Math.max(15, requalification.intervalMinutes))
        : defaultColdLeadRequalificationPolicy.intervalMinutes,
      maxAttempts: requalification && Number.isInteger(requalification.maxAttempts)
        ? Math.min(10, Math.max(1, requalification.maxAttempts))
        : defaultColdLeadRequalificationPolicy.maxAttempts,
    },
    ranking: { ...defaultIntelligentDistributionPolicy.ranking, ...(raw.ranking ?? {}) },
  };
}

export const COLD_HELD_BY_QUEUE_REASON_PREFIX = "cold_held_by_queue";
export const COLD_HELD_BY_QUEUE_REASON = `${COLD_HELD_BY_QUEUE_REASON_PREFIX}: Lead frio retido na fila para atribuição manual.`;

export function shouldHoldColdLead(qualificationStatus: string | null | undefined, holdColdLeads: boolean) {
  return holdColdLeads && qualificationStatus === "cold";
}

/**
 * The AI is still qualifying: the lead waits for the end of the conversation or the timeout.
 * A hot one (alta aptidão: type, lives and ages already give the quote) does not wait (DEC-153).
 */
export function isHeldByRunningQualification(
  qualificationStatus: string | null | undefined,
  qualificationState: string | null | undefined,
  earlyHot: boolean,
) {
  if (earlyHot && qualificationStatus === "hot") return false;
  return qualificationState === "IN_PROGRESS" || qualificationStatus === "qualifying";
}

/**
 * Qualification states that must never enter automatic broker distribution.
 * A cold lead whose AI qualification timed out (PARTIAL) waits for manual
 * requalification only when its queue holds cold leads ("Segurar frios"); with
 * the switch off it goes to the plantão like any other (09/11, Plantão 7° Andar:
 * the job claimed these leads and this check sent them back, every minute).
 */
export function automaticDistributionHoldReason(
  qualificationStatus: string | null | undefined,
  qualificationState: string | null | undefined,
  queueHoldsColdLeads = true,
) {
  if (qualificationStatus === "meta_blocked") {
    return "Envio bloqueado pela Meta; aguarda ação manual.";
  }
  if (qualificationStatus === "disqualified" || qualificationStatus === "not_qualified") {
    return "Lead desqualificado; aguarda ação manual.";
  }
  if (queueHoldsColdLeads && qualificationStatus === "cold" && qualificationState === "PARTIAL") {
    return "Lead frio sem dados válidos de qualificação; aguarda requalificação manual.";
  }
  return null;
}

/**
 * Fisher-Yates, with an injectable random source so callers (tests, mainly)
 * can get a reproducible order. Array.prototype.sort is stable (guaranteed
 * since ES2019), so shuffling first and then sorting by real criteria makes
 * every tie resolve in this shuffled order instead of always the same
 * winner — the standard way to get "random among ties" out of a stable sort
 * without the well-known bugs of a `Math.random()` comparator.
 */
export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function rankBrokers(brokers: RankedBroker[], policy: IntelligentDistributionPolicy, now = new Date(), random: () => number = Math.random): RankedBroker[] {
  void now;
  return shuffle(brokers, random)
    .filter((broker) => !policy.excludedBrokerIds.includes(broker.id) && (broker.capacity === null || broker.activeLeads < broker.capacity))
    .sort((a, b) => {
      // 1. Plantão (On-Duty) ativo primeiro
      if (Number(b.onDuty) !== Number(a.onDuty)) return Number(b.onDuty) - Number(a.onDuty);

      // (A prioridade de 5 minutos sem lead saiu com o intervalo entre ofertas, DEC-151.)
      // 2. Menor carga no plantão: menos indicações no dia da operação e neste plantão.
      //    Antes a carga era a carteira inteira (leads ativos e não iniciados de
      //    qualquer data), e quem tinha leads antigos em aberto nunca recebia,
      //    mesmo com 0 leads no plantão.
      //    Com a prioridade por tipo de plantão ligada, compara recebidos ÷ fator
      //    (mesma função da escolha sob trava e da prévia da fila).
      const dutyLoad = compareEffectiveLoad(a.receivedInDuty ?? 0, a.loadFactor, b.receivedInDuty ?? 0, b.loadFactor);
      if (dutyLoad !== 0) return dutyLoad;
      // 3. Menor quantidade de leads sem iniciar atendimento
      const aUnstarted = a.unstartedLeads ?? 0;
      const bUnstarted = b.unstartedLeads ?? 0;
      if (aUnstarted !== bUnstarted) return aUnstarted - bUnstarted;

      // 4. Menor quantidade de leads ativos totais
      if (a.activeLeads !== b.activeLeads) return a.activeLeads - b.activeLeads;

      // 5. Pontuação de desempenho / ranking inteligente
      if (policy.ranking.enabled && b.rankingScore !== a.rankingScore) return b.rankingScore - a.rankingScore;

      // 6. Maior tempo em descanso (idleSince)
      const aIdle = a.idleSince?.getTime() ?? 0;
      const bIdle = b.idleSince?.getTime() ?? 0;
      if (aIdle !== bIdle) return aIdle - bIdle;

      // No real criterion left to break the tie on — every broker this far
      // down is equally deserving, so leave them in shuffled order instead
      // of always picking the oldest account (that used to starve every
      // other branch/broker whenever load was still even, e.g. right after
      // a queue goes live).
      return 0;
    });
}

export function calculateBrokerRankingScore(input: Pick<RankedBroker, "conversionRate" | "slaRate" | "manualPriority">, policy: IntelligentDistributionPolicy) {
  const weights = policy.ranking;
  return Math.round(input.conversionRate * weights.conversionWeight + input.slaRate * weights.slaWeight + input.manualPriority * weights.manualPriorityWeight);
}

export function chooseBroker<T extends EligibleBroker & { onDuty?: boolean; receivedInDuty?: number; loadFactor?: number }>(brokers: T[], strategy: AssignmentStrategy, random: () => number = Math.random): T | null {
  const eligible = brokers.filter((broker) => broker.capacity === null || broker.activeLeads < broker.capacity);
  if (!eligible.length) return null;
  // round_robin's whole point is "oldest account goes first" (deliberately,
  // regardless of load) — that stays a real, deterministic criterion.
  // capacity uses rankBrokers' order for plantão ativo and fewest received in
  // the operation day on this plantão (DEC-154), then fewest active leads. Unlike rankBrokers,
  // it skips the unstarted-leads, ranking and idle criteria. Ties resolve from
  // the pre-shuffled order.
  return shuffle(eligible, random).sort((a, b) => {
    if (strategy === "round_robin") return a.createdAt.getTime() - b.createdAt.getTime();
    if (Number(b.onDuty ?? false) !== Number(a.onDuty ?? false)) return Number(b.onDuty ?? false) - Number(a.onDuty ?? false);
    const received = compareEffectiveLoad(a.receivedInDuty ?? 0, a.loadFactor, b.receivedInDuty ?? 0, b.loadFactor);
    if (received !== 0) return received;
    return a.activeLeads - b.activeLeads;
  })[0] ?? null;
}

/** Shared final decision for automatic distribution and the dry-run simulator. */
export function resolveDistributionCandidate(
  brokers: RankedBroker[],
  policy: IntelligentDistributionPolicy,
  strategy: AssignmentStrategy,
  random: () => number = Math.random,
) {
  const eligible = rankBrokers(brokers, policy, new Date(), random);
  const chosen = policy.ranking.enabled
    ? eligible[0] ?? null
    : chooseBroker(eligible, strategy === "round_robin" ? "round_robin" : "capacity", random);
  // chooseBroker exposes the smaller EligibleBroker shape; return the
  // matching ranked row so callers keep schedule and duty-load metadata.
  const selected = chosen ? eligible.find((broker) => broker.id === chosen.id) ?? null : null;
  return { eligible, selected };
}

/** Aleatório que mantém a ordem recebida no shuffle (j = i): empates ficam na ordem de entrada. */
export const KEEP_ORDER_RANDOM = () => 1 - 1e-12;

/**
 * Prioridade por tipo de plantão: reordena a escolha de hoje (`baselineEligible`, já
 * embaralhada e ordenada) com os fatores de carga. Sem sorteio novo, então quando o
 * peso não muda nada a ordem é exatamente a de hoje, e a diferença registrada no
 * modo sombra é só o efeito do peso.
 */
export function resolveWeightedDistributionCandidate(
  baselineEligible: readonly RankedBroker[],
  factorByBroker: Readonly<Record<string, number>>,
  policy: IntelligentDistributionPolicy,
  strategy: AssignmentStrategy,
) {
  const weighted = baselineEligible.map((broker) => ({ ...broker, loadFactor: factorByBroker[broker.id] }));
  return resolveDistributionCandidate(weighted, policy, strategy, KEEP_ORDER_RANDOM);
}

export function isValidDutyWindow(dayOfWeek: number, startsAt: string, endsAt: string) {
  return dayOfWeek >= 0 && dayOfWeek <= 6 && /^([01]\d|2[0-3]):[0-5]\d$/.test(startsAt) && /^([01]\d|2[0-3]):[0-5]\d$/.test(endsAt) && startsAt < endsAt;
}

export function getDutyCoverage(assignedBrokers: number, minimumBrokers: number) {
  const assigned = Math.max(0, Math.trunc(assignedBrokers));
  const minimum = Math.max(1, Math.trunc(minimumBrokers));
  return { assigned, minimum, missing: Math.max(0, minimum - assigned), covered: assigned >= minimum };
}

export type DistributionBranchCandidate = { id: string; receivedLeads: number; createdAt: Date };

/** Balance automatic intake across the currently eligible units. */
export function selectDistributionBranch(
  branches: DistributionBranchCandidate[],
  random: () => number = Math.random,
): DistributionBranchCandidate | null {
  // Count received leads rather than only leads in active commercial statuses:
  // closed and queued leads still contribute to the unit's share of intake.
  // Shuffling first makes an equal-load tie fair without relying on insertion order.
  return shuffle(branches, random).sort((a, b) => a.receivedLeads - b.receivedLeads)[0] ?? null;
}

/**
 * Run branch selection and its durable reservation inside one caller-provided
 * lock. Production uses a tenant-scoped PostgreSQL transaction lock; keeping
 * the seam generic lets tests exercise the concurrent selection pattern.
 */
export async function reserveDistributionBranch<T>(input: {
  withLock: <Result>(work: () => Promise<Result>) => Promise<Result>;
  getCandidates: () => Promise<DistributionBranchCandidate[]>;
  reserve: (branch: DistributionBranchCandidate) => Promise<T>;
}): Promise<{ status: "empty" } | { status: "reserved"; branch: DistributionBranchCandidate; value: T }> {
  return input.withLock(async () => {
    const branch = selectDistributionBranch(await input.getCandidates());
    if (!branch) return { status: "empty" } as const;
    return { status: "reserved", branch, value: await input.reserve(branch) } as const;
  });
}

/** Em que filtro a lista de corretores esvaziou (04/12). */
export type EligibleBrokersEmptyCause = "no_running_duty" | "no_released_roster" | "roster_unavailable" | "only_previous_owner" | "policy";

const NO_ELIGIBLE_BROKER = "Nenhum corretor elegível nesta unidade";

/** Motivo com a causa. Sempre começa por "Nenhum corretor elegível", que mantém o lead esperando (isDeferredDistributionReason). */
export function describeNoEligibleBroker(cause: EligibleBrokersEmptyCause | null | undefined) {
  switch (cause) {
    case "no_running_duty": return `${NO_ELIGIBLE_BROKER}: nenhum plantão desta fila está no horário agora.`;
    case "no_released_roster": return `${NO_ELIGIBLE_BROKER}: o plantão está no horário, mas nenhum escalado está liberado (presença por confirmar, ausente ou no limite de leads).`;
    case "roster_unavailable": return `${NO_ELIGIBLE_BROKER}: os escalados liberados estão pausados, offline, inativos ou sem telefone no cadastro.`;
    case "only_previous_owner": return `${NO_ELIGIBLE_BROKER}: o único escalado liberado é quem já teve este lead e não pode recebê-lo de novo.`;
    case "policy": return `${NO_ELIGIBLE_BROKER}: os escalados estão fora da lista de corretores desta fila.`;
    default: return `${NO_ELIGIBLE_BROKER}.`;
  }
}

export function isDeferredDistributionReason(reason: string) {
  const normalized = reason.toLocaleLowerCase("pt-BR");
  return (
    normalized.includes("nenhum corretor") ||
    normalized.includes("atingiram a capacity") ||
    normalized.includes("limite de capacidade da fila") ||
    normalized.includes("modo manual") ||
    normalized.includes("intervalo entre ofertas") ||
    normalized.includes("desativada") ||
    normalized.includes("pausada") ||
    normalized.includes("fila configurada pertence") ||
    normalized.includes("aguardando liberação") ||
    normalized.includes("nenhuma unidade elegível") ||
    normalized.includes("fila geral não possui unidades") ||
    normalized.includes("próximo ciclo automático") ||
    normalized.includes("qualificação por ia") ||
    normalized.includes("qualificação em andamento")
  );
}

/**
 * Window during which a PENDING offer without a linked durable outbox row is
 * treated as an in-flight delivery attempt. `createLeadOffersForBrokers` links
 * the outbox row right after enqueueing, so a stale PENDING offer past this
 * window is abnormal and must not block the cycle forever.
 */
export const OFFER_ENQUEUE_GRACE_MS = 2 * 60 * 1000;

/**
 * A pending offer gives the selected broker provisional ownership so the lead
 * is immediately visible in the broker wallet and can be accepted there. The
 * `automatic_offer` source distinguishes this reversible link from a confirmed
 * attendance: decline or expiration may atomically rotate it to the next
 * eligible broker.
 */
export function buildPendingLeadOfferLeadUpdate(input: {
  targetBranchId: string;
  brokerId: string;
  now: Date;
  assignmentSource?: "automatic_offer" | "manual_offer";
  dutyScheduleId?: string | null;
}) {
  return {
    branchId: input.targetBranchId,
    corretorId: input.brokerId,
    dutyScheduleId: input.dutyScheduleId ?? null,
    status: "distributed" as const,
    distributionStatus: "assigned" as const,
    assignedAt: input.now,
    assignmentSource: input.assignmentSource ?? "automatic_offer" as const,
    assignmentStrategy: "whatsapp_offer" as const,
    distributionUpdatedAt: input.now,
    stageEnteredAt: input.now,
    firstContactAt: null,
    serviceStartedAt: null,
    serviceStartedBy: null,
    motivoPerda: null,
    updatedAt: input.now,
  };
}

/** Preserve a manually offered broker in the current cycle's attempt history when releasing its provisional owner. */
export function buildManualOfferLeadReleaseUpdate(now: Date, cycleStartedAt: Date) {
  return {
    corretorId: null,
    dutyScheduleId: null,
    status: "distributed" as const,
    distributionStatus: "queued" as const,
    assignmentSource: "redistribution" as const,
    distributionUpdatedAt: cycleStartedAt,
    stageEnteredAt: now,
    assignedAt: null,
    updatedAt: now,
  };
}

/**
 * A short grace protects a broker who accepted at the deadline while the
 * request was in flight. It only applies to the current provisional owner.
 */
export const LEAD_OFFER_ACCEPT_GRACE_MS = 60 * 1000;

const ACTIVE_OFFER_STATUSES = new Set(["PENDING", "SENT", "DELIVERED", "READ"]);

/**
 * Whether an active offer must block the creation of a second offer for the
 * same lead. An offer with a linked outbox row (or unknown/legacy linkage) is
 * always blocking; a PENDING offer whose outbox row was not linked yet only
 * blocks during the enqueue grace window.
 */
export function isBlockingActiveOffer(
  offer: { status: string; offeredAt?: Date | null; expiresAt: Date; outboundMessageId?: string | null },
  now: Date,
) {
  if (!ACTIVE_OFFER_STATUSES.has(offer.status) || offer.expiresAt <= now) return false;
  // `undefined` means legacy/unknown linkage and keeps the historical blocking
  // behavior; an explicit `null` means the enqueue has not linked the row yet.
  if (offer.outboundMessageId !== null) return true;
  if (offer.status !== "PENDING" || !offer.offeredAt) return false;
  return now.getTime() - offer.offeredAt.getTime() <= OFFER_ENQUEUE_GRACE_MS;
}

export type LeadOfferAcceptanceDecision = {
  isExpired: boolean;
  isAlreadyAssigned: boolean;
  withinGrace: boolean;
  isAcceptable: boolean;
};

/** Pure accept-time decision shared by the offer webhook transaction. */
export function resolveLeadOfferAcceptance(
  input: { offerStatus: string; expiresAt: Date; leadCorretorId: string | null; brokerId: string },
  now: Date,
): LeadOfferAcceptanceDecision {
  const overdueMs = now.getTime() - input.expiresAt.getTime();
  const isProvisionalOwner = input.leadCorretorId === input.brokerId;
  const withinGrace = overdueMs > 0 && overdueMs <= LEAD_OFFER_ACCEPT_GRACE_MS && isProvisionalOwner;
  const isExpired = overdueMs > 0 && !withinGrace;
  const isAlreadyAssigned = Boolean(input.leadCorretorId && input.leadCorretorId !== input.brokerId);
  const isAcceptable = ACTIVE_OFFER_STATUSES.has(input.offerStatus) && !isExpired && !isAlreadyAssigned;
  return { isExpired, isAlreadyAssigned, withinGrace, isAcceptable };
}

/**
 * A queue tied to one unit can only select brokers from that unit. A general
 * queue is deliberately different: it may distribute only to the unit IDs
 * explicitly allowed in its policy, never to every tenant unit by default.
 */
export function resolveQueueCandidateBranchIds(input: {
  queueBranchId: string | null;
  allowedBranchIds: string[];
  leadBranchId?: string | null;
}) {
  if (input.queueBranchId) return [input.queueBranchId];
  const list = [...input.allowedBranchIds];
  // An unbound/general queue with no allow-list explicitly means all active
  // units. In that mode the lead's current branch must not pin the rotation;
  // the service resolves the eligible unit by current load. A lead branch is
  // only a fallback when the policy already constrains the candidate set.
  if (list.length > 0 && input.leadBranchId && !list.includes(input.leadBranchId)) {
    list.push(input.leadBranchId);
  }
  return Array.from(new Set(list));
}

export function resolveDistributionPolicyScope(
  queueId: string | null,
  profileKey: string | null,
) {
  return { queueId, profileKey };
}

/** A distribution hub (Matriz) receives leads for human redistribution only. */
/**
 * A unit that takes part in a plantão-exclusive queue only through its escalados: automatic
 * distribution off, not taking leads, or the distribution hub (28/10: Aryana escalada e confirmada
 * no PRESENCIAL TARDE pela Central, the hub, never got the plantão's leads).
 */
export function isPlantaoOnlyBranch(branch: {
  status: "active" | "inactive";
  acceptingLeads: boolean;
  autoDistribute: boolean;
  isDistributionHub: boolean;
}) {
  return branch.status === "active" && !isAutomaticDistributionBranch(branch);
}

export function isAutomaticDistributionBranch(branch: {
  status: "active" | "inactive";
  acceptingLeads: boolean;
  autoDistribute: boolean;
  isDistributionHub: boolean;
}) {
  return branch.status === "active" && branch.acceptingLeads && branch.autoDistribute && !branch.isDistributionHub;
}

export type DutyFallbackDecision = "use_selected_duty" | "use_unit_roster" | "wait_next_duty" | "fallback_queue";

/**
 * Resolves what a queue should do when an explicit plantão restriction has no
 * active schedule at this instant. The queue policy is the authority; an
 * inactive/archived schedule never silently broadens a strict queue.
 */
export function resolveDutyFallbackDecision(input: {
  policy: DutyFallbackPolicy;
  hasExplicitSchedule: boolean;
  hasActiveSelectedSchedule: boolean;
}): DutyFallbackDecision {
  if (!input.hasExplicitSchedule || input.hasActiveSelectedSchedule) return "use_selected_duty";
  // 12/11 (corretores recebendo lead de madrugada): fila com plantão escolhido só distribui no plantão.
  // "Usar a disponibilidade da unidade" foi desativada; filas antigas com ela gravada aguardam o próximo.
  if (input.policy === "fallback_queue") return "fallback_queue";
  return "wait_next_duty";
}

/**
 * Reasons that won't change by retrying in a couple of minutes: the lead is
 * held by a rule (arrived before the plantão — manual only; a queue in manual
 * mode, of another unit, or that doesn't accept its source). Retried every
 * 15 minutes and processed after every other due lead, so ~100 of them no
 * longer take each run's whole batch from the leads that can be handed out.
 */
export const HELD_DISTRIBUTION_RETRY_MS = 15 * 60_000;
const HELD_DISTRIBUTION_REASON_PREFIXES = [
  COLD_HELD_BY_QUEUE_REASON_PREFIX,
  "Lead chegou antes do início deste plantão",
  "A fila está em modo manual",
  "A fila configurada pertence a outra unidade",
  "A origem ",
  "Lead anterior a ",
] as const;

export function isHeldDistributionReason(reason: string | null | undefined) {
  return Boolean(reason && HELD_DISTRIBUTION_REASON_PREFIXES.some((prefix) => reason.startsWith(prefix)));
}

export function distributionRetryDelayMilliseconds(attempt: number, baseSeconds: number) {
  return Math.min(baseSeconds * 1000 * (2 ** Math.max(attempt - 1, 0)), 30 * 60_000);
}

export function resolveLeadOfferCycle(input: {
  eligibleBrokerIds: string[];
  offers: Array<{ brokerId: string; status: string; offeredAt?: Date; expiresAt: Date; outboundMessageId?: string | null }>;
  cycleStartedAt?: Date | null;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const offers = input.cycleStartedAt
    ? input.offers.filter(
        (offer) => !offer.offeredAt || offer.offeredAt >= input.cycleStartedAt!,
      )
    : input.offers;
  const activeOffer = offers.find((offer) => isBlockingActiveOffer(offer, now));
  const attemptedBrokerIds = new Set(offers.map((offer) => offer.brokerId));
  const remainingBrokerIds = input.eligibleBrokerIds.filter(
    (brokerId) => !attemptedBrokerIds.has(brokerId),
  );

  return {
    activeBrokerId: activeOffer?.brokerId ?? null,
    activeExpiresAt: activeOffer?.expiresAt ?? null,
    attemptedBrokerIds,
    remainingBrokerIds,
    exhausted:
      !activeOffer &&
      input.eligibleBrokerIds.length > 0 &&
      remainingBrokerIds.length === 0 &&
      attemptedBrokerIds.size > 0,
  };
}
